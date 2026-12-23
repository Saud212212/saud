import { describe, expect, it } from "vitest";
import { MemoryStore } from "../src/store/memory.js";
import { MemoryModulesStore } from "../src/store/modules-memory.js";
import { apiSuite } from "./suite.js";
import { modulesSuite } from "./modules-suite.js";

const make = () => {
  const store = new MemoryStore();
  return { store, modules: new MemoryModulesStore(store) };
};
apiSuite("in-memory", make);
modulesSuite("in-memory", make);

describe("config", () => {
  it("treats empty values from a .env file as unset", async () => {
    const { loadConfig } = await import("../src/config.js");
    const base = {
      NODE_ENV: "test", JWT_SECRET: "j".repeat(48), SECRETS_KEY: Buffer.alloc(32, 7).toString("base64"),
      DATABASE_URL_SYSTEM: "postgresql://o@localhost/db", DATABASE_URL_APP: "postgresql://a@localhost/db",
      MOYASAR_SECRET_KEY: "k", MOYASAR_WEBHOOK_SECRET: "w".repeat(20), ZATCA_OFFLINE: "true",
    };
    expect(() => loadConfig({ ...base, OPS_API_TOKEN: "" } as NodeJS.ProcessEnv)).not.toThrow();
    expect(() => loadConfig({ ...base, OPS_API_TOKEN: "short" } as NodeJS.ProcessEnv)).toThrow(/OPS_API_TOKEN/);
  });
});
