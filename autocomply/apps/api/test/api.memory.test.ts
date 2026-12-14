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
