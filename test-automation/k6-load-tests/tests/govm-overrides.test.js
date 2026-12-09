import http from 'k6/http';
import { check, group, sleep } from 'k6';
import encoding from 'k6/encoding';
import { htmlReport } from '../libs/k6-reporter.js';
import { textSummary } from '../libs/k6-summary.js';
export { options } from '../config/options.js';
import { ENV } from '../config/env.js';

// PAY-API #35025 — GovM (IDIR) account overrides  [retest with a GovM account token, not a staff token]
//   • Fee calculation reflects pay admin config (incl. new zero-filing-fee logic)
//   • Account overrides (Product Fee → BC Assessment) are the end result when they exist
//   • Invoice creation reflects the fee calculation from the fees endpoint
//
// HOW TO USE
//   1. Set the BC Assessment Product Fee on the account in Auth admin.
//   2. Run with the matching STEP:
//        k6 run --vus 1 --iterations 1 -e ENV=test -e STEP=baseline tests/govm-overrides.test.js
//   3. Change the override, re-run with the next STEP.

// ── Override steps: must match what is set on the account for BC Assessment ──
const STEPS = {
  baseline:  { applyFilingFees: true,  serviceFee: 1.50, serviceFeeCode: 'TRF01' }, // Yes / $1.50 (initial on 3187)
  svc100:    { applyFilingFees: true,  serviceFee: 1.00, serviceFeeCode: 'TRF02' }, // Yes / $1.00
  svc0:      { applyFilingFees: true,  serviceFee: 0.00, serviceFeeCode: 'TRF04' }, // Yes / $0.00
  noStat:    { applyFilingFees: false, serviceFee: 1.50, serviceFeeCode: 'TRF01' }, // No  / $1.50
  noStat100: { applyFilingFees: false, serviceFee: 1.00, serviceFeeCode: 'TRF02' }, // No  / $1.00
  noStat0:   { applyFilingFees: false, serviceFee: 0.00, serviceFeeCode: 'TRF04' }, // No  / $0.00 (old test's Override 2)
};
const STEP_NAME = __ENV.STEP || 'baseline';
const STEP = STEPS[STEP_NAME];
if (!STEP) throw new Error(`Unknown STEP "${STEP_NAME}". Valid: ${Object.keys(STEPS).join(', ')}`);

// BCA codes with a service fee configured in the fee schedule (from pay admin).
// filingFee = configured statutory fee.
const IQ_CODES = [
  { code: 'OLAARTIQ_A', filingFee: 0    },   // zero filing fee → new logic must still charge service fee
  // -e T_FILING=0 → use after changing OLAARTIQ_T's filing fee to $0.00 in Fee admin (fee schedule change test)
  { code: 'OLAARTIQ_T', filingFee: __ENV.T_FILING !== undefined ? Number(__ENV.T_FILING) : 1.00 },
  { code: 'OLAARTIQ_N', filingFee: 15.00 },
  { code: 'OLAARTIQ_H', filingFee: 15.00 },
  { code: 'OLAARTIQ_B', filingFee: 15.00 },
];
// The other 8 codes from the original 12-code GovM run. Run with -e CODES=all.
// ASSUMPTION: the account's service fee override applies to these codes too.
const OQ_AQ_CODES = [
  { code: 'OLAARTOQ_A', filingFee: 0    },
  { code: 'OLAARTAQ_A', filingFee: 0    },
  { code: 'OLAARTOQ_T', filingFee: 0    },
  { code: 'OLAARTAQ_T', filingFee: 0    },
  { code: 'OLAARTOQ_N', filingFee: 2.00 },
  { code: 'OLAARTAQ_N', filingFee: 4.00 },
  { code: 'OLAARTOQ_H', filingFee: 2.00 },
  { code: 'OLAARTAQ_H', filingFee: 1.83 },
];
const FILING_CODES = __ENV.CODES === 'all' ? IQ_CODES.concat(OQ_AQ_CODES) : IQ_CODES;

