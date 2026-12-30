---
"@medusajs/core-flows": patch
"@medusajs/order": patch
"@medusajs/draft-order": patch
---

fix(core-flows,order,draft-order): canceling a draft order's edit leaves its codes, shipping and taxes as they were, an edit works out the discounts of the shipping too, taxes it once, and changes it at its option's price when none is given, as its dialog does when another option is chosen
