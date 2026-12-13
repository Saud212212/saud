import { MemoryStore } from "../src/store/memory.js";
import { apiSuite } from "./suite.js";

apiSuite("memory store", () => new MemoryStore());
