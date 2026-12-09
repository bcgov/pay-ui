/**
 * #34574 - Staff transaction search: exact match for Transaction ID and Invoice # (pay-api >= 1.27.2)
 *
 * Endpoint: POST /accounts/{id}/payments/queries
 *   - Staff / admin search (viewAll=true, all accounts)  -> id + invoiceNumber are EXACT match
 *   - Client account search (single account)            -> id + invoiceNumber stay PARTIAL match
 *
 * Run:
 *   1. Paste API_KEY, STAFF_TOKEN, CC_TOKEN into CONFIG below (fresh tokens, ~5 min expiry)
 *   2. k6 run --log-format raw tests/staff-search-exact-match-test.js
 *
 * STAFF_TOKEN must belong to a staff user with the `view_all_transactions` role.
 * Read-only: this script creates nothing.
 */
import http from 'k6/http';
import { check, group } from 'k6';

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1.0'] },
};

// ======================= PASTE YOUR VALUES HERE =======================
// Paste only the token, without the word "Bearer ". Don't commit real values.
const CONFIG = {
  API_KEY: '',
  STAFF_TOKEN: '', // staff user with view_all_transactions
  CC_TOKEN: '',       // client user on account 3141
};

// Test data (account 3141). Change if needed.
const DATA = {
  CLIENT_ACCOUNT: '3141',
  INVOICE_ID: '773580',
  INVOICE_NUMBER: 'REGT00773580',
  PARTIAL_ID: '77358',                        // prefix of INVOICE_ID
  PARTIAL_INVOICE_NUMBER: '773580',           // INVOICE_NUMBER without the REGT00 prefix
  ACCOUNT_NAME_PARTIAL: 'anishtechaug27',     // part of account 3141's name (other filters stay partial)
  MAX_STAFF_MS: 5000,                         // exact staff search should come back under this
};
// ======================================================================

const isSet = (v) => v && !v.startsWith('PASTE_');
const PAY_API = __ENV.PAY_API || 'https://test.api.connect.gov.bc.ca/pay/api/v1';
const API_KEY = __ENV.API_KEY || (isSet(CONFIG.API_KEY) ? CONFIG.API_KEY : '');
const STAFF_TOKEN = __ENV.STAFF_TOKEN || (isSet(CONFIG.STAFF_TOKEN) ? CONFIG.STAFF_TOKEN : '');
const CC_TOKEN = __ENV.CC_TOKEN || (isSet(CONFIG.CC_TOKEN) ? CONFIG.CC_TOKEN : '');

const results = [];

function record(name, passed, detail) {
  results.push({ name, passed, detail });
  check(null, { [name]: () => passed });
}

function search(kind, filter) {
  const staff = kind === 'staff';
  const url = staff
    ? `${PAY_API}/accounts/0/payments/queries?viewAll=true&page=1&limit=10`
    : `${PAY_API}/accounts/${DATA.CLIENT_ACCOUNT}/payments/queries?page=1&limit=10`;
  const headers = {
    'x-apikey': API_KEY,
    Authorization: `Bearer ${staff ? STAFF_TOKEN : CC_TOKEN}`,
    'Content-Type': 'application/json',
  };
  if (!staff) headers['Account-Id'] = DATA.CLIENT_ACCOUNT;
  const res = http.post(url, JSON.stringify(filter), { headers });
  let body = null;
  try {
    body = res.json();
  } catch (e) {
    body = null;
  }
  const items = (body && body.items) || [];
  const ids = items.map((i) => String(i.id));
  const total = body && body.total !== undefined ? body.total : items.length;
  const ms = Math.round(res.timings.duration);
  const detail = `HTTP ${res.status} | ${ms}ms | total=${total} | ids=[${ids.join(',')}]`;
  return { status: res.status, total, ids, ms, detail };
}

export default function () {
  try {
    run();
  } finally {
    results.forEach((r) => console.log(`${r.passed ? 'PASS' : 'FAIL'} | ${r.name} | ${r.detail || ''}`));
    const pass = results.filter((r) => r.passed).length;
    console.log(`RESULT: ${pass}/${results.length} passed -> ${pass === results.length ? 'TICKET PASS' : 'TICKET FAIL'}`);
  }
}

