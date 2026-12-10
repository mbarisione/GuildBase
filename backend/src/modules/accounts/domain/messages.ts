export const SIGN_IN_REQUIRED = "Accedi con Battle.net per continuare.";
export const ORGANIZER_REQUIRED = "Questa operazione richiede il ruolo organizzatore.";
export const CSRF_REJECTED = "Richiesta non verificata. Ricarica la pagina dell’account.";
export const CHARACTER_NOT_VERIFIED =
  "Personaggio non verificato per questo account. Aggiorna il collegamento Battle.net o risolvi l’associazione precedente.";

export const BATTLENET_UNREACHABLE = "Battle.net non è raggiungibile. Riprova tra poco.";
export const TOKEN_EXCHANGE_REJECTED = "Battle.net non ha accettato lo scambio di autorizzazione.";
export const TOKEN_RESPONSE_NOT_JSON = "Risposta di autorizzazione non valida.";
export const TOKEN_INVALID = "Token Battle.net non valido.";
export const IDENTITY_NOT_VERIFIED = "Identità non verificata.";
export const STABLE_IDENTIFIER_MISSING = "Identificatore stabile Battle.net assente.";

export const ROSTER_STALE_FOR_LINKING = "Roster non aggiornato per verificare le associazioni.";
export const ROSTER_UNAVAILABLE_FOR_LINKING = "Roster non disponibile per verificare le associazioni.";

export const PROFILE_SCOPE_MISSING = "Accesso riuscito, ma il consenso wow.profile non è disponibile.";
export const PROFILE_REQUEST_FAILED = "Identità verificata; richiesta dei personaggi non riuscita.";
export const PROFILE_NOT_JSON = "Identità verificata; risposta del profilo account non valida.";
export const PROFILE_ACCOUNTS_UNUSABLE =
  "Identità verificata; il profilo Forever non espone un elenco di account utilizzabile.";
export const PROFILE_NAMESPACE_MISMATCH =
  "La risposta non conferma il namespace Forever EU. Nessuna proprietà è stata attribuita.";
export const PROFILE_CHARACTER_IDS_INVALID =
  "Identità verificata; identificatori dei personaggi non validi nella risposta Forever.";
export const PROFILE_ROSTER_UNAVAILABLE =
  "Identità verificata; roster non disponibile per confrontare gli identificatori.";
export const OWNERSHIP_VERIFIED = "Proprietà verificata tramite il profilo account Forever EU.";
export const OWNERSHIP_NONE_VERIFIED = "Accesso riuscito; nessun personaggio verificato del roster in questa risposta.";
export const OWNERSHIP_PARTIAL = "Risposta Forever incompleta: verificate solo le corrispondenze esplicite.";
export const OWNERSHIP_RELINK = "Ricollega Battle.net per aggiornare la verifica dei personaggi.";
export const OWNERSHIP_EXPIRED = "La verifica della proprietà è scaduta. Ricollega Battle.net prima di prenotare.";

export const profileHttpFailure = (status: number): string =>
  `Identità verificata; il profilo account Forever EU ha risposto HTTP ${status}.`;

export const PREFERENCES_INVALID = "Preferenze non valide.";
export const PREFERENCES_NOT_OWNED = "Seleziona solo personaggi di proprietà verificata nella gilda.";
export const PREFERENCES_CONFLICT = "Preferenze modificate su un altro dispositivo. Aggiorna prima di riprovare.";

export const ORGANIZER_CONFIRMATION_INVALID = "Conferma organizzatore non valida.";
export const ORGANIZER_RELOGIN_REQUIRED = "Accedi nuovamente prima di confermare il ruolo.";
export const ORGANIZER_ALREADY_CONFIGURED = "Organizzatore già configurato. Rivolgiti a un organizzatore verificato.";
export const ROLE_INVALID = "Ruolo non valido.";
export const LAST_ORGANIZER = "Deve rimanere almeno un organizzatore.";
export const ACCOUNT_INVALID = "Account non valido.";

export const LEGACY_INVITE_INVALID = "Invito precedente non valido.";
export const LEGACY_LINK_UNVERIFIED = "Collegamento precedente non verificato.";
export const LEGACY_CHARACTERS_UNVERIFIED =
  "Non tutti i personaggi del profilo precedente sono verificati da Battle.net. Nessun record è stato trasferito.";
export const LEGACY_LINK_CONFLICT =
  "Collegamento in conflitto con dati esistenti. Nessuna prenotazione è stata sovrascritta.";
