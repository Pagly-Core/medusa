---
"@medusajs/workflows-sdk": patch
"@medusajs/core-flows": patch
---

fix(workflows-sdk,core-flows): a step or nested workflow renamed inside a `when` is undone when a later step fails; a payment the provider confirmed is never undone, and undoing a cart's taxes no longer leaves them twice
