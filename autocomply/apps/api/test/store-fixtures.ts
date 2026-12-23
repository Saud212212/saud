/** Salla / Zid webhook fixtures. / نماذج إشعارات سلة وزد. */
/** A Salla order shaped like the docs' example, with 15% VAT. */
export const sallaOrder = (over: Record<string, unknown> = {}) => ({
  event: "order.created", merchant: 1305146709,
  data: {
    id: 2116149737, reference_id: 41027662, draft: false, is_pending_payment: false, currency: "SAR",
    status: { slug: "in_progress" },
    customer: { first_name: "Mohammed", last_name: "Ali" },
    amounts: { sub_total: { amount: 186 }, shipping_cost: { amount: 15 }, cash_on_delivery: { amount: 0 }, tax: { percent: "15.00", amount: { amount: 29.4 } }, total: { amount: 225.4 } },
    items: [
      { name: "بيتزا", quantity: 2, amounts: { price_without_tax: { amount: 93 }, total_discount: { amount: 5 }, tax: { percent: "15.00", amount: { amount: 27.15 } } } },
    ],
    ...over,
  },
});

export const zidOrder = (over: Record<string, unknown> = {}) => ({
  id: 25304285, code: "8OVNEhyqcf", store_id: 251073, currency_code: "SAR", payment_status: "paid", order_status: { code: "new" },
  order_total: "135.00", customer: { name: "Osama" },
  products: [{ name: "سماعات", quantity: 2, net_price_with_additions: "50", tax_percentage: 0.15, discounted_total: "115.00" }],
  ...over,
});

