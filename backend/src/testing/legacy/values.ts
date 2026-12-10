import { MARKET } from "../../../auction-config.mjs";
import { agendaDays, agendaSlots, romeStart } from "../../modules/calendar/application/public.ts";
import { createNodeSqliteDatabase } from "../../platform/node/sqlite-database.ts";

export { MARKET, agendaDays, agendaSlots, romeStart };

export function localDB(filename = ":memory:", { clock }: { clock?: () => number } = {}) {
  return createNodeSqliteDatabase(filename, clock ? { clock } : {});
}
