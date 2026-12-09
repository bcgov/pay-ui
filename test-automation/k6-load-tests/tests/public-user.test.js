import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { htmlReport } from '../libs/k6-reporter.js';
import { textSummary } from '../libs/k6-summary.js';
export { options } from '../config/options.js';
import { ENV } from '../config/env.js';

// PAY-API #35025 — Scenario 3: Public user filings (BCSC account)
//   • Fee calculation returns what is configured in pay admin
//     (0 filing fee with service fee > 0 must return a service fee > 0)
//   • Invoice creation reflects the fee calculation from the fees endpoint
//
// Run:
//   k6 run --vus 1 --iterations 1 -e ENV=test tests/public-user.test.js

// Pay admin fee schedule for BCA (filing fee + schedule service fee).
const FILING_CODES = [
  { code: 'OLAARTIQ_A', filingFee: 0,     serviceFee: 1.50 },  // key case: 0 filing, service > 0
  { code: 'OLAARTIQ_T', filingFee: 1.00,  serviceFee: 1.50 },
  { code: 'OLAARTIQ_N', filingFee: 15.00, serviceFee: 1.00 },
  { code: 'OLAARTIQ_H', filingFee: 15.00, serviceFee: 1.00 },
  { code: 'OLAARTIQ_B', filingFee: 15.00, serviceFee: 1.50 },
];

const CORP_TYPE = 'BCA';
const GST_RATE  = 0.05;   // GST on service fee only (observed: 0.075 rounds to 0.08)

// ── Credentials: paste here or pass with -e. Do NOT commit real values. ──
//const BCSC_TOKEN        = '';   // public (BCSC) user token, without "Bearer "
const PUBLIC_ACCOUNT_ID = '3188';   // an account this BCSC user is a MEMBER of
const BCSC_TOKEN = ''
const IDIR_TOKEN = ''
// const BCSC_TOKEN = ''
// const IDIR_TOKEN= ''
//const IDIR_TOKEN        = ''//tional: confirms the account has no BCA fee override

const PAY_URL  = __ENV.PAY_BASE_URL || ENV.payBaseUrl;
const AUTH_URL = __ENV.AUTH_BASE_URL || ENV.authBaseUrl;
const TOKEN    = BCSC_TOKEN || __ENV.BCSC_TOKEN;
const STAFF    = IDIR_TOKEN || __ENV.IDIR_TOKEN;
const ACCOUNT  = PUBLIC_ACCOUNT_ID || __ENV.PUBLIC_ACCOUNT_ID;
const APIKEY   = __ENV.API_KEY || ENV.apiKey;
const AUTHKEY  = __ENV.AUTH_API_KEY || ENV.authApiKey;

// ── Helpers ───────────────────────────────────────────────────────
const round2   = (n) => Math.round(n * 100) / 100;
const eq       = (a, e) => typeof a === 'number' && Math.abs(a - e) < 0.001;
const eqOrNull = (a, e) => a == null ? e === 0 : eq(a, e);

