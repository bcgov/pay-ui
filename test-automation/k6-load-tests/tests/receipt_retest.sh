#!/bin/sh
# Receipt "None" fix retest (bcros-common #336) - download receipt PDFs from pay-api (Test)
# Usage:  sh receipt_retest.sh <INVOICE_ID> <OUTPUT_NAME>
#   R3 (old guest invoice):   sh receipt_retest.sh 774104 R3_receipt_774104   (use your IDIR staff token)
#   R4 (account invoice 3196): sh receipt_retest.sh 774162 R4_receipt_774162  (use the 3196 BCSC admin token)
# ---------------- CONFIG ----------------
//TOKEN="<REDACTED_JWT>"     # Session Storage KEYCLOAK_TOKEN; expires ~5 min
APIKEY=""
TOKEN=""
# ----------------------------------------
INVOICE_ID="$1"
OUT="${2:-receipt_$1}"

if [ -z "$INVOICE_ID" ]; then echo "Usage: sh receipt_retest.sh <INVOICE_ID> <OUTPUT_NAME>"; exit 1; fi

HTTP=$(curl -sS -o "$OUT.pdf" -w "%{http_code}" -X POST \
  "https://test.api.connect.gov.bc.ca/pay/api/v1/payment-requests/$INVOICE_ID/receipts" \
  -H "Authorization: Bearer $TOKEN" \
  -H "x-apikey: $APIKEY" \
  -H "Content-Type: application/json" \
  -H "Accept: application/pdf" \
  -d "{\"filingDateTime\": \"$(date +%Y-%m-%d)\", \"fileName\": \"$OUT\"}")

echo "HTTP $HTTP"
if [ "$HTTP" = "201" ]; then
  echo "Saved: $(pwd)/$OUT.pdf"
else
  echo "Response body:"; cat "$OUT.pdf"; echo; rm -f "$OUT.pdf"
fi