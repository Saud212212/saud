import { describe, expect, it } from "vitest";
import { brandCss, contrastWithWhite, readBrand, shadesFrom } from "../lib/brand";

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

describe("white-label brand", () => {
  it("defaults to AutoComply", () => {
    const b = readBrand({});
    expect(b).toMatchObject({ name: "AutoComply", suffix: ".sa", whiteLabel: false, logoUrl: null });
    expect(b.colors["700"]).toBe("#065f46");
  });

  it("darkens a light partner colour until white text passes AA", () => {
    const c = shadesFrom("#ffd400")!;
    expect(contrastWithWhite(rgb(c["700"]))).toBeGreaterThanOrEqual(4.5);
    expect(c["50"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(shadesFrom("#1d4ed8")!["700"]).toBe("#1d4ed8"); // already dark enough
  });

  it("rejects unsafe values", () => {
    const b = readBrand({
      BRAND_NAME: "<script>شريك</script>", BRAND_COLOR: "red;}body{display:none", BRAND_LOGO_URL: "javascript:alert(1)", BRAND_SUPPORT_EMAIL: "not an email",
    });
    expect(b.name).toBe("scriptشريك/script");
    expect(b.colors["700"]).toBe("#065f46");
    expect(b.logoUrl).toBeNull();
    expect(b.supportEmail).toBeNull();
    expect(readBrand({ BRAND_LOGO_URL: "https://cdn.partner.sa/logo.svg" }).logoUrl).toBe("https://cdn.partner.sa/logo.svg");
    expect(readBrand({ BRAND_LOGO_URL: "/brand/logo.png" }).logoUrl).toBe("/brand/logo.png");
    expect(brandCss(readBrand({ BRAND_COLOR: "#1d4ed8" }))).toMatch(/^:root\{(--color-brand-\d+:#[0-9a-f]{6};){5}\}$/);
  });

  it("marks a partner deployment as white-label", () => {
    expect(readBrand({ BRAND_NAME: "امتثال برو" })).toMatchObject({ name: "امتثال برو", suffix: "", whiteLabel: true });
  });
});
