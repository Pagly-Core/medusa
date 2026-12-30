---
"@medusajs/inventory": patch
"@medusajs/core-flows": patch
---

fix(inventory,core-flows): lines that share stock are added up before they are compared with it, so a cart, draft order, exchange or claim can't sell more than there is