function headers(token, apiKey = APIKEY) {
  return {
    'Authorization': `Bearer ${token}`,
    'x-apikey':      apiKey,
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
function expected({ filingFee, serviceFee }) {
  const gst = round2(serviceFee * GST_RATE);
  return { filing: filingFee, service: serviceFee, gst, total: round2(filingFee + serviceFee + gst) };
}

export default function () {
  const ok = check(null, {
    'setup: BCSC_TOKEN present':        () => !!TOKEN,
    'setup: PUBLIC_ACCOUNT_ID present': () => !!ACCOUNT,
    'setup: apiKey present':            () => !!APIKEY,
    'setup: payBaseUrl present':        () => !!PAY_URL,
  });
  if (!ok) return;

  // ── 0. Pre-checks: user is a member of the account; account has no BCA override ──
  group('0 - pre-checks', () => {
    if (AUTH_URL && AUTHKEY) {
      const res = http.get(`${AUTH_URL}/users/orgs`, { headers: headers(TOKEN, AUTHKEY) });
      logIfError('GET /users/orgs', res);
      const orgs = safeJson(res).orgs || [];
      const org  = orgs.find((o) => String(o.id) === String(ACCOUNT));
      console.log(`[pre] user orgs: ${orgs.map((o) => `${o.id} (${o.orgType || o.accessType || '?'})`).join(', ') || 'none'}`);
      check(res, {
        [`[pre] BCSC user is a member of account ${ACCOUNT}`]: () => !!org,
      });
    } else {
      console.warn('authBaseUrl/authApiKey missing — skipping membership check.');
    }

    if (STAFF) {
      const res = http.get(`${PAY_URL}/accounts/${ACCOUNT}/fees`, { headers: headers(STAFF) });
      logIfError('GET /accounts/fees', res);
      const bca = (safeJson(res).accountFees || []).find((f) => f.product === 'BCA');
      console.log(`[pre] BCA account fee override: ${bca ? JSON.stringify(bca) : 'none'}`);
      check(res, {
        '[pre] accounts/fees HTTP 200':              (r) => r.status === 200,
        '[pre] no BCA fee override on the account':  () => !bca,
      });
    } else {
      console.warn('IDIR_TOKEN not set — skipping override check. Confirm accounts/{id}/fees has no BCA entry.');
    }
  });

  for (const cfg of FILING_CODES) {
    const exp = expected(cfg);
    const L = `[public ${cfg.code}]`;

    group(`public - ${cfg.code}`, () => {
      // ── 1. Fee calculation = pay admin config ──────────────
      const feeRes = http.get(`${PAY_URL}/fees/${CORP_TYPE}/${cfg.code}`,
        { headers: headers(TOKEN), tags: { name: 'GET /fees' } });
      logIfError(`${L} GET /fees`, feeRes);
      const fee = safeJson(feeRes);
      const tax = fee.tax || {};
      check(feeRes, {
        [`${L} fees: HTTP 200`]:                     (r) => r.status === 200,
        [`${L} fees: filingFees = ${exp.filing}`]:   () => eq(fee.filingFees, exp.filing),
        [`${L} fees: serviceFees = ${exp.service}`]: () => eq(fee.serviceFees, exp.service),
        [`${L} fees: serviceFeeGst = ${exp.gst}`]:   () => eqOrNull(tax.serviceFeeGst, exp.gst),
        [`${L} fees: filingFeeGst = 0`]:             () => eqOrNull(tax.filingFeeGst, 0),
        [`${L} fees: total = ${exp.total}`]:         () => eq(fee.total, exp.total),
      });

      // ── 2. Invoice creation = fee calculation ──────────────
      const payload = JSON.stringify({
        businessInfo: { corpType: CORP_TYPE, businessIdentifier: 'BCA1234' },
        filingInfo:   { filingTypes: [{ filingTypeCode: cfg.code }] },
      });
      const postRes = http.post(`${PAY_URL}/payment-requests`, payload,
        { headers: headers(TOKEN), tags: { name: 'POST /payment-requests' } });
      logIfError(`${L} POST /payment-requests`, postRes);
      const inv  = safeJson(postRes);
      const item = (inv.lineItems && inv.lineItems[0]) || {};
      const invGst = typeof inv.total === 'number'
        ? round2(inv.total - (item.filingFees || 0) - (inv.serviceFees || 0)) : undefined;
      console.log(`${L} invoice id=${inv.id} status=${inv.statusCode} method=${inv.paymentMethod} total=${inv.total}`);
      check(postRes, {
        [`${L} invoice: HTTP 201`]:                    (r) => r.status === 201,
        [`${L} invoice: id present`]:                  () => inv.id !== undefined,
        [`${L} invoice: filingFees = fees endpoint`]:  () => eq(item.filingFees, fee.filingFees),
        [`${L} invoice: serviceFees = fees endpoint`]: () => eq(inv.serviceFees, fee.serviceFees),
        [`${L} invoice: total = fees endpoint`]:       () => eq(inv.total, fee.total),
        [`${L} invoice: total = ${exp.total}`]:        () => eq(inv.total, exp.total),
        [`${L} invoice: gst = ${exp.gst}`]:            () => eq(invGst, exp.gst),
      });
      if (!inv.id) return;

      // ── 3. Read-back ───────────────────────────────────────
      const getRes = http.get(`${PAY_URL}/payment-requests/${inv.id}`,
        { headers: headers(TOKEN), tags: { name: 'GET /payment-requests/{id}' } });
      logIfError(`${L} GET /payment-requests/${inv.id}`, getRes);
      const got = safeJson(getRes);
      const gotItem = (got.lineItems && got.lineItems[0]) || {};
      check(getRes, {
        [`${L} GET: HTTP 200`]:                     (r) => r.status === 200,
        [`${L} GET: total = ${exp.total}`]:         () => eq(got.total, exp.total),
        [`${L} GET: serviceFees = ${exp.service}`]: () => eq(got.serviceFees, exp.service),
        [`${L} GET: filingFees = ${exp.filing}`]:   () => eq(gotItem.filingFees, exp.filing),
      });
    });
  }

  sleep(1);
}

export function handleSummary(data) {
  return {
    'reports/public-user.html': htmlReport(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}