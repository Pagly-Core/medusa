---
"@medusajs/loyalty-plugin": patch
---

fix(loyalty-plugin): a failed charge gives the gift card and store credit parts back (the cart's own debits are released, never hard-deleted, and a retry releases any debit an earlier attempt left); the payment collection refresh and order linking undos put things back as they were; a charge with no final answer keeps the parts held (holdCartDebits), a late success or retry reuses them, and releaseHeldCartDebitsWorkflow gives them back on the final failure; a retry that asks another amount never releases a held part. The caller is pagly-app's storefront plugin (pagly-app #962): holdOpenChargeParts (src/lib/pagly-payment/held-parts.ts) calls holdCartDebits from the completion's undo (src/workflows/hooks/complete-cart.ts), and releaseHeldParts runs releaseHeldCartDebitsWorkflow from the status poll (resolve-pagly-checkout-status-step.ts) and the settle-held-parts sweep (held-parts-sweep.ts, which reads listHeldCartDebits)
