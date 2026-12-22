---
"@medusajs/core-flows": patch
"@medusajs/dashboard": patch
"@medusajs/draft-order": patch
---

fix(core-flows,dashboard,draft-order): an order made from a draft that was never edited gets a payment collection, and an order without one can be marked as paid; a draft's edit no longer leaves an empty one open when it is saved or closed, and one left open doesn't hide the payment
