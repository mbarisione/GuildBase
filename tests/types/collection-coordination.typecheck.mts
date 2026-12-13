import { coordinateCollection } from "../../backend/collection-coordination.mts";
import type {
  CollectionCoordinationPorts,
  ManualCollectionResult,
  WorkflowCollectionResult,
} from "../../backend/collection-coordination.mts";
declare const ports: CollectionCoordinationPorts;
const manual: Promise<ManualCollectionResult> = coordinateCollection({ kind: "manual" }, ports);
const workflow: Promise<WorkflowCollectionResult> = coordinateCollection(
  { kind: "workflow", runId: "42", requested: null, createdAt: null },
  ports,
);
void manual;
void workflow;
// @ts-expect-error a workflow must carry its verified run identity
coordinateCollection({ kind: "workflow", requested: null, createdAt: null }, ports);
const invalid: CollectionCoordinationPorts = {
  runs: {
    expire: async () => {},
    expireAndRead: async () => null,
    current: async () => null,
    // @ts-expect-error creation is an atomic asynchronous operation, not a boolean check
    tryCreate: () => true,
    tryClaim: async () => null,
  },
  now: () => 0,
};
void invalid;
