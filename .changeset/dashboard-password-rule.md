---
"@medusajs/js-sdk": patch
"@medusajs/dashboard": patch
---

feat(dashboard,js-sdk): accepting an invite and choosing a new password show Pagly's password rule, and a password the backend rejects (`password_too_weak`) shows its words under the field instead of "invalid invite" or a toast; `FetchError` keeps the error body's `code`
