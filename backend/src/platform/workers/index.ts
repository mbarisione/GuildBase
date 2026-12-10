import { coreFromBindings, createWorkerHandlers } from "./handlers.ts";

export default createWorkerHandlers(coreFromBindings);
