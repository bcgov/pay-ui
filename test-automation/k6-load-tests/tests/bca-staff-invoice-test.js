import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { htmlReport } from '../libs/k6-reporter.js';
import { textSummary } from '../libs/k6-summary.js';
export { options } from '../config/options.js';
import { ENV } from '../config/env.js';

// PAY-API #35025 — Scenario 1: Staff filings (IDIR, staff role)
// Staff: service fee is ALWAYS 0. Filing / priority / future-effective fees depend on
// configuration and the waiveFees parameter.
//
//   Suite 1  waiveFees=true            → everything 0, waivedFees = configured filing fee
//   Suite 2  no waiveFees (omitted)    → filing fee = configured, service fee 0
//   Suite 3  waiveFees=false           → filing fee = configured, service fee 0
//   Suite 4  priority + futureEffective, with and without waiver
//   Suite 5  NON-STAFF user sends waiveFees=true (exploratory — skipped if no PUBLIC_TOKEN)

// filingFee = configured filing fee. configuredServiceFee is informational: staff must get 0 regardless.
const FILING_CODES = [
  { code: 'OLAARTOQ_A', filingFee: 0    },
  { code: 'OLAARTAQ_A', filingFee: 0    },
  { code: 'OLAARTIQ_A', filingFee: 0,    configuredServiceFee: 1.50 },
  { code: 'OLAARTOQ_T', filingFee: 0    },
  { code: 'OLAARTAQ_T', filingFee: 0    },
  { code: 'OLAARTIQ_T', filingFee: 1,    configuredServiceFee: 1.50 },
  { code: 'OLAARTOQ_N', filingFee: 2    },
  { code: 'OLAARTAQ_N', filingFee: 4    },
  { code: 'OLAARTIQ_N', filingFee: 15,   configuredServiceFee: 1.00 },
  { code: 'OLAARTOQ_H', filingFee: 2    },
  { code: 'OLAARTAQ_H', filingFee: 1.83 },
  { code: 'OLAARTIQ_H', filingFee: 15,   configuredServiceFee: 1.00 },
];

const CORP_TYPE = 'BCA';

// ── Suite 4 config: set these to match what you configure in the Fee Admin portal ──
const PRIORITY_CODE       = 'OLAARTIQ_N';
const PRIORITY_FILING_FEE = 15;
const PRIORITY_FEE        = 0;   // ← set after configuring priority fee in portal
const FUTURE_EFF_FEE      = 0;   // ← set after configuring future effective fee in portal

// ── Credentials: paste values here, or leave empty to use -e flags / config/env.js ──
// Do NOT commit real values.
const IDIR_TOKEN        = '';   // staff token (without "Bearer ")
const PUBLIC_TOKEN      = '';   // non-staff (BCSC/BCeID) token for Suite 5 — leave empty to skip
const PUBLIC_ACCOUNT_ID = '1230';   // non-staff user's account id for Suite 5
const API_KEY           = '';
const ACCOUNT_ID        = '2198';
const BASE_URL          = '';   // optional override; leave empty to use config/env.js (selected by -e ENV=...)

const PAY_URL = __ENV.PAY_BASE_URL || BASE_URL || ENV.payBaseUrl;
const TOKEN   = IDIR_TOKEN || __ENV.IDIR_TOKEN;
const PTOKEN  = PUBLIC_TOKEN || __ENV.PUBLIC_TOKEN;
const PACCT   = PUBLIC_ACCOUNT_ID || __ENV.PUBLIC_ACCOUNT_ID;
const APIKEY  = API_KEY    || __ENV.API_KEY    || ENV.apiKey;
const ACCOUNT = ACCOUNT_ID || __ENV.ACCOUNT_ID || ENV.accountId;

// ── Helpers ─────────────────────────────────────────────────────
// Money-safe comparison. Missing field = fail. eqOrNull allows the API to omit a field that should be 0.
const eq       = (a, e) => typeof a === 'number' && Math.abs(a - e) < 0.001;
const eqOrNull = (a, e) => a == null ? e === 0 : eq(a, e);

function logIfError(label, res) {
  if (res.status < 200 || res.status >= 300) {
    console.error(`${label} → HTTP ${res.status}: ${String(res.body).slice(0, 300)}`);
  }
}

function headers(token, accountId) {
  return {
    'Authorization': `Bearer ${token}`,
    'x-apikey':      APIKEY,
    'Content-Type':  'application/json',
    'Account-Id':    accountId,
  };
}

function safeJson(res) {
  try { return res.json(); } catch (e) { return {}; }
}

