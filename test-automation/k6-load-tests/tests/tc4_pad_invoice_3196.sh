#!/bin/sh
# #35594 TC4 - create a PAD transaction on account 3196 (Test)
# ---------------- CONFIG ----------------
TOKEN="<REDACTED_JWT>"     # Session Storage KEYCLOAK_TOKEN of the 3196 admin (BCSC user); expires ~5 min
APIKEY=""
ACCOUNT_ID="3196"
# ----------------------------------------

curl -sS -X POST "https://test.api.connect.gov.bc.ca/pay/api/v1/payment-requests" \
  -H "Authorization: Bearer $TOKEN" \
  -H "x-apikey: $APIKEY" \
  -H "Account-Id: $ACCOUNT_ID" \
  -H "Content-Type: application/json" \
  -d '{
    "businessInfo": {
      "businessIdentifier": "CP0001234",
      "corpType": "CP",
      "businessName": "QA 35594 TC4",
      "contactInfo": {
        "city": "Victoria", "postalCode": "V8P2P2", "province": "BC",
        "addressLine1": "100 Douglas Street", "country": "CA"
      }
    },
    "filingInfo": { "filingTypes": [ { "filingTypeCode": "OTANN" } ] }
  }'
echo