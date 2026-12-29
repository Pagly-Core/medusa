---
"@medusajs/framework": patch
"@medusajs/medusa": patch
---

fix(framework, medusa): a duplicate whose details the database leaves out (row level security) answers 422 and not 500, and tracing never replaces a route's own error
