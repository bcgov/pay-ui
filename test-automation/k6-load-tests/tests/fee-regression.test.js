import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { htmlReport } from '../libs/k6-reporter.js';
import { textSummary } from '../libs/k6-summary.js';
export { options } from '../config/options.js';
import { ENV } from '../config/env.js';

// PAY-API #35025 — Scenario 6: General fee regression
//   Priority / future effective / variable fees, on a public account (no override)
//   and a GovN account (BCA service fee override), fee calculation + invoice creation.
//
// Fee admin setup BEFORE running (revert afterwards):
//   OLAARTIQ_N  priority = 20.00, future effective = 20.00
//   OLAARTIQ_A  priority = 20.00, future effective = 20.00
//   OLAARTIQ_T  leave priority / FE NOT configured (control: flags sent, no fee)
//   Variable fee (optional): turn on Variable Fee Flag for VARIABLE.code, then set VARIABLE.enabled = true
//
// Run:
//   k6 run --vus 1 --iterations 1 -e ENV=test tests/fee-regression.test.js

// ── Fee schedule (must match Fee admin) ──────────────────────────────
const CODES = [
  { code: 'OLAARTIQ_N', filingFee: 15.00, serviceFee: 1.00, priorityFee: 20.00, feFee: 20.00 },
  { code: 'OLAARTIQ_A', filingFee: 0,     serviceFee: 1.50, priorityFee: 20.00, feFee: 20.00 }, // new logic + extras
  { code: 'OLAARTIQ_T', filingFee: 1.00,  serviceFee: 1.50, priorityFee: 0,     feFee: 0     }, // control
];

const VARIANTS = [
  { name: 'none' },
  { name: 'priority',        priority: true },
  { name: 'futureEffective', futureEffective: true },
  { name: 'both',            priority: true, futureEffective: true },
];

// Variable fee — field names are an ASSUMPTION; confirm with dev and adjust.
const VARIABLE = {
  enabled:    false,              // set true after turning on Variable Fee Flag in Fee admin
  code:       'OLAARTIQ_B',
  amount:     25.00,
  serviceFee: 1.50,               // schedule service fee for this code
  bodyField:  'fee',              // field on filingTypes[] in POST /payment-requests
  queryParam: 'variableFeeAmount' // query param on GET /fees
};

// ── Accounts ───────────────────────────────────────────────────────
// serviceOverride: BCA account service fee override (null = use fee schedule)
const PUBLIC_TOKEN = '';   // BCSC user token for 3141
const GOVN_TOKEN   = '';   // BCeID user token for 3179
const IDIR_TOKEN   = '';   // optional: verifies account overrides before testing

const ACCOUNTS = [
  { label: 'public-3141', id: '3141', token: PUBLIC_TOKEN || __ENV.PUBLIC_TOKEN, serviceOverride: null, overrideCode: null },
  { label: 'govn-3179',   id: '3179', token: GOVN_TOKEN   || __ENV.GOVN_TOKEN,   serviceOverride: 1.00, overrideCode: 'TRF02' },
];

const CORP_TYPE = 'BCA';
const GST_RATE  = 0.05;   // service fee GST only; statutory (filing/priority/FE) GST not added
const PAY_URL   = __ENV.PAY_BASE_URL || ENV.payBaseUrl;
const APIKEY    = __ENV.API_KEY || ENV.apiKey;
const STAFF     = IDIR_TOKEN || __ENV.IDIR_TOKEN;

// ── Helpers ───────────────────────────────────────────────────────
const round2   = (n) => Math.round(n * 100) / 100;
const eq       = (a, e) => typeof a === 'number' && Math.abs(a - e) < 0.001;
const eqOrNull = (a, e) => a == null ? e === 0 : eq(a, e);

function headers(token, accountId) {
  return {
    'Authorization': `Bearer ${token}`,
    'x-apikey':      APIKEY,
    'Content-Type':  'application/json',
    'Account-Id':    accountId,
  };
}
function safeJson(res) { try { return res.json(); } catch (e) { return {}; } }
function logIfError(label, res) {
  if (res.status < 200 || res.status >= 300) {
    console.error(`${label} → HTTP ${res.status}: ${String(res.body).slice(0, 300)}`);
  }
}

function expected(acct, { filingFee, serviceFee, priorityFee = 0, feFee = 0 }, v) {
  const service  = acct.serviceOverride != null ? acct.serviceOverride : serviceFee;
  const priority = v.priority ? priorityFee : 0;
  const fe       = v.futureEffective ? feFee : 0;
  const gst      = round2(service * GST_RATE);
  return { filing: filingFee, priority, fe, service, gst,
           total: round2(filingFee + priority + fe + service + gst) };
}

