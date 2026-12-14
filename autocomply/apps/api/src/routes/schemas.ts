import { z } from "zod";
import { fromSar } from "@autocomply/compliance-core";

/**
 * Shared request schemas. Amounts are sent as SAR strings/numbers and converted to halalas.
 * مخططات الطلبات المشتركة؛ المبالغ تُرسل بالريال وتُحوّل إلى هللات.
 */
export const sar = z.union([z.string(), z.number()]).transform((v, c) => {
  try {
    return fromSar(v);
  } catch {
    c.addIssue({ code: "custom", message: "Invalid SAR amount (max 2 decimals)" });
    return z.NEVER;
  }
});

export const nonNegSar = sar.refine((v) => v >= 0, "Amount must be >= 0");

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD").transform((s, c) => {
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    c.addIssue({ code: "custom", message: "Invalid date" });
    return z.NEVER;
  }
  return d;
});

export const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Expected YYYY-MM");

export const idParam = z.object({ id: z.uuid() });

/** [from, to) for a calendar month "YYYY-MM". / حدود الشهر. */
export function monthRange(period: string): { from: Date; to: Date } {
  const [y, m] = period.split("-").map(Number) as [number, number];
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
}

export const plainText = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>]/.test(v), "Angle brackets are not allowed");
