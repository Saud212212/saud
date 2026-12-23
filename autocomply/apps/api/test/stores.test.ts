import { describe, expect, it } from "vitest";
import { linesTotalInclVat, mapSallaOrder, mapZidOrder } from "../src/services/stores.js";
import { sallaOrder, zidOrder } from "./store-fixtures.js";

describe("Salla mapping", () => {
  it("maps items, discounts and shipping and matches the store total", () => {
    const m = mapSallaOrder(sallaOrder());
    expect(m.action).toBe("issue");
    if (m.action !== "issue") return;
    expect(m.lines).toEqual([
      { name: "بيتزا", quantity: 2, unitPrice: 9300, discount: 500, category: "S" },
      { name: "الشحن والدفع عند الاستلام", quantity: 1, unitPrice: 1500, category: "S" },
    ]);
    // (186 - 5 + 15) × 1.15 = 225.40
    expect(linesTotalInclVat(m.lines)).toBe(22540);
    expect(m.expectedTotalInclVat).toBe(22540);
    expect(m.orderNumber).toBe("41027662");
  });

  it("waits for payment, sends refunds and unusual tax to review, ignores other events", () => {
    expect(mapSallaOrder(sallaOrder({ is_pending_payment: true })).action).toBe("wait");
    expect(mapSallaOrder(sallaOrder({ status: { slug: "under_review" } })).action).toBe("wait");
    expect(mapSallaOrder({ ...sallaOrder(), event: "order.refunded" })).toMatchObject({ action: "review", refund: true });
    expect(mapSallaOrder(sallaOrder({ currency: "KWD" }))).toMatchObject({ action: "review", reason: "currency KWD" });
    const zeroRated = sallaOrder();
    (zeroRated.data.items[0]!.amounts.tax as { percent: string }).percent = "0.00";
    expect(mapSallaOrder(zeroRated)).toMatchObject({ action: "review", reason: "item tax 0%" });
    expect(mapSallaOrder({ event: "product.created", data: { id: 1 } }).action).toBe("ignore");
  });
});

describe("Zid mapping", () => {
  it("issues paid orders with discounts and a shipping remainder", () => {
    const m = mapZidOrder(zidOrder());
    expect(m.action).toBe("issue");
    if (m.action !== "issue") return;
    // 2 × 50 net = 115 gross, no discount; 20 SAR remainder → 17.39 net shipping
    expect(m.lines[0]).toEqual({ name: "سماعات", quantity: 2, unitPrice: 5000, category: "S" });
    expect(m.lines[1]).toMatchObject({ name: "الشحن ورسوم الطلب", unitPrice: 1739 });
    expect(Math.abs(linesTotalInclVat(m.lines) - 13500)).toBeLessThanOrEqual(2);
  });

  it("waits for payment and flags refunds", () => {
    expect(mapZidOrder(zidOrder({ payment_status: "pending" })).action).toBe("wait");
    expect(mapZidOrder(zidOrder({ order_status: { code: "refunded" } }))).toMatchObject({ action: "review", refund: true });
    expect(mapZidOrder(zidOrder({ products: [{ name: "x", quantity: 1, net_price: "10", tax_percentage: 0 }] }))).toMatchObject({ action: "review" });
  });
});
