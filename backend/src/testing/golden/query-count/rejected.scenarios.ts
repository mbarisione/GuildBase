import { fixture, HOST, type ScenarioSet } from "../query-scenarios.ts";

export const scenarios: ScenarioSet = {
  rejected: async (handle) => {
    const { users, steps, call, close } = await fixture(handle);
    await call("OPTIONS /agenda", "OPTIONS", "/agenda", { origin: HOST });
    await call("GET /app/service.json", "GET", "/app/service.json");
    await call("POST /reserve signed out", "POST", "/reserve", { body: { request_id: "count-signed-out-1" } });
    await call("GET /nope", "GET", "/nope", { user: users.a });
    await call("POST /nope", "POST", "/nope", { user: users.a, body: { request_id: "count-unknown-1" } });
    close();
    return steps;
  },
};
