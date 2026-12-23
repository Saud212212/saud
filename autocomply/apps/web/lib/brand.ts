/**
 * White-label branding for a deployment (a partner's own name, colour and logo), read from the
 * server environment at request time. Values are validated: the colour must be a hex code and is
 * darkened until white text on it meets WCAG AA (4.5:1); the logo must be https or a local path.
 * هوية العلامة البيضاء لكل نشر (الاسم واللون والشعار) من متغيرات البيئة، مع التحقق منها.
 */
export interface Brand {
  name: string;
  /** Small suffix after the name in the sidebar (".sa"); empty for partners. */
  suffix: string;
  tagline: string;
  logoUrl: string | null;
  supportEmail: string | null;
  /** True when the deployment is not AutoComply's own (hides "AutoComply" mentions). */
  whiteLabel: boolean;
  colors: Record<"50" | "100" | "600" | "700" | "900", string>;
}

const DEFAULT_COLORS: Brand["colors"] = { "50": "#ecfdf5", "100": "#d1fae5", "600": "#047857", "700": "#065f46", "900": "#022c22" };

type Rgb = [number, number, number];
const parseHex = (hex: string): Rgb | null => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** WCAG relative luminance. / الإضاءة النسبية. */
export function luminance([r, g, b]: Rgb): number {
  const ch = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
export const contrastWithWhite = (c: Rgb) => 1.05 / (luminance(c) + 0.05);

/**
 * Five shades from one colour. The 700 shade (buttons, links) is darkened until white text on it
 * reaches 4.5:1. / خمس درجات من لون واحد، مع ضمان تباين النص الأبيض.
 */
export function shadesFrom(hex: string): Brand["colors"] | null {
  const base = parseHex(hex);
  if (!base) return null;
  let primary = base;
  for (let i = 0; i < 20 && contrastWithWhite(primary) < 4.5; i++) primary = mix(primary, [0, 0, 0], 0.1);
  const white: Rgb = [255, 255, 255];
  return {
    "50": toHex(mix(base, white, 0.92)),
    "100": toHex(mix(base, white, 0.82)),
    "600": toHex(mix(primary, white, 0.12)),
    "700": toHex(primary),
    "900": toHex(mix(primary, [0, 0, 0], 0.55)),
  };
}

const safeLogo = (v: string | undefined) => (v && (/^https:\/\/[^\s"'()<>]+$/.test(v) || /^\/[\w./-]+$/.test(v)) ? v : null);
const clean = (v: string | undefined, max: number) => (v ?? "").replace(/[<>]/g, "").trim().slice(0, max);

export function readBrand(env: Record<string, string | undefined> = process.env): Brand {
  const name = clean(env.BRAND_NAME, 60);
  const whiteLabel = name !== "" && name !== "AutoComply";
  const email = clean(env.BRAND_SUPPORT_EMAIL, 120);
  return {
    name: name || "AutoComply",
    suffix: whiteLabel ? "" : ".sa",
    tagline: clean(env.BRAND_TAGLINE, 120) || "لا غرامات. لا تأخير. امتثال تلقائي.",
    logoUrl: safeLogo(env.BRAND_LOGO_URL),
    supportEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    whiteLabel,
    colors: (env.BRAND_COLOR && shadesFrom(env.BRAND_COLOR)) || DEFAULT_COLORS,
  };
}

/** CSS that overrides the Tailwind brand variables. Values are generated hex only. / متغيرات الألوان. */
export const brandCss = (b: Brand) => `:root{${Object.entries(b.colors).map(([k, v]) => `--color-brand-${k}:${v};`).join("")}}`;