// One fee-calc + invoice + read-back cycle.
function runCase(acct, L, code, exp, { query = '', filingType }) {
  // 1. Fee calculation
  const feeRes = http.get(`${PAY_URL}/fees/${CORP_TYPE}/${code}${query}`,
    { headers: headers(acct.token, acct.id), tags: { name: 'GET /fees' } });
  logIfError(`${L} GET /fees`, feeRes);
  const fee = safeJson(feeRes);
  const tax = fee.tax || {};
  check(feeRes, {
    [`${L} fees: HTTP 200`]:                        (r) => r.status === 200,
    [`${L} fees: filingFees = ${exp.filing}`]:      () => eq(fee.filingFees, exp.filing),
    [`${L} fees: priorityFees = ${exp.priority}`]:  () => eqOrNull(fee.priorityFees, exp.priority),
    [`${L} fees: futureEffectiveFees = ${exp.fe}`]: () => eqOrNull(fee.futureEffectiveFees, exp.fe),
    [`${L} fees: serviceFees = ${exp.service}`]:    () => eq(fee.serviceFees, exp.service),
    [`${L} fees: serviceFeeGst = ${exp.gst}`]:      () => eqOrNull(tax.serviceFeeGst, exp.gst),
    [`${L} fees: filingFeeGst = 0`]:                () => eqOrNull(tax.filingFeeGst, 0),
    [`${L} fees: total = ${exp.total}`]:            () => eq(fee.total, exp.total),
  });

  // 2. Invoice creation = fee calculation
  const payload = JSON.stringify({
    businessInfo: { corpType: CORP_TYPE, businessIdentifier: 'BCA1234' },
    filingInfo:   { filingTypes: [filingType] },
  });
  const postRes = http.post(`${PAY_URL}/payment-requests`, payload,
    { headers: headers(acct.token, acct.id), tags: { name: 'POST /payment-requests' } });
  logIfError(`${L} POST /payment-requests`, postRes);
  const inv  = safeJson(postRes);
  const item = (inv.lineItems && inv.lineItems[0]) || {};
  console.log(`${L} invoice id=${inv.id} status=${inv.statusCode} method=${inv.paymentMethod} total=${inv.total}`);
  check(postRes, {
    [`${L} invoice: HTTP 201`]:                            (r) => r.status === 201,
    [`${L} invoice: id present`]:                          () => inv.id !== undefined,
    [`${L} invoice: filingFees = fees endpoint`]:          () => eq(item.filingFees, fee.filingFees),
    [`${L} invoice: priorityFees = fees endpoint`]:        () => eqOrNull(item.priorityFees, fee.priorityFees || 0),
    [`${L} invoice: futureEffectiveFees = fees endpoint`]: () => eqOrNull(item.futureEffectiveFees, fee.futureEffectiveFees || 0),
    [`${L} invoice: serviceFees = fees endpoint`]:         () => eq(inv.serviceFees, fee.serviceFees),
    [`${L} invoice: total = fees endpoint`]:               () => eq(inv.total, fee.total),
    [`${L} invoice: total = ${exp.total}`]:                () => eq(inv.total, exp.total),
  });
  if (!inv.id) return;

  // 3. Read-back
  const getRes = http.get(`${PAY_URL}/payment-requests/${inv.id}`,
    { headers: headers(acct.token, acct.id), tags: { name: 'GET /payment-requests/{id}' } });
  logIfError(`${L} GET /payment-requests/${inv.id}`, getRes);
  const got = safeJson(getRes);
  check(getRes, {
    [`${L} GET: HTTP 200`]:             (r) => r.status === 200,
    [`${L} GET: total = ${exp.total}`]: () => eq(got.total, exp.total),
  });
}

export default function () {
  check(null, { 'setup: payBaseUrl present': () => !!PAY_URL });

  for (const acct of ACCOUNTS) {
    group(acct.label, () => {
      if (!acct.token) {
        console.warn(`${acct.label}: no token set — skipping.`);
        check(null, { [`[${acct.label}] token present`]: () => false });
        return;
      }

      // 0. Override guard (optional, needs IDIR)
      if (STAFF) {
        const res = http.get(`${PAY_URL}/accounts/${acct.id}/fees`, { headers: headers(STAFF, acct.id) });
        logIfError(`[${acct.label}] GET /accounts/fees`, res);
        const bca = (safeJson(res).accountFees || []).find((f) => f.product === 'BCA');
        console.log(`[${acct.label}] BCA override: ${bca ? `${bca.applyFilingFees}/${bca.serviceFeeCode}` : 'none'}`);
        check(res, {
          [`[${acct.label}] accounts/fees HTTP 200`]: (r) => r.status === 200,
          [`[${acct.label}] BCA override = ${acct.overrideCode || 'none'}`]: (r) => r.status === 200 &&
            (acct.overrideCode ? (bca && bca.applyFilingFees === true && bca.serviceFeeCode === acct.overrideCode) : !bca),
        });
      }

      // 1. Priority / future effective matrix
      for (const cfg of CODES) {
        for (const v of VARIANTS) {
          const q = [];
          const ft = { filingTypeCode: cfg.code };
          if (v.priority)        { q.push('priority=true');        ft.priority = true; }
          if (v.futureEffective) { q.push('futureEffective=true'); ft.futureEffective = true; }
          runCase(acct, `[${acct.label} ${cfg.code} ${v.name}]`, cfg.code, expected(acct, cfg, v),
                  { query: q.length ? `?${q.join('&')}` : '', filingType: ft });
        }
      }

      // 2. Variable fee
      if (VARIABLE.enabled) {
        const exp = expected(acct, { filingFee: VARIABLE.amount, serviceFee: VARIABLE.serviceFee }, {});
        runCase(acct, `[${acct.label} ${VARIABLE.code} variable ${VARIABLE.amount}]`, VARIABLE.code, exp, {
          query: `?${VARIABLE.queryParam}=${VARIABLE.amount}`,
          filingType: { filingTypeCode: VARIABLE.code, [VARIABLE.bodyField]: VARIABLE.amount },
        });
      } else {
        console.warn(`[${acct.label}] variable fee case skipped (VARIABLE.enabled = false).`);
      }
    });
  }

  sleep(1);
}

export function handleSummary(data) {
  return {
    'reports/fee-regression.html': htmlReport(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}