---
"@medusajs/loyalty-plugin": patch
"@medusajs/core-flows": patch
---

fix(loyalty-plugin,core-flows): issue an order's gift cards once money that stayed pays for the order

A gift card added to a draft order, an order edit or an exchange is now saved as a gift card on its line, as a cart does. It is no longer taxed there, so the total of those orders changes: with the tax added to the price it is lower by that tax, and with the tax in the price it stays, with no tax in it.