const CORP_TYPE = 'BCA';
const GST_RATE  = 0.05;   // GST applies to the service fee only (filingFeeGst = 0 observed)

// ── Credentials: paste here or pass with -e. Do NOT commit real values. ──
const GOVM_TOKEN  = '';   // GovM account user token (without "Bearer ") — must NOT have the staff role
const IDIR_TOKEN  = '';   // optional: verifies the account override is set as STEP says before testing
const GOVM_ACCOUNT_ID = '3187';

const PAY_URL = __ENV.PAY_BASE_URL || ENV.payBaseUrl;
const TOKEN   = GOVM_TOKEN || __ENV.GOVM_TOKEN;
const STAFF   = IDIR_TOKEN  || __ENV.IDIR_TOKEN;
const APIKEY  = __ENV.API_KEY || ENV.apiKey;
const ACCOUNT = __ENV.GOVM_ACCOUNT_ID || GOVM_ACCOUNT_ID;

// ── Helpers ───────────────────────────────────────────────────────
const round2   = (n) => Math.round(n * 100) / 100;
const eq       = (a, e) => typeof a === 'number' && Math.abs(a - e) < 0.001;
const eqOrNull = (a, e) => a == null ? e === 0 : eq(a, e);

function headers(token) {
  return {
    'Authorization': `Bearer ${token}`,
    'x-apikey':      APIKEY,
    'Content-Type':  'application/json',
    'Account-Id':    ACCOUNT,
  };
}
function safeJson(res) { try { return res.json(); } catch (e) { return {}; } }
function logIfError(label, res) {
  if (res.status < 200 || res.status >= 300) {
    console.error(`${label} → HTTP ${res.status}: ${String(res.body).slice(0, 300)}`);
  }
}

function expected(filingFee) {
  const filing  = STEP.applyFilingFees ? filingFee : 0;
  const service = STEP.serviceFee;                 // applies even when filing = 0 (ticket #35025)
  const gst     = round2(service * GST_RATE);
  return { filing, service, gst, total: round2(filing + service + gst) };
}

