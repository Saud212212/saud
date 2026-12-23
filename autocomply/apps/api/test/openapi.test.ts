import SwaggerParser from "@apidevtools/swagger-parser";
import { describe, expect, it } from "vitest";
import { buildOpenApi } from "../src/openapi.js";

describe("OpenAPI document", () => {
  it("is a valid OpenAPI 3.1 document covering the integration routes", async () => {
    const doc = buildOpenApi("https://api.autocomply.sa");
    // Throws on any schema or reference error. / يرمي خطأً عند أي مخالفة.
    await expect(SwaggerParser.validate(structuredClone(doc) as never)).resolves.toBeTruthy();
    expect(Object.keys(doc.paths)).toEqual(["/v1/invoices", "/v1/invoices/{id}", "/v1/invoices/{id}/xml", "/v1/invoices/{id}/payment-link"]);
  });

  it("describes the same request body the route validates", () => {
    const body = buildOpenApi("x").paths["/v1/invoices"].post.requestBody.content["application/json"].schema as { required: string[]; properties: Record<string, unknown> };
    expect(body.required).toEqual(["profile", "lines"]);
    expect(Object.keys(body.properties)).toContain("billingReferenceId");
  });
});
