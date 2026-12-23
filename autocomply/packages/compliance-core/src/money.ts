/**
 * Money helpers. All amounts are integer halalas (1 SAR = 100 halalas) to avoid
 * floating-point drift in tax arithmetic.
 * أدوات المبالغ: جميع المبالغ أعداد صحيحة بالهللة لتجنّب أخطاء الفاصلة العائمة.
 */

/** Branded integer amount in halalas. / مبلغ بالهللة (عدد صحيح). */
export type Halalas = number & { readonly __brand: "Halalas" };

/**
 * Validate and brand an integer halala amount.
 * يتحقق من أن القيمة عدد صحيح آمن ويعيدها كمبلغ بالهللة.
 */
export function halalas(value: number): Halalas {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Amount must be a safe integer number of halalas, got ${value}`);
  }
  return value as Halalas;
}

/**
 * Convert a decimal SAR string/number (e.g. "1250.75") to halalas, rejecting > 2 decimals.
 * يحوّل مبلغاً بالريال إلى هللات ويرفض أكثر من منزلتين عشريتين.
 */
export function fromSar(value: string | number): Halalas {
  const str = typeof value === "number" ? value.toFixed(2) : value.trim();
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(str);
  if (!match) throw new RangeError(`Invalid SAR amount: ${String(value)}`);
  const [, sign, whole, frac = ""] = match;
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return halalas(sign ? -cents : cents);
}

/** Format halalas as a fixed 2-decimal SAR string ("1250.75"). / تنسيق المبلغ بمنزلتين. */
export function toSarString(amount: Halalas | number): string {
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Multiply an amount by a rate expressed in basis points (1% = 100 bp), rounding half away from zero.
 * ضرب مبلغ في نسبة بنقاط الأساس مع تقريب نصف القيمة بعيداً عن الصفر.
 */
export function applyRateBp(amount: Halalas | number, rateBp: number): Halalas {
  if (!Number.isInteger(rateBp)) throw new RangeError("rateBp must be an integer");
  const raw = (amount * rateBp) / 10_000;
  const rounded = Math.sign(raw) * Math.round(Math.abs(raw) + Number.EPSILON * Math.abs(raw));
  return halalas(rounded === 0 ? 0 : rounded);
}

/** Sum amounts. / جمع المبالغ. */
export function sum(amounts: readonly (Halalas | number)[]): Halalas {
  return halalas(amounts.reduce<number>((acc, a) => acc + a, 0));
}
