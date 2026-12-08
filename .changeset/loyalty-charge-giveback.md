---
"@medusajs/loyalty-plugin": patch
---

fix(loyalty-plugin): a failed charge gives the gift card and store credit parts back (the cart's own debits are released, never hard-deleted, and a retry releases any debit an earlier attempt left); the payment collection refresh and order linking undos put things back as they were; a charge with no final answer keeps the parts held (holdCartDebits), a late success or retry reuses them, and releaseHeldCartDebitsWorkflow gives them back on the final failure
