---
"@medusajs/core-flows": patch
---

fix(core-flows): the setMissingPrices hook gets each line with what it is priced by, so a price for several units, a customer group or a region also holds in the store's other currency

fix(core-flows): a cart priced again works out each line's compare-at price again, instead of keeping one in the currency it was in before
