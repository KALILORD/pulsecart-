# Payment gateway decision log

## Constraint

Zero rands to set up. Transaction fees are acceptable; setup/signup fees are not.
Business is an unregistered sole trader doing AliExpress dropshipping, so we hold
no inventory and have no signed supplier agreements or supplier invoices.

## PayFast — do NOT use

PayFast onboarding compliance asked for alternative documentation because AliExpress
suppliers do not issue signed supplier agreements:

- copies of supplier invoices
- evidence of orders or test purchases placed with suppliers
- stock images and proof of inventory

An overseas dropshipping store cannot honestly provide these. Do not re-recommend
PayFast unless this changes. (Email from PayFast onboarding compliance, 25 Nov 2026.)

## Yoco — paid, not a free option

Online payments without buying a card machine require a once-off signup fee. We are
not paying a setup fee. The integration exists in code but is optional and last in
priority.

## Ozow — free, but onboarding closed

No setup or monthly fee and an informal merchant route that does not need CIPC
registration. Online onboarding was closed at the time of writing and was due to
reopen 5 Jan 2027. Code is ready; enable it when registration reopens.

## Paystack — pending

Account is in review. If the dashboard asks for 2FA, enable it. Code is ready.

## iKhokha iK Pay Gateway — current best option

Free to install, no monthly fee, accepts sole proprietors without CIPC. Fees are
2.85% excl VAT on local cards, 2.00% on Instant EFT, plus R2.50 per payout day.
FICA verification needs ID, proof of address and bank confirmation/recent statements;
it does not require supplier invoices or proof of inventory.

Server-side setup: generate an API key and API secret in the iKhokha dashboard, then
set `IK_APP_ID` and `IK_APP_KEY` as Cloudflare Pages environment variables.
