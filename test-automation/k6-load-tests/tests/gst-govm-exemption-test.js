/**
 * #35100 - GST exemption for GOVM (EJV) accounts - retest of pay-api 1.27.2
 *
 * Verifies in one run:
 *   1. pay-api version is >= 1.27.2
 *   2. Guard: GST flags are ON (non-GOVM preview has GST) - otherwise the GOVM checks would pass falsely
 *   3. GOVM fee preview WITH Account-Id   -> no GST            (the new fix)
 *   4. GOVM fee preview WITHOUT Account-Id -> GST shown         (by design, account unknown)
 *   5. Non-GOVM fee preview               -> GST charged       (regression)
 *   6. Name Request fee preview (priority) GOVM vs non-GOVM    (UI scenario at API level)
 *   7. GOVM invoice  (POST /payment-requests) -> EJV, no GST   (regression of first fix)
 *   8. Non-GOVM invoice -> GST charged, then deleted (cleanup)
 *
 * Pre-req: Fee Admin -> GST flags ON for BC/BCADD and NRO/NM620. Turn them OFF after.
 *
 * Run:
 *   1. Paste API_KEY, GOVM_TOKEN, CC_TOKEN into the CONFIG block below (fresh tokens, ~5 min expiry)
 *   2. k6 run --log-format raw tests/gst-govm-exemption-test.js
 *   (-e API_KEY=... etc. on the CLI still works and overrides CONFIG)
 *
 * Optional env: PAY_API, GOVM_ACCOUNT (2024), CC_ACCOUNT (3141), CORP (BC), FILING (BCADD),
 *               NR_CORP (NRO), NR_FILING (NM620), GST_RATE (0.05), MIN_VERSION (1.27.2),
 *               CREATE_INVOICES (true) - set false to skip steps 7-8.
 *
 * Note: the GOVM invoice (step 7) is APPROVED immediately and cannot be deleted. Its id is logged.
 */
import http from 'k6/http';
import { check, group } from 'k6';

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1.0'] }, // any failed check -> non-zero exit code
};

// ======================= PASTE YOUR VALUES HERE =======================
// Tokens expire in ~5 min - paste fresh ones right before running.
// Paste only the token, without the word "Bearer ".
// Do not commit this file with real tokens/keys in it.
const CONFIG = {
  API_KEY: '',        // supplied with -e API_KEY=<value>
  GOVM_TOKEN: '',  // IDIR user on GOVM account 2024 (BRTEST4)
  CC_TOKEN: '',      // BCSC user on credit-card account 3141
};
// ======================================================================

const isSet = (v) => v && !v.startsWith('PASTE_');
const PAY_API = __ENV.PAY_API || 'https://test.api.connect.gov.bc.ca/pay/api/v1';
const API_KEY = __ENV.API_KEY || (isSet(CONFIG.API_KEY) ? CONFIG.API_KEY : '');
const GOVM_TOKEN = __ENV.GOVM_TOKEN || (isSet(CONFIG.GOVM_TOKEN) ? CONFIG.GOVM_TOKEN : '');
const CC_TOKEN = __ENV.CC_TOKEN || (isSet(CONFIG.CC_TOKEN) ? CONFIG.CC_TOKEN : '');
const GOVM_ACCOUNT = __ENV.GOVM_ACCOUNT || '2024';
const CC_ACCOUNT = __ENV.CC_ACCOUNT || '3141';
const CORP = __ENV.CORP || 'BC';
const FILING = __ENV.FILING || 'BCADD';
const NR_CORP = __ENV.NR_CORP || 'NRO';
const NR_FILING = __ENV.NR_FILING || 'NM620';
const GST_RATE = parseFloat(__ENV.GST_RATE || '0.05');
const MIN_VERSION = __ENV.MIN_VERSION || '1.27.2';
const CREATE_INVOICES = (__ENV.CREATE_INVOICES || 'true').toLowerCase() === 'true';

const results = [];

