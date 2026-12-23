import { z } from "zod";
import { createInvoiceSchema } from "./routes/invoices.js";

/**
 * OpenAPI 3.1 description of the public integration API: what a POS, online store or ERP can call
 * with an integration key (`Authorization: Bearer ak_live_…`, Enterprise plan). The request schema
 * is generated from the same zod schema the route validates with, so the two cannot drift.
 * وصف OpenAPI لواجهة الربط العامة (نقاط البيع والمتاجر وأنظمة ERP)، مولّد من مخطط التحقق نفسه.
 */
const json = (schema: object) => ({ "application/json": { schema } });
const err = (description: string) => ({ description, content: json({ $ref: "#/components/schemas/Error" }) });
const idParam = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };

export function buildOpenApi(serverUrl: string, brandName = "AutoComply.sa") {
  const request = z.toJSONSchema(createInvoiceSchema, { io: "input", unrepresentable: "any", target: "draft-2020-12" }) as Record<string, unknown>;
  delete request.$schema;
  return {
    openapi: "3.1.0",
    info: {
      title: `${brandName} Integration API`,
      version: "1.0.0",
      description:
        "Issue ZATCA Phase 2 e-invoices from a POS, online store or ERP. Every invoice is signed, stamped with a QR code and "
        + "cleared (standard) or reported (simplified) with ZATCA. Amounts in requests are SAR (\"115.00\" or 115); amounts in "
        + "responses are integer halalas (11500 = 115.00 SAR).\n\n"
        + "إصدار فواتير إلكترونية متوافقة مع المرحلة الثانية من فاتورة من نقاط البيع والمتاجر وأنظمة ERP. المبالغ في الطلب بالريال، وفي الرد بالهللات.",
    },
    servers: [{ url: serverUrl }],
    security: [{ integrationKey: [] }],
    paths: {
      "/v1/invoices": {
        post: {
          operationId: "issueInvoice",
          summary: "Issue an invoice, credit note or debit note / إصدار فاتورة أو إشعار",
          description: "Credit and debit notes need `billingReferenceId` (the original invoice number) and `noteReason`. "
            + "A `standard` (B2B) invoice needs a buyer with a VAT number and address.",
          requestBody: { required: true, content: json(request) },
          responses: {
            201: { description: "Issued. `status` says whether ZATCA cleared, reported or rejected it, or it is queued for retry.", content: json({ $ref: "#/components/schemas/Invoice" }) },
            400: err("Validation failed / بيانات غير صحيحة"),
            401: err("Missing, invalid or revoked key / مفتاح غير صالح"),
            402: err("Plan does not include API access, subscription inactive, or monthly invoice quota reached / الخطة لا تسمح"),
            422: err("Invoice fails a ZATCA business rule (INVOICE_INVALID, with issues) / مخالفة لقواعد الفوترة"),
            409: err("No active ZATCA device (EGS) / لا توجد وحدة فوترة مفعّلة"),
            502: err("ZATCA platform error / خطأ من منصة فاتورة"),
          },
        },
        get: {
          operationId: "listInvoices",
          summary: "List invoices, newest first / قائمة الفواتير",
          parameters: [
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 25 } },
            { name: "offset", in: "query", schema: { type: "integer", minimum: 0, default: 0 } },
          ],
          responses: {
            200: { description: "A page of invoices", content: json({ type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/Invoice" } } }, required: ["items"] }) },
            401: err("Invalid key"),
          },
        },
      },
      "/v1/invoices/{id}": {
        get: {
          operationId: "getInvoice",
          summary: "Get one invoice / فاتورة واحدة",
          parameters: [idParam],
          responses: { 200: { description: "The invoice", content: json({ $ref: "#/components/schemas/Invoice" }) }, 404: err("Not found") },
        },
      },
      "/v1/invoices/{id}/xml": {
        get: {
          operationId: "getInvoiceXml",
          summary: "Download the signed UBL 2.1 XML / تنزيل ملف XML الموقّع",
          parameters: [idParam],
          responses: { 200: { description: "Signed XML", content: { "application/xml": { schema: { type: "string" } } } }, 404: err("Not found") },
        },
      },
      "/v1/invoices/{id}/payment-link": {
        post: {
          operationId: "createPaymentLink",
          summary: "Create a payment link for the outstanding amount / رابط دفع للمبلغ المتبقي",
          parameters: [idParam],
          responses: {
            200: { description: "Hosted checkout URL", content: json({ type: "object", properties: { url: { type: "string", format: "uri" }, amount: { type: "integer", description: "Halalas" } }, required: ["url", "amount"] }) },
            404: err("Not found"),
            409: err("Nothing to pay, a note, or rejected / لا يوجد مبلغ مستحق"),
          },
        },
      },
    },
    components: {
      securitySchemes: {
        integrationKey: { type: "http", scheme: "bearer", description: "Integration key from Settings → API keys (shown once, `ak_live_…`). / مفتاح الربط من الإعدادات." },
      },
      schemas: {
        Error: { type: "object", properties: { error: { type: "string", description: "Machine-readable code, e.g. VALIDATION, INVALID_API_KEY, EGS_NOT_ACTIVE" }, message: { type: "string" }, issues: { type: "array", items: {} } }, required: ["error"] },
        Invoice: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            number: { type: "string", description: "Sequential invoice number" },
            uuid: { type: "string", format: "uuid", description: "ZATCA invoice UUID" },
            profile: { type: "string", enum: ["standard", "simplified"] },
            kind: { type: "string", enum: ["invoice", "credit_note", "debit_note"] },
            status: { type: "string", enum: ["SIGNED", "REPORTED", "CLEARED", "REJECTED", "PENDING_RETRY"], description: "PENDING_RETRY: ZATCA was unreachable; resent automatically" },
            icv: { type: "integer", description: "Invoice counter value" },
            invoiceHash: { type: "string", description: "Base64 SHA-256 of the signed invoice (the next invoice's PIH)" },
            totalExclVat: { type: "integer", description: "Halalas" },
            totalVat: { type: "integer", description: "Halalas" },
            totalInclVat: { type: "integer", description: "Halalas" },
            amountPaid: { type: "integer", description: "Halalas" },
            issuedAt: { type: "string", format: "date-time" },
            customerName: { type: ["string", "null"] },
            qr: { type: "string", description: "Base64 TLV for the QR code / رمز الاستجابة السريعة" },
            zatcaResponse: { description: "ZATCA's validation result (warnings and errors)" },
          },
          required: ["id", "number", "uuid", "profile", "kind", "status", "totalExclVat", "totalVat", "totalInclVat", "issuedAt", "qr"],
        },
      },
    },
  };
}
