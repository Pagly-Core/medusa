---
"@medusajs/locking-redis": patch
---

fix(locking-redis): take several keys one after the other, in the same order in every call, and keep the ones it has while it waits for the next