function headers(token, accountId) {
  const h = {
    'x-apikey': API_KEY,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  if (accountId) h['Account-Id'] = accountId;
  return h;
}

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.011;

function record(name, passed, detail) {
  results.push({ name, passed, detail });
  check(null, { [name]: () => passed });
}

function parse(res) {
  try {
    return res.json();
  } catch (e) {
    return null;
  }
}

/** Expected GST from a fee response: statutory part (filing+priority+FE) and service part, each rounded. */
function expectedGst(fee) {
  const statutory = Number(fee.filingFees || 0) + Number(fee.priorityFees || 0) + Number(fee.futureEffectiveFees || 0);
  return r2(r2(statutory * GST_RATE) + r2(Number(fee.serviceFees || 0) * GST_RATE));
}

function netTotal(fee) {
  return r2(
    Number(fee.filingFees || 0) + Number(fee.priorityFees || 0) + Number(fee.futureEffectiveFees || 0) +
      Number(fee.serviceFees || 0) + Number(fee.processingFees || 0)
  );
}

function getFee(corp, filing, token, accountId, priority) {
  const url = `${PAY_API}/fees/${corp}/${filing}${priority ? '?priority=true' : ''}`;
  const res = http.get(url, { headers: headers(token, accountId) });
  return { res, body: parse(res) };
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

function paymentRequestBody(name) {
  return JSON.stringify({
    businessInfo: {
      businessIdentifier: 'BC0000001',
      corpType: CORP,
      businessName: name,
      contactInfo: {
        city: 'Victoria',
        postalCode: 'V8P2P2',
        province: 'BC',
        addressLine1: '100 Douglas St',
        country: 'CA',
      },
    },
    filingInfo: { filingTypes: [{ filingTypeCode: FILING }] },
  });
}

export default function () {
  try {
    run();
  } finally {
    printResults();
  }
}

function run() {
  if (!API_KEY || !GOVM_TOKEN || !CC_TOKEN) {
    throw new Error('Paste API_KEY, GOVM_TOKEN and CC_TOKEN into the CONFIG block at the top of this file.');
  }

  group('1. Version', () => {
    const res = http.get(`${PAY_API}/meta/info`, { headers: headers(GOVM_TOKEN) });
    const api = (parse(res) || {}).API || '';
    const version = api.split('/')[1] || '0.0.0';
    record(`pay-api version ${version} >= ${MIN_VERSION}`, res.status === 200 && compareVersions(version, MIN_VERSION) >= 0, api || `HTTP ${res.status}`);
  });

  let ccFee = null;
  group(`2. Guard + 5. Non-GOVM fee preview (${CORP}/${FILING}, acct ${CC_ACCOUNT})`, () => {
    const { res, body } = getFee(CORP, FILING, CC_TOKEN, CC_ACCOUNT, false);
    ccFee = body;
    const ok = res.status === 200 && body;
    const gst = ok ? Number(body.tax?.gst || 0) : 0;
    record('Guard: GST flags ON (non-GOVM preview has GST > 0)', ok && gst > 0,
      ok ? `gst=${gst}` : `HTTP ${res.status} ${res.body}`);
    if (ok) {
      const exp = expectedGst(body);
      record(`Non-GOVM preview gst = ${exp}`, near(gst, exp), `gst=${gst}`);
      record(`Non-GOVM preview total = ${r2(netTotal(body) + exp)}`, near(body.total, netTotal(body) + exp), `total=${body.total}`);
    }
  });

  group(`3. GOVM fee preview WITH Account-Id (${GOVM_ACCOUNT})`, () => {
    const { res, body } = getFee(CORP, FILING, GOVM_TOKEN, GOVM_ACCOUNT, false);
    const ok = res.status === 200 && body;
    record('GOVM preview HTTP 200', !!ok, `HTTP ${res.status}`);
    if (ok) {
      // Staff tokens get no service fee and invoices become INTERNAL - wrong user for this test.
      record('Guard: GOVM_TOKEN is not a staff user (serviceFees > 0)', Number(body.serviceFees || 0) > 0,
        `serviceFees=${body.serviceFees} - use a regular (non-staff) member of the GOVM account`);
      const t = body.tax || {};
      record('GOVM preview gst = 0', Number(t.gst || 0) === 0, `gst=${t.gst}`);
      record('GOVM preview filingFeeGst = 0', Number(t.filingFeeGst || 0) === 0, `filingFeeGst=${t.filingFeeGst}`);
      record('GOVM preview serviceFeeGst = 0', Number(t.serviceFeeGst || 0) === 0, `serviceFeeGst=${t.serviceFeeGst}`);
      record(`GOVM preview total = ${netTotal(body)} (no GST)`, near(body.total, netTotal(body)), `total=${body.total}`);
    }
  });

  group('4. GOVM fee preview WITHOUT Account-Id (by design: GST shown)', () => {
    const { res, body } = getFee(CORP, FILING, GOVM_TOKEN, null, false);
    const ok = res.status === 200 && body;
    const gst = ok ? Number(body.tax?.gst || 0) : 0;
    record('GOVM preview without Account-Id shows GST', ok && gst > 0, ok ? `gst=${gst}, total=${body.total}` : `HTTP ${res.status}`);
  });

  group(`6. Name Request priority preview (${NR_CORP}/${NR_FILING})`, () => {
    const govm = getFee(NR_CORP, NR_FILING, GOVM_TOKEN, GOVM_ACCOUNT, true);
    const cc = getFee(NR_CORP, NR_FILING, CC_TOKEN, CC_ACCOUNT, true);
    if (govm.res.status === 200 && govm.body) {
      record(`NR GOVM gst = 0, total = ${netTotal(govm.body)}`,
        Number(govm.body.tax?.gst || 0) === 0 && near(govm.body.total, netTotal(govm.body)),
        `gst=${govm.body.tax?.gst}, total=${govm.body.total}`);
    } else {
      record('NR GOVM preview HTTP 200', false, `HTTP ${govm.res.status}`);
    }
    if (cc.res.status === 200 && cc.body) {
      const exp = expectedGst(cc.body);
      record(`NR non-GOVM gst = ${exp} (flags ON on ${NR_FILING}?)`,
        near(cc.body.tax?.gst || 0, exp) && exp > 0,
        `gst=${cc.body.tax?.gst}, total=${cc.body.total}`);
    } else {
      record('NR non-GOVM preview HTTP 200', false, `HTTP ${cc.res.status}`);
    }
  });

  if (!CREATE_INVOICES) {
    console.log('CREATE_INVOICES=false - skipping invoice checks (7, 8).');
    return;
  }

  group(`7. GOVM invoice (acct ${GOVM_ACCOUNT})`, () => {
    const res = http.post(`${PAY_API}/payment-requests`, paymentRequestBody('QA GST GOVM k6'),
      { headers: headers(GOVM_TOKEN, GOVM_ACCOUNT) });
    const body = parse(res);
    const ok = res.status === 201 && body;
    record('GOVM invoice created (201)', !!ok, ok ? `invoice id=${body.id} (APPROVED, cannot delete)` : `HTTP ${res.status} ${res.body}`);
    if (ok) {
      const expTotal = r2(Number(body.lineItems?.[0]?.filingFees || 0) + Number(body.serviceFees || 0) +
        Number(body.lineItems?.[0]?.priorityFees || 0) + Number(body.lineItems?.[0]?.futureEffectiveFees || 0));
      record('GOVM invoice paymentMethod = EJV', body.paymentMethod === 'EJV', `paymentMethod=${body.paymentMethod}`);
      record('GOVM invoice has no top-level gst', !('gst' in body) || Number(body.gst) === 0, `gst=${body.gst}`);
      const lineGst = (body.lineItems || []).some((li) => Number(li.statutoryFeesGst || 0) > 0 || Number(li.serviceFeesGst || 0) > 0);
      record('GOVM invoice line items have no GST', !lineGst, JSON.stringify((body.lineItems || []).map((li) => ({ s: li.statutoryFeesGst, sv: li.serviceFeesGst }))));
      record(`GOVM invoice total = ${expTotal}`, near(body.total, expTotal), `total=${body.total}`);
    }
  });

  group(`8. Non-GOVM invoice (acct ${CC_ACCOUNT}) + cleanup`, () => {
    const res = http.post(`${PAY_API}/payment-requests`, paymentRequestBody('QA GST CC k6'),
      { headers: headers(CC_TOKEN, CC_ACCOUNT) });
    const body = parse(res);
    const ok = res.status === 201 && body;
    record('Non-GOVM invoice created (201)', !!ok, ok ? `invoice id=${body.id}` : `HTTP ${res.status} ${res.body}`);
    if (ok) {
      const exp = ccFee ? expectedGst(ccFee) : null;
      record('Non-GOVM invoice paymentMethod != EJV', body.paymentMethod !== 'EJV', `paymentMethod=${body.paymentMethod}`);
      record(`Non-GOVM invoice gst = ${exp}`, exp !== null && near(body.gst || 0, exp), `gst=${body.gst}`);
      if (ccFee) record(`Non-GOVM invoice total = ${ccFee.total}`, near(body.total, ccFee.total), `total=${body.total}`);

      const del = http.del(`${PAY_API}/payment-requests/${body.id}`, null, { headers: headers(CC_TOKEN, CC_ACCOUNT) });
      console.log(`Cleanup: DELETE invoice ${body.id} -> HTTP ${del.status}`);
    }
  });
}

// handleSummary runs in a separate context and cannot see `results`, so print from the VU.
function printResults() {
  // One log line per check (k6 escapes newlines inside a single log line).
  results.forEach((r) => console.log(`${r.passed ? 'PASS' : 'FAIL'} | ${r.name} | ${r.detail || ''}`));
  const pass = results.filter((r) => r.passed).length;
  console.log(`RESULT: ${pass}/${results.length} passed -> ${pass === results.length ? 'TICKET PASS' : 'TICKET FAIL'}`);
  console.log('Reminder: turn GST flags OFF in Fee Admin (BC/BCADD, NRO/NM620).');
}