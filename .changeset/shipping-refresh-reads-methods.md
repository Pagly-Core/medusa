---
"@medusajs/core-flows": patch
---

feat(core-flows): refreshCartShippingMethodsWorkflow takes `refetch_shipping_methods` and exports `refreshCartShippingMethodsCartFields`

refreshCartItemsWorkflow hands the shipping refresh the cart it read after the items changed. When tax lines or promotions were written since (or on a forced refresh), it sets `refetch_shipping_methods`, and the refresh reads only the cart's shipping methods again, under its lock, judging their amounts as stored. A caller that passes only `cart_id` gets the refresh's own read, `refreshCartShippingMethodsCartFields`: what it judges the methods by and what its validate hook is given, without totals relations. upsertTaxLinesWorkflow's return is unchanged.
