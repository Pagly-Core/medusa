---
"@medusajs/pricing": patch
"@medusajs/core-flows": patch
---

fix(pricing, core-flows): prices saved by their ids are never taken for one another, a shipping price keeps the conditions that aren't sent, and undoing a shipping option's save puts them back
