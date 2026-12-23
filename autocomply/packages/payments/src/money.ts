/**
 * Halalas ↔ decimal SAR strings used by gateways that take major units.
 * التحويل بين الهللات والريال بصيغة عشرية.
 */
export function halalasToSar(halalas: number): string {
  if (!Number.isSafeInteger(halalas) || halalas < 0) throw new RangeError("amount must be a non-negative integer of halalas");
  return `${Math.floor(halalas / 100)}.${String(halalas % 100).padStart(2, "0")}`;
}

/** Parse "115", "115.5", "115.50" or 115.5 into halalas; null when not a valid SAR amount. */
export function sarToHalalas(v: unknown): number | null {
  const s = typeof v === "number" ? (Number.isFinite(v) ? v.toFixed(2) : "") : typeof v === "string" ? v.trim() : "";
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}
