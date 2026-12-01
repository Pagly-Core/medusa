---
"@medusajs/core-flows": patch
"@medusajs/medusa": patch
---

fix(core-flows): a cart's shipping prices match `item_total` rules and carriers' free-over thresholds against the total of the lines that ship, so gift cards and other lines that don't ship no longer count toward free shipping; and a cart's shipping methods are repriced after its discounts change, on the cart refresh and the store promotions routes
