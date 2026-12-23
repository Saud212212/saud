import { describe, expect, it } from "vitest";
import { zatcaHint } from "../lib/zatca-hints";

describe("ZATCA rejection hints", () => {
  it("maps common validation messages to a fix", () => {
    expect(zatcaHint("Seller building number must contain 4 digits")).toContain("4 أرقام");
    expect(zatcaHint("Invalid previous invoice hash (PIH)")).toContain("تسلسل");
    expect(zatcaHint("something unexpected")).toBeNull();
  });
});
