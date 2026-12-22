/** Warehouse SQL for the NSF dashboard (server/utils/nsfDashboard.ts). Read-only. */

// Invoices carrying the $30 NSF fee share the invoice number of the payment that bounced; leave them out
export const NOT_NSF_FEE = `NOT EXISTS (SELECT 1
                                   FROM pay.payment_line_items pli
                                   JOIN pay.fee_schedules fs ON fs.fee_schedule_id = pli.fee_schedule_id
                                  WHERE pli.invoice_id = i.id
                                    AND fs.filing_type_code = 'NSF')`

// Returned, and no payment reported COMPLETED after the return, but the invoices are still PAID
export const SWALLOWED_SQL = `
  WITH failed AS (
    SELECT invoice_number, MAX(payment_date) AS failed_on, COUNT(*) AS returns
      FROM pay.payments
     WHERE payment_status_code = 'FAILED' AND payment_method_code = 'PAD'
     GROUP BY invoice_number
  ),
  repaid AS (
    SELECT invoice_number, MAX(payment_date) AS paid_on
      FROM pay.payments
     WHERE payment_status_code = 'COMPLETED'
     GROUP BY invoice_number
  )
  SELECT pa.auth_account_id, pa.name AS account_name, f.invoice_number,
         SUM(i.total) AS amount, f.returns::int AS returns,
         to_char(f.failed_on, 'YYYY-MM-DD') AS last_activity
    FROM failed f
    JOIN pay.invoice_references ir ON ir.invoice_number = f.invoice_number
    JOIN pay.invoices i            ON i.id = ir.invoice_id
    JOIN pay.payment_accounts pa   ON pa.id = i.payment_account_id
    LEFT JOIN repaid r             ON r.invoice_number = f.invoice_number
   WHERE i.invoice_status_code = 'PAID'
     AND i.refund_date IS NULL
     AND (r.paid_on IS NULL OR r.paid_on < f.failed_on)
     AND ${NOT_NSF_FEE}
   GROUP BY pa.auth_account_id, pa.name, f.invoice_number, f.returns, f.failed_on`

// Returned more than once, or reported paid after a return, with every invoice now PAID.
// Pay cannot tell a real payment from a re-debit that bounced again; CAS decides.
export const REDEBIT_SQL = `
  WITH first_return AS (
    SELECT invoice_number, MIN(payment_date) AS first_failed
      FROM pay.payments
     WHERE payment_method_code = 'PAD' AND payment_status_code = 'FAILED'
     GROUP BY invoice_number
  ),
  pad AS (
    SELECT p.invoice_number,
           COUNT(*) FILTER (WHERE p.payment_status_code = 'FAILED') AS returns,
           COUNT(*) FILTER (WHERE p.payment_status_code = 'COMPLETED'
                              AND p.payment_date > fr.first_failed) AS paid_after_return,
           MAX(p.payment_date) AS last_activity
      FROM pay.payments p
      JOIN first_return fr ON fr.invoice_number = p.invoice_number
     GROUP BY p.invoice_number
  )
  SELECT MIN(pa.auth_account_id) AS auth_account_id, MIN(pa.name) AS account_name, pad.invoice_number,
         SUM(i.total) AS amount, pad.returns::int AS returns, pad.paid_after_return::int AS paid_after_return,
         to_char(pad.last_activity, 'YYYY-MM-DD') AS last_activity
    FROM pad
    JOIN pay.invoice_references ir ON ir.invoice_number = pad.invoice_number
    JOIN pay.invoices i            ON i.id = ir.invoice_id
    JOIN pay.payment_accounts pa   ON pa.id = i.payment_account_id
   WHERE (pad.returns > 1 OR pad.paid_after_return > 0)
     AND ($1::int = 0 OR pad.last_activity >= now() - make_interval(days => $1::int))
     AND ${NOT_NSF_FEE}
   GROUP BY pad.invoice_number, pad.returns, pad.paid_after_return, pad.last_activity
  HAVING bool_and(i.invoice_status_code = 'PAID' AND i.refund_date IS NULL)`

// Frozen sites (BCR-PAD Stop) with returned numbers still seeing PAD activity. The site-level Stop
// does not cover invoices already scheduled, so CAS may still be debiting these.
export const PAD_STOP_SQL = `
  SELECT pa.auth_account_id, pa.name AS account_name, p.invoice_number,
         COUNT(*) FILTER (WHERE p.payment_status_code = 'FAILED')::int    AS returns,
         COUNT(*) FILTER (WHERE p.payment_status_code = 'COMPLETED')::int AS reported_paid,
         to_char(MAX(p.payment_date), 'YYYY-MM-DD') AS last_activity
    FROM pay.cfs_accounts ca
    JOIN pay.payment_accounts pa ON pa.id = ca.account_id
    JOIN pay.payments p          ON p.payment_account_id = pa.id
   WHERE ca.status = 'FREEZE'
     AND p.payment_method_code = 'PAD'
   GROUP BY pa.auth_account_id, pa.name, p.invoice_number
  HAVING COUNT(*) FILTER (WHERE p.payment_status_code = 'FAILED') > 0
     AND ($1::int = 0 OR MAX(p.payment_date) >= now() - make_interval(days => $1::int))`

// Suspended for NSF with nothing left to pay. Same balance as the customer sees (non_sufficient_funds.py).
export const SUSPENDED_ZERO_SQL = `
  WITH suspended AS (
    SELECT o.id::text AS auth_account_id, o.name AS account_name,
           o.suspended_on, o.suspension_reason_code
      FROM auth.orgs o
     WHERE o.status_code = 'NSF_SUSPENDED'
  ),
  owing AS (
    SELECT DISTINCT pa.auth_account_id, i.id, i.total - i.paid AS owing
      FROM pay.invoices i
      JOIN pay.invoice_references ir  ON ir.invoice_id = i.id
      JOIN pay.non_sufficient_funds n ON n.invoice_number = ir.invoice_number
      JOIN pay.payment_accounts pa    ON pa.id = i.payment_account_id
      JOIN suspended s                ON s.auth_account_id = pa.auth_account_id
     WHERE i.invoice_status_code IN ('CREATED', 'SETTLEMENT_SCHED', 'PARTIAL_PAID', 'OVERDUE', 'APPROVED')
  )
  SELECT s.auth_account_id, s.account_name,
         to_char(s.suspended_on, 'YYYY-MM-DD') AS last_activity,
         s.suspension_reason_code
    FROM suspended s
    LEFT JOIN owing w ON w.auth_account_id = s.auth_account_id
   GROUP BY s.auth_account_id, s.account_name, s.suspended_on, s.suspension_reason_code
  HAVING COALESCE(SUM(w.owing), 0) = 0`
