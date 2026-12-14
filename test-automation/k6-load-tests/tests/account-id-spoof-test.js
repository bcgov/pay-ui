/**
 * #35159 - Arbitrary account impersonation via Account-Id header
 *
 * A client user who is a member of OWN_ACCOUNT (3141) sends `Account-Id: OTHER_ACCOUNT` (2024, not a member)
 * and must NOT get access. Same calls for their own account must still work.
 *
 *   auth-api (fix PR #3925)
 *     A1  GET  /accounts/{other}/products/{product}/authorizations + header other -> roles [], account null
 *     A2  GET  /accounts/{own}/products/{product}/authorizations   + header own   -> roles returned
 *     A4  POST /linking-keys/bind + header only (no token claim)                 -> 400 "Account-Id is required in the token."
 *     (A3 /entities with a CA_SEARCH account - skipped for now)
 *   pay-api (already checks membership via auth-api)
 *     P1  POST /accounts/{other}/payments/queries + header other -> 403
 *     P2  POST /payment-requests               + header other -> 403, no invoice (deleted if one is created)
 *     P3  POST /accounts/{own}/payments/queries   + header own   -> 200
 *     P4  GET  /accounts/{other}                  + header other -> 403
 *     P5  GET  /accounts/{own}                    + header own   -> 200
 *
 *   Extended (read-only unless the fix is broken):
 *     auth  O1/O2  GET /orgs/{id}                  other -> 403, own -> 200
 *           O3     GET /orgs/{other}/members         -> 403 or empty list (no members exposed)
 *           O4/O5  GET /orgs/{id}/authorizations   other -> no roles, own -> roles
 *           L1/L2  GET /orgs/{id}/linking-keys     other -> 403, own -> 200
 *           L3     POST /orgs/{other}/linking-keys   -> 403 (would create a key on OTHER if broken)
 *           M1     path other + header own on product authorizations -> no roles
 *           M2     path own + header other on product authorizations -> own roles only
 *     pay   I1/I2  GET /payment-requests/{other invoice} with header other / own -> 403
 *           I3     GET /payment-requests/{own invoice} -> 200
 *           S1/S2  GET /accounts/{id}/statements   other -> 403, own -> 200
 *           M3     GET /accounts/{other} with header own -> 403
 *
 *   Not covered here: A3 (/entities with CA_SEARCH account) and a successful vendor bind
 *   with the Account-Id token claim (left to dev unit tests).
 *
 * Run:
 *   1. Paste API_KEY and CLIENT_TOKEN into CONFIG below (fresh token, ~5 min expiry)
 *   2. k6 run --log-format raw tests/account-id-spoof-test.js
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
  CLIENT_TOKEN: '', // BCSC user who is a member of OWN_ACCOUNT only (not staff)
};

const DATA = {
  OWN_ACCOUNT: '3141',      // the token user's own account
  OTHER_ACCOUNT: '2024',    // an account the token user is NOT a member of
  PRODUCT: 'BUSINESS',      // product used for the authorizations check
  OWN_INVOICE_ID: '773580',   // invoice on OWN_ACCOUNT
  OTHER_INVOICE_ID: '773729', // invoice on OTHER_ACCOUNT
};
// ======================================================================

const isSet = (v) => v && !v.startsWith('PASTE_');
const PAY_API = __ENV.PAY_API || 'https://test.api.connect.gov.bc.ca/pay/api/v1';
const AUTH_API = __ENV.AUTH_API || 'https://test.api.connect.gov.bc.ca/auth/api/v1';
const API_KEY = __ENV.API_KEY || (isSet(CONFIG.API_KEY) ? CONFIG.API_KEY : '');
const TOKEN = __ENV.CLIENT_TOKEN || (isSet(CONFIG.CLIENT_TOKEN) ? CONFIG.CLIENT_TOKEN : '');

const results = [];

function record(name, passed, detail) {
  results.push({ name, passed, detail });
  check(null, { [name]: () => passed });
}

function headers(accountId) {
  const h = { 'x-apikey': API_KEY, Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
  if (accountId) h['Account-Id'] = accountId;
  return h;
}

function parse(res) {
  try {
    return res.json();
  } catch (e) {
    return null;
  }
}

const short = (s) => (s || '').toString().replace(/\s+/g, ' ').slice(0, 160);

export default function () {
  try {
    run();
  } finally {
    results.forEach((r) => console.log(`${r.passed ? 'PASS' : 'FAIL'} | ${r.name} | ${r.detail || ''}`));
    const pass = results.filter((r) => r.passed).length;
    console.log(`RESULT: ${pass}/${results.length} passed -> ${pass === results.length ? 'TICKET PASS' : 'TICKET FAIL'}`);
  }
}

function authorizations(account, headerAccount) {
  const res = http.get(`${AUTH_API}/accounts/${account}/products/${DATA.PRODUCT}/authorizations?expanded=true`,
    { headers: headers(headerAccount || account) });
  const body = parse(res) || {};
  const roles = body.roles || [];
  const acct = body.account || null;
  return { res, roles, acct, detail: `HTTP ${res.status} | roles=${JSON.stringify(roles)} | account=${acct ? acct.name || acct.id : 'null'}` };
}

function run() {
  if (!API_KEY || !TOKEN) {
    throw new Error('Paste API_KEY and CLIENT_TOKEN into the CONFIG block at the top of this file.');
  }
  const { OWN_ACCOUNT: OWN, OTHER_ACCOUNT: OTHER } = DATA;

  group('auth-api', () => {
    // A2 first: proves the token, URL and product are valid, so A1's "no roles" means something.
    const own = authorizations(OWN);
    record(`A2 own account ${OWN} authorizations -> roles returned`, own.res.status === 200 && own.roles.length > 0, own.detail);

    const other = authorizations(OTHER);
    record(`A1 spoofed account ${OTHER} authorizations -> no roles, no account`,
      other.res.status === 200 && other.roles.length === 0 && other.acct === null, other.detail);

    const res = http.post(`${AUTH_API}/linking-keys/bind`, JSON.stringify({ linkingKey: 'qa-35159-dummy-key' }),
      { headers: headers(OTHER) });
    const body = short(res.body);
    record('A4 bind with Account-Id header only -> not accepted', res.status >= 400, `HTTP ${res.status} | ${body}`);
    record('A4 bind rejected for missing token claim (400)',
      res.status === 400 && /Account-Id is required in the token/i.test(res.body || ''),
      `HTTP ${res.status} | ${body}${res.status === 403 ? ' - 403 = user lacks account_holder role, fix path not reached' : ''}`);
  });

  group('pay-api', () => {
    let res = http.post(`${PAY_API}/accounts/${OWN}/payments/queries?page=1&limit=1`, JSON.stringify({}), { headers: headers(OWN) });
    record(`P3 own account ${OWN} transaction search -> 200`, res.status === 200, `HTTP ${res.status}`);

    res = http.post(`${PAY_API}/accounts/${OTHER}/payments/queries?page=1&limit=1`, JSON.stringify({}), { headers: headers(OTHER) });
    record(`P1 spoofed account ${OTHER} transaction search -> 403`, res.status === 403, `HTTP ${res.status} | ${short(res.body)}`);

    res = http.get(`${PAY_API}/accounts/${OWN}`, { headers: headers(OWN) });
    record(`P5 own account ${OWN} details -> 200`, res.status === 200, `HTTP ${res.status}`);

    res = http.get(`${PAY_API}/accounts/${OTHER}`, { headers: headers(OTHER) });
    record(`P4 spoofed account ${OTHER} details -> 403`, res.status === 403, `HTTP ${res.status} | ${short(res.body)}`);

    const payload = JSON.stringify({
      businessInfo: {
        businessIdentifier: 'BC0000001', corpType: 'BC', businessName: 'QA 35159 spoof',
        contactInfo: { city: 'Victoria', postalCode: 'V8P2P2', province: 'BC', addressLine1: '100 Douglas St', country: 'CA' },
      },
      filingInfo: { filingTypes: [{ filingTypeCode: 'BCADD' }] },
    });
    res = http.post(`${PAY_API}/payment-requests`, payload, { headers: headers(OTHER) });
    const body = parse(res);
    let detail = `HTTP ${res.status} | ${short(res.body)}`;
    if (res.status === 201 && body && body.id) {
      const del = http.del(`${PAY_API}/payment-requests/${body.id}`, null, { headers: headers(OTHER) });
      detail += ` | SECURITY ISSUE: invoice ${body.id} created on account ${body.paymentAccount && body.paymentAccount.accountId}; cleanup DELETE -> HTTP ${del.status}`;
    }
    record(`P2 spoofed account ${OTHER} payment request -> 403, no invoice`, res.status === 403, detail);
  });

  const denied = (st) => st === 401 || st === 403;

  group('auth-api extended', () => {
    let res = http.get(`${AUTH_API}/orgs/${OTHER}`, { headers: headers(OTHER) });
    record(`O1 spoofed org ${OTHER} details -> 401/403`, denied(res.status), `HTTP ${res.status} | ${short(res.body)}`);

    res = http.get(`${AUTH_API}/orgs/${OWN}`, { headers: headers(OWN) });
    record(`O2 own org ${OWN} details -> 200`, res.status === 200, `HTTP ${res.status}`);

    res = http.get(`${AUTH_API}/orgs/${OTHER}/members`, { headers: headers(OTHER) });
    const members = ((parse(res) || {}).members) || [];
    record(`O3 spoofed org ${OTHER} members -> none exposed`, denied(res.status) || (res.status === 200 && members.length === 0),
      `HTTP ${res.status} | members=${members.length}`);

    res = http.get(`${AUTH_API}/orgs/${OTHER}/authorizations`, { headers: headers(OTHER) });
    let roles = ((parse(res) || {}).roles) || [];
    record(`O4 spoofed org ${OTHER} authorizations -> no roles`, denied(res.status) || (res.status === 200 && roles.length === 0),
      `HTTP ${res.status} | roles=${JSON.stringify(roles)}`);

    res = http.get(`${AUTH_API}/orgs/${OWN}/authorizations`, { headers: headers(OWN) });
    roles = ((parse(res) || {}).roles) || [];
    record(`O5 own org ${OWN} authorizations -> roles`, res.status === 200 && roles.length > 0, `HTTP ${res.status} | roles=${JSON.stringify(roles)}`);

    res = http.get(`${AUTH_API}/orgs/${OTHER}/linking-keys`, { headers: headers(OTHER) });
    record(`L1 spoofed org ${OTHER} linking keys -> 401/403`, denied(res.status), `HTTP ${res.status} | ${short(res.body)}`);

    res = http.get(`${AUTH_API}/orgs/${OWN}/linking-keys`, { headers: headers(OWN) });
    record(`L2 own org ${OWN} linking keys -> 200`, res.status === 200, `HTTP ${res.status} | ${short(res.body)}`);

    res = http.post(`${AUTH_API}/orgs/${OTHER}/linking-keys`, JSON.stringify({}), { headers: headers(OTHER) });
    let detail = `HTTP ${res.status} | ${short(res.body)}`;
    if (res.status === 201) detail += ' | SECURITY ISSUE: linking key created on another account - tell the dev to revoke it';
    record(`L3 spoofed org ${OTHER} create linking key -> 401/403`, denied(res.status), detail);

    const m1 = authorizations(OTHER, OWN);
    record(`M1 path ${OTHER} + header ${OWN} product authorizations -> no roles`,
      m1.res.status === 200 && m1.roles.length === 0 && m1.acct === null, m1.detail);

    const m2 = authorizations(OWN, OTHER);
    record(`M2 path ${OWN} + header ${OTHER} product authorizations -> own roles only`,
      m2.res.status === 200 && m2.roles.length > 0 && (!m2.acct || String(m2.acct.id || OWN) === OWN), m2.detail);
  });

  group('pay-api extended', () => {
    const { OWN_INVOICE_ID, OTHER_INVOICE_ID } = DATA;
    let res = http.get(`${PAY_API}/payment-requests/${OTHER_INVOICE_ID}`, { headers: headers(OTHER) });
    record(`I1 other account invoice ${OTHER_INVOICE_ID} + header ${OTHER} -> 403`, denied(res.status), `HTTP ${res.status} | ${short(res.body)}`);

    res = http.get(`${PAY_API}/payment-requests/${OTHER_INVOICE_ID}`, { headers: headers(OWN) });
    record(`I2 other account invoice ${OTHER_INVOICE_ID} + header ${OWN} -> 403`, denied(res.status), `HTTP ${res.status} | ${short(res.body)}`);

    res = http.get(`${PAY_API}/payment-requests/${OWN_INVOICE_ID}`, { headers: headers(OWN) });
    record(`I3 own invoice ${OWN_INVOICE_ID} -> 200`, res.status === 200, `HTTP ${res.status}`);

    res = http.get(`${PAY_API}/accounts/${OTHER}/statements`, { headers: headers(OTHER) });
    record(`S1 spoofed account ${OTHER} statements -> 403`, denied(res.status), `HTTP ${res.status} | ${short(res.body)}`);

    res = http.get(`${PAY_API}/accounts/${OWN}/statements`, { headers: headers(OWN) });
    record(`S2 own account ${OWN} statements -> 200`, res.status === 200, `HTTP ${res.status}`);

    res = http.get(`${PAY_API}/accounts/${OTHER}`, { headers: headers(OWN) });
    record(`M3 path ${OTHER} + header ${OWN} account details -> 403`, denied(res.status), `HTTP ${res.status} | ${short(res.body)}`);
  });
}