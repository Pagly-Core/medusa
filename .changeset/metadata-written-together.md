---
"@medusajs/utils": patch
"@medusajs/types": patch
"@medusajs/core-flows": patch
---

fix(utils, core-flows): writers of one record's metadata at the same time keep each other's keys, and undoing the update of an order, a draft or a cart puts back only the keys it wrote
