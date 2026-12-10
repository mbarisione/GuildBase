export const DEFAULT_APP_URL = "https://guildbase-api.personal-migration.workers.dev/app/";

export const OPEN_AND_BOOK = "Apri e prenotati";
export const OPEN_PROPOSAL = "Apri proposta";
export const OPEN_GROUP = "Apri il gruppo";
export const TIME_TO_AGREE = "Orario da concordare";
export const INDICATIVE_TIME = "Orario indicativo ";
export const PROPOSAL_CANCELLED = "Proposta annullata.";
export const DEPARTURE_PAST = "Partenza passata.";
export const ENROLLMENT_CLOSED = "Iscrizioni chiuse dal proponente.";
export const NO_SEATS_BOOKED = "Nessun posto prenotato.";
export const GROUP_FULL = "Gruppo al completo · 0 posti liberi";
export const FALLBACK_CHARACTER = "Personaggio";
export const RECONFIRM_AFTER_CHANGE = " Da riconfermare dopo il cambio di istanza.";
export const FREE_SEAT = "posto libero";
export const FREE_SEATS = "posti liberi";

export const bookedAs = (character: string, role: string, reconfirm: boolean): string =>
  `${character} si è prenotato come ${role}.${reconfirm ? RECONFIRM_AFTER_CHANGE : ""}`;

export const vacancyText = (role: string, dungeon: string): string =>
  `Si \u00e8 liberato un posto ${role} per ${dungeon}.`;
