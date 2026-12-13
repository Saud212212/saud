/**
 * Minimal XML writer that emits output already in Canonical XML 1.1 form for the documents we
 * produce: no XML declaration, explicit end tags, no insignificant whitespace, sorted attributes
 * (namespace declarations first). Because the hashed form equals the serialized form, the
 * invoice hash is reproducible without a full C14N implementation.
 * كاتب XML يُخرج المستند بالصيغة القانونية (C14N 1.1) مباشرةً لضمان ثبات قيمة التجزئة.
 */
export type XmlNode = XmlElement | string;

export interface XmlElement {
  readonly name: string;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly children?: readonly (XmlNode | null | undefined | false)[];
}

/** Create an element. / إنشاء عنصر. */
export function el(
  name: string,
  attrsOrChildren?: Readonly<Record<string, string>> | readonly (XmlNode | null | undefined | false)[] | string,
  children?: readonly (XmlNode | null | undefined | false)[] | string,
): XmlElement {
  if (typeof attrsOrChildren === "string") return { name, children: [attrsOrChildren] };
  if (Array.isArray(attrsOrChildren)) return { name, children: attrsOrChildren };
  const kids = typeof children === "string" ? [children] : children;
  return { name, ...(attrsOrChildren ? { attrs: attrsOrChildren as Record<string, string> } : {}), ...(kids ? { children: kids } : {}) };
}

export function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#xD;");
}

export function escapeAttr(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;")
    .replace(/\r/g, "&#xD;");
}

function sortAttrs(attrs: Readonly<Record<string, string>>): [string, string][] {
  const entries = Object.entries(attrs);
  const ns = entries.filter(([k]) => k === "xmlns" || k.startsWith("xmlns:")).sort(([a], [b]) => (a === "xmlns" ? -1 : b === "xmlns" ? 1 : a < b ? -1 : 1));
  const plain = entries.filter(([k]) => !(k === "xmlns" || k.startsWith("xmlns:"))).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return [...ns, ...plain];
}

/** Serialize a node tree. / تحويل الشجرة إلى نص. */
export function serialize(node: XmlNode): string {
  if (typeof node === "string") return escapeText(node);
  const attrs = node.attrs ? sortAttrs(node.attrs).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join("") : "";
  const inner = (node.children ?? []).filter((c): c is XmlNode => c !== null && c !== undefined && c !== false).map(serialize).join("");
  return `<${node.name}${attrs}>${inner}</${node.name}>`;
}