export default function () {
  const ok = check(null, {
    'setup: GOVM_TOKEN present': () => !!TOKEN,
    'setup: apiKey present':      () => !!APIKEY,
    'setup: payBaseUrl present':  () => !!PAY_URL,
  });
  if (!ok) return;
  // The GovM token must not carry the staff role, or service fees are always 0 (staff exemption).
  let tokenRoles = [];
  try { tokenRoles = JSON.parse(encoding.b64decode(TOKEN.split('.')[1], 'rawurl', 's')).realm_access.roles || []; } catch (e) { /* ignore */ }
  check(null, { 'setup: GovM token is NOT a staff token': () => tokenRoles.length > 0 && !tokenRoles.includes('staff') });
  console.log(`▶ STEP=${STEP_NAME} | account ${ACCOUNT} | BCA applyFilingFees=${STEP.applyFilingFees}, serviceFee=${STEP.serviceFee}`);

  // ── 0. Guard: confirm the account override matches STEP (needs IDIR token) ──
  if (STAFF) {
    group('0 - account override matches STEP', () => {
      const res = http.get(`${PAY_URL}/accounts/${ACCOUNT}/fees`, { headers: headers(STAFF) });
      logIfError('GET /accounts/fees', res);
      const bca = (safeJson(res).accountFees || []).find((f) => f.product === 'BCA') || {};
      console.log(`[override] BCA applyFilingFees=${bca.applyFilingFees}, serviceFeeCode=${bca.serviceFeeCode}, version=${bca.version}`);
      check(res, {
        '[override] HTTP 200':                                          (r) => r.status === 200,
        [`[override] applyFilingFees = ${STEP.applyFilingFees}`]:       () => bca.applyFilingFees === STEP.applyFilingFees,
        [`[override] serviceFeeCode = ${STEP.serviceFeeCode}`]:         () => bca.serviceFeeCode === STEP.serviceFeeCode,
      });
    });
  } else {
    console.warn('IDIR_TOKEN not set — skipping override guard. Make sure the account setting matches STEP.');
  }

  for (const { code, filingFee } of FILING_CODES) {
    const exp = expected(filingFee);
    const L = `[${STEP_NAME} ${code}]`;

    group(`${STEP_NAME} - ${code}`, () => {
      // ── 1. Fee calculation ──────────────────────────────────
      const feeRes = http.get(`${PAY_URL}/fees/${CORP_TYPE}/${code}`,
        { headers: headers(TOKEN), tags: { name: 'GET /fees' } });
      logIfError(`${L} GET /fees`, feeRes);
      const fee = safeJson(feeRes);
      const tax = fee.tax || {};
      check(feeRes, {
        [`${L} fees: HTTP 200`]:                         (r) => r.status === 200,
        [`${L} fees: filingFees = ${exp.filing}`]:       () => eq(fee.filingFees, exp.filing),
        [`${L} fees: serviceFees = ${exp.service}`]:     () => eq(fee.serviceFees, exp.service),
        [`${L} fees: serviceFeeGst = ${exp.gst}`]:       () => eqOrNull(tax.serviceFeeGst, exp.gst),
        [`${L} fees: filingFeeGst = 0`]:                 () => eqOrNull(tax.filingFeeGst, 0),
        [`${L} fees: total = ${exp.total}`]:             () => eq(fee.total, exp.total),
      });

      // ── 2. Invoice creation — must reflect the fee calculation ──
      const payload = JSON.stringify({
        businessInfo: { corpType: CORP_TYPE, businessIdentifier: 'BCA1234' },
        filingInfo:   { filingTypes: [{ filingTypeCode: code }] },
      });
      const postRes = http.post(`${PAY_URL}/payment-requests`, payload,
        { headers: headers(TOKEN), tags: { name: 'POST /payment-requests' } });
      logIfError(`${L} POST /payment-requests`, postRes);
      const inv  = safeJson(postRes);
      const item = (inv.lineItems && inv.lineItems[0]) || {};
      const invGst = typeof inv.total === 'number' ? round2(inv.total - (item.filingFees || 0) - (inv.serviceFees || 0)) : undefined;
      console.log(`${L} invoice id=${inv.id} status=${inv.statusCode} method=${inv.paymentMethod} total=${inv.total}`);
      check(postRes, {
        [`${L} invoice: HTTP 201`]:                      (r) => r.status === 201,
        [`${L} invoice: id present`]:                    () => inv.id !== undefined,
        [`${L} invoice: filingFees = fees endpoint`]:    () => eq(item.filingFees, fee.filingFees),
        [`${L} invoice: serviceFees = fees endpoint`]:   () => eq(inv.serviceFees, fee.serviceFees),
        [`${L} invoice: total = fees endpoint`]:         () => eq(inv.total, fee.total),
        [`${L} invoice: total = ${exp.total}`]:          () => eq(inv.total, exp.total),
        [`${L} invoice: gst = ${exp.gst}`]:              () => eq(invGst, exp.gst),
      });
      if (!inv.id) return;

      // ── 3. Read-back ────────────────────────────────────────
      const getRes = http.get(`${PAY_URL}/payment-requests/${inv.id}`,
        { headers: headers(TOKEN), tags: { name: 'GET /payment-requests/{id}' } });
      logIfError(`${L} GET /payment-requests/${inv.id}`, getRes);
      const got = safeJson(getRes);
      const gotItem = (got.lineItems && got.lineItems[0]) || {};
      check(getRes, {
        [`${L} GET: HTTP 200`]:                          (r) => r.status === 200,
        [`${L} GET: total = ${exp.total}`]:              () => eq(got.total, exp.total),
        [`${L} GET: serviceFees = ${exp.service}`]:      () => eq(got.serviceFees, exp.service),
        [`${L} GET: filingFees = ${exp.filing}`]:        () => eq(gotItem.filingFees, exp.filing),
      });
    });
  }

  sleep(1);
}

export function handleSummary(data) {
  return {
    [`reports/govm-${STEP_NAME}.html`]: htmlReport(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}