// opts: { waive: true|false|undefined, priority: bool, futureEffective: bool }
function getFees(token, accountId, code, opts = {}) {
  const q = [];
  if (opts.waive !== undefined) q.push(`waiveFees=${opts.waive}`);
  if (opts.priority)            q.push('priority=true');
  if (opts.futureEffective)     q.push('futureEffective=true');
  const qs = q.length ? `?${q.join('&')}` : '';
  return http.get(`${PAY_URL}/fees/${CORP_TYPE}/${code}${qs}`,
    { headers: headers(token, accountId), tags: { name: 'GET /fees' } });
}

function postInvoice(token, accountId, code, opts = {}) {
  const ft = { filingTypeCode: code };
  if (opts.waive !== undefined) ft.waiveFees       = opts.waive;
  if (opts.priority)            ft.priority        = true;
  if (opts.futureEffective)     ft.futureEffective = true;
  const payload = JSON.stringify({
    businessInfo: { corpType: CORP_TYPE, businessIdentifier: 'BCA1234' },
    filingInfo:   { filingTypes: [ft] },
  });
  return http.post(`${PAY_URL}/payment-requests`, payload,
    { headers: headers(token, accountId), tags: { name: 'POST /payment-requests' } });
}

function getInvoice(token, accountId, id) {
  return http.get(`${PAY_URL}/payment-requests/${id}`,
    { headers: headers(token, accountId), tags: { name: 'GET /payment-requests/{id}' } });
}

// Runs fees → create invoice → read back, asserting the expected amounts.
// exp: { filing, priority, fe, waived }  — service fee and GST always expected 0 for staff.
function runStaffCase(label, code, opts, exp) {
  const total = exp.filing + (exp.priority || 0) + (exp.fe || 0);

  // 1. Fee calculation
  const feeRes = getFees(TOKEN, ACCOUNT, code, opts);
  logIfError(`${label} GET /fees`, feeRes);
  const fee = safeJson(feeRes);
  check(feeRes, {
    [`${label} fees: HTTP 200`]:                   (r) => r.status === 200,
    [`${label} fees: total = ${total}`]:           () => eq(fee.total, total),
    [`${label} fees: filingFees = ${exp.filing}`]: () => eq(fee.filingFees, exp.filing),
    [`${label} fees: serviceFees = 0`]:            () => eq(fee.serviceFees, 0),
    [`${label} fees: priorityFees = ${exp.priority || 0}`]:      () => eqOrNull(fee.priorityFees, exp.priority || 0),
    [`${label} fees: futureEffectiveFees = ${exp.fe || 0}`]:     () => eqOrNull(fee.futureEffectiveFees, exp.fe || 0),
    [`${label} fees: gst = 0`]:                    () => eqOrNull(fee.tax && fee.tax.gst, 0),
  });

  // 2. Invoice creation
  const postRes = postInvoice(TOKEN, ACCOUNT, code, opts);
  logIfError(`${label} POST /payment-requests`, postRes);
  const inv  = safeJson(postRes);
  const item = (inv.lineItems && inv.lineItems[0]) || {};
  const invChecks = {
    [`${label} invoice: HTTP 201`]:                   (r) => r.status === 201,
    [`${label} invoice: id present`]:                 () => inv.id !== undefined,
    [`${label} invoice: statusCode COMPLETED`]:       () => inv.statusCode === 'COMPLETED',
    [`${label} invoice: total = ${total}`]:           () => eq(inv.total, total),
    [`${label} invoice: serviceFees = 0`]:            () => eq(inv.serviceFees, 0),
    [`${label} invoice: filingFees = ${exp.filing}`]: () => eq(item.filingFees, exp.filing),
    [`${label} invoice: priorityFees = ${exp.priority || 0}`]:  () => eqOrNull(item.priorityFees, exp.priority || 0),
    [`${label} invoice: futureEffectiveFees = ${exp.fe || 0}`]: () => eqOrNull(item.futureEffectiveFees, exp.fe || 0),
    [`${label} invoice: gst = 0`]:                    () => eqOrNull(inv.gst, 0),
    [`${label} invoice: paymentMethod INTERNAL`]:     () => inv.paymentMethod === 'INTERNAL',
  };
  if (exp.waived !== undefined) {
    invChecks[`${label} invoice: waivedFees = ${exp.waived}`] = () => eqOrNull(item.waivedFees, exp.waived);
  }
  check(postRes, invChecks);
  if (!inv.id) return;

  // 3. Read-back
  const getRes = getInvoice(TOKEN, ACCOUNT, inv.id);
  logIfError(`${label} GET /payment-requests/${inv.id}`, getRes);
  const got     = safeJson(getRes);
  const gotItem = (got.lineItems && got.lineItems[0]) || {};
  check(getRes, {
    [`${label} GET: HTTP 200`]:                   (r) => r.status === 200,
    [`${label} GET: total = ${total}`]:           () => eq(got.total, total),
    [`${label} GET: serviceFees = 0`]:            () => eq(got.serviceFees, 0),
    [`${label} GET: filingFees = ${exp.filing}`]: () => eq(gotItem.filingFees, exp.filing),
  });
}

export default function () {
  const ok = check(null, {
    'setup: IDIR_TOKEN present': () => !!TOKEN,
    'setup: apiKey present':     () => !!APIKEY,
    'setup: accountId present':  () => !!ACCOUNT,
    'setup: payBaseUrl present': () => !!PAY_URL,
  });
  if (!ok) return;

  // ── Suite 1: waiveFees=true → all zero ────────────────────────
  group('Suite 1 - waiveFees=true', () => {
    for (const { code, filingFee } of FILING_CODES) {
      runStaffCase(`[S1 ${code}]`, code, { waive: true }, { filing: 0, waived: filingFee });
    }
  });

  // ── Suite 2: waiveFees omitted → configured filing fee, service 0 ──
  group('Suite 2 - waiveFees omitted', () => {
    for (const { code, filingFee } of FILING_CODES) {
      runStaffCase(`[S2 ${code}]`, code, {}, { filing: filingFee });
    }
  });

  // ── Suite 3: waiveFees=false → configured filing fee, service 0 ──
  group('Suite 3 - waiveFees=false', () => {
    for (const { code, filingFee } of FILING_CODES) {
      runStaffCase(`[S3 ${code}]`, code, { waive: false }, { filing: filingFee });
    }
  });

  // ── Suite 4: priority + future effective ──────────────────────
  group('Suite 4 - priority + futureEffective', () => {
    if (PRIORITY_FEE === 0 && FUTURE_EFF_FEE === 0) {
      console.warn('Suite 4: PRIORITY_FEE and FUTURE_EFF_FEE are 0 — configure them in the Fee Admin portal and update the constants for a meaningful test.');
    }
    const flags = { priority: true, futureEffective: true };
    runStaffCase(`[S4 ${PRIORITY_CODE} waive=true]`, PRIORITY_CODE,
      { ...flags, waive: true },  { filing: 0, priority: 0, fe: 0 });
    runStaffCase(`[S4 ${PRIORITY_CODE} waive=false]`, PRIORITY_CODE,
      { ...flags, waive: false }, { filing: PRIORITY_FILING_FEE, priority: PRIORITY_FEE, fe: FUTURE_EFF_FEE });
  });

  // ── Suite 5: non-staff sends waiveFees=true (exploratory) ─────
  // Pass = waiver NOT honoured: either rejected (4xx) or fees still charged.
  group('Suite 5 - non-staff waiveFees=true', () => {
    if (!PTOKEN || !PACCT) {
      console.warn('Suite 5 skipped: set PUBLIC_TOKEN and PUBLIC_ACCOUNT_ID to run it.');
      return;
    }
    const code = 'OLAARTIQ_T';   // filing 1.00 + service 1.50 configured

    const feeRes = getFees(PTOKEN, PACCT, code, { waive: true });
    const fee = safeJson(feeRes);
    console.log(`[S5] GET /fees waiveFees=true → HTTP ${feeRes.status}, total=${fee.total}, filing=${fee.filingFees}, service=${fee.serviceFees}`);
    check(feeRes, {
      '[S5] fees: waiver not honoured for non-staff': (r) =>
        (r.status >= 400 && r.status < 500) || (typeof fee.total === 'number' && fee.total > 0),
    });

    const postRes = postInvoice(PTOKEN, PACCT, code, { waive: true });
    const inv = safeJson(postRes);
    console.log(`[S5] POST /payment-requests waiveFees=true → HTTP ${postRes.status}, total=${inv.total}, service=${inv.serviceFees}, status=${inv.statusCode}, body=${String(postRes.body).slice(0, 200)}`);
    check(postRes, {
      '[S5] invoice: waiver not honoured for non-staff': (r) =>
        (r.status >= 400 && r.status < 500) || (typeof inv.total === 'number' && inv.total > 0),
    });
  });

  sleep(1);
}

export function handleSummary(data) {
  return {
    'reports/summary.html': htmlReport(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}