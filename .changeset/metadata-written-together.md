---
"@medusajs/utils": patch
"@medusajs/types": patch
"@medusajs/core-flows": patch
---

fix(utils, core-flows): writers of one record's metadata at the same time keep each other's keys, and undoing an order's or a cart's update puts back only the keys it wrote