function run() {
  if (!API_KEY || !STAFF_TOKEN || !CC_TOKEN) {
    throw new Error('Paste API_KEY, STAFF_TOKEN and CC_TOKEN into the CONFIG block at the top of this file.');
  }
  const { INVOICE_ID, INVOICE_NUMBER, PARTIAL_ID, PARTIAL_INVOICE_NUMBER, ACCOUNT_NAME_PARTIAL, MAX_STAFF_MS } = DATA;

  group('Staff search (viewAll) - Transaction ID', () => {
    // Warm-up: the first call pays for TLS, gateway JWT check and cold caches (~10s seen in Test). Not timed.
    const warm = search('staff', { id: INVOICE_ID });
    console.log(`INFO | warm-up call (not checked) | ${warm.detail}`);

    let r = search('staff', { id: INVOICE_ID });
    record('Guard: staff token can search all accounts (HTTP 200)', r.status === 200,
      `${r.detail}${r.status === 403 ? ' - user lacks view_all_transactions' : ''}`);
    record(`T1 staff exact id ${INVOICE_ID} -> found`, r.status === 200 && r.ids.includes(INVOICE_ID), r.detail);
    record(`T1 staff exact id response < ${MAX_STAFF_MS}ms`, r.status === 200 && r.ms < MAX_STAFF_MS, r.detail);

    r = search('staff', { id: PARTIAL_ID });
    record(`T2 staff partial id ${PARTIAL_ID} -> 0 results`, r.status === 200 && Number(r.total) === 0, r.detail);

    r = search('staff', { id: 'abc' });
    record('T3 staff non-numeric id "abc" -> 200, 0 results', r.status === 200 && Number(r.total) === 0, r.detail);

    r = search('staff', { id: ` ${INVOICE_ID} ` });
    record(`T4 staff id with spaces " ${INVOICE_ID} " -> found`, r.status === 200 && r.ids.includes(INVOICE_ID), r.detail);
  });

  group('Staff search (viewAll) - Invoice number', () => {
    let r = search('staff', { invoiceNumber: INVOICE_NUMBER });
    record(`T5 staff exact invoice # ${INVOICE_NUMBER} -> found`, r.status === 200 && r.ids.includes(INVOICE_ID), r.detail);
    record(`T5 staff exact invoice # response < ${MAX_STAFF_MS}ms`, r.status === 200 && r.ms < MAX_STAFF_MS, r.detail);

    r = search('staff', { invoiceNumber: PARTIAL_INVOICE_NUMBER });
    record(`T6 staff partial invoice # ${PARTIAL_INVOICE_NUMBER} -> 0 results`, r.status === 200 && Number(r.total) === 0, r.detail);

    r = search('staff', { invoiceNumber: INVOICE_NUMBER.toLowerCase() });
    record(`T7 staff lowercase invoice # ${INVOICE_NUMBER.toLowerCase()} -> 0 results (case-sensitive)`,
      r.status === 200 && Number(r.total) === 0, r.detail);
  });

  group('Staff search (viewAll) - other filters unchanged', () => {
    const r = search('staff', { accountName: ACCOUNT_NAME_PARTIAL });
    record(`T8 staff partial account name "${ACCOUNT_NAME_PARTIAL}" -> still matches`,
      r.status === 200 && Number(r.total) > 0, r.detail);
  });

  group(`Client search (account ${DATA.CLIENT_ACCOUNT}) - partial match preserved`, () => {
    let r = search('client', { id: PARTIAL_ID });
    record(`T10 client partial id ${PARTIAL_ID} -> finds ${INVOICE_ID}`, r.status === 200 && r.ids.includes(INVOICE_ID), r.detail);

    r = search('client', { invoiceNumber: PARTIAL_INVOICE_NUMBER });
    record(`T11a client partial invoice # ${PARTIAL_INVOICE_NUMBER} -> finds ${INVOICE_ID}`,
      r.status === 200 && r.ids.includes(INVOICE_ID), r.detail);

    r = search('client', { invoiceNumber: INVOICE_NUMBER.toLowerCase() });
    record(`T11b client lowercase invoice # -> finds ${INVOICE_ID}`, r.status === 200 && r.ids.includes(INVOICE_ID), r.detail);

    r = search('client', { id: INVOICE_ID });
    record(`T11c client exact id ${INVOICE_ID} -> found`, r.status === 200 && r.ids.includes(INVOICE_ID), r.detail);
  });
}