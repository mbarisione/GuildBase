# Account Battle.net

La dashboard pubblica resta su https://mbarisione.github.io/GuildBase/. **Accedi con Battle.net** apre l'app sul Worker personale: https://guildbase-api.personal-migration.workers.dev/app/. Login, sessioni e operazioni autenticate usano questo stesso dominio. Non occorrono cookie di terze parti tra github.io e workers.dev. Hosting e autenticazione non dipendono da On AIR o ChatGPT Sites; Worker, asset statici e D1 sono compatibili con i piani gratuiti, entro le rispettive quote.

## Identità e personaggi

L'identità usa la coppia issuer/sub di Battle.net, mai BattleTag, soprannome o ordine di accesso. Il flusso authorization code richiede `openid wow.profile` con transazioni di cinque minuti, monouso e legate al browser. Gli endpoint sono `/authorize`, `/token` e `/userinfo` di `https://oauth.battle.net`.

Callback da registrare nel [portale Blizzard](https://community.developer.battle.net/access/clients):

```text
https://guildbase-api.personal-migration.workers.dev/auth/battlenet/callback
```

La scoperta della proprietà è distinta dal login: `https://eu.api.blizzard.com/profile/user/wow?namespace=profile-forever-eu&locale=en_US`. Solo ID presenti sia nella risposta account sia nell'ultimo roster valido possono essere associati. Le osservazioni conservate di ex membri non qualificano. Una risposta vuota valida ritira le prove precedenti; un errore le conserva con la data originale. Risposte incomplete aggiungono soltanto proprietà esplicite. Una verifica vale 24 ore; oltre tale scadenza serve ricollegare Battle.net se il token non può essere aggiornato. Nessuna proprietà deriva dalla selezione locale del browser.

Il 30 novembre 2026 il login reale del proprietario è riuscito e il profilo Forever ha risposto HTTP 200 con tre personaggi del roster verificati. Questo conferma il percorso per quell'account, non la completezza del servizio per tutti gli account. Errori di dettaglio del collector, incluso Moon Nez, rimangono separati dalla verifica dell'identità.

## Sessioni, preferenze e permessi

La sessione usa un cookie opaco host-only `Secure`, `HttpOnly`, `SameSite=Lax`, con scadenza assoluta di 30 giorni. D1 conserva solo l'hash del cookie. Le scritture richiedono origine esatta e token CSRF. **Esci** revoca la sessione corrente; **Esci da tutti i dispositivi** le revoca tutte. Il personaggio visualizzato e le preferenze sono sincronizzati in D1 con controllo di versione; le preferenze locali del sito pubblico non provano proprietà e non vengono importate automaticamente.

Non sono previsti organizzatori. `ORGANIZERS_ENABLED=false` disattiva bootstrap e gestione ruoli. Chi pubblica per primo in uno slot libero sceglie il dungeon e gestisce la propria proposta; le prenotazioni e le conferme manuali richiedono personaggi verificati. Non esiste un limite settimanale per account. Restano guardie transazionali, posti univoci e reinvii idempotenti.

L'accesso tramite chiave organizzatore e inviti è stato rimosso dal codice. Il collegamento di un partecipante precedente richiede sia il vecchio invito sia proprietà Battle.net verificata di tutti i suoi personaggi. Preserva ID e prenotazioni e revoca il vecchio codice. Conflitti non vengono risolti per soprannome e nessuna associazione viene sottratta a un altro partecipante. Prima del passaggio non risultavano partecipanti legacy da collegare.

## Configurazione e distribuzione

La configurazione personale `backend/wrangler.toml` è ignorata da Git. Usa `backend/wrangler.example.toml` come modello. Il database deve avere tutte le migrazioni presenti in `backend/migrations`, inclusa `0004_completion_overrides.sql`; non ricreare tabelle esistenti. Esegui le migrazioni mancanti con Wrangler prima del deploy.

Da PowerShell, nella radice del progetto:

```powershell
python scripts/configure_battlenet.py
npx.cmd --yes wrangler@4 deploy --config backend/wrangler.toml
```

Il primo comando richiede Client ID e Client Secret in prompt nascosti, valida la coppia e carica `BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET` e, solo se assente, una nuova `BNET_TOKEN_KEY`. Non rigenerare quest'ultima su un database con token cifrati. Non inserire valori nel TOML, in Git, URL o chat. Il vecchio secret `ORGANIZER_KEY` può essere eliminato dopo il passaggio verificato; non serve all'accesso Battle.net.

Token Blizzard e refresh token restano sul server cifrati AES-GCM. La diagnostica salva solo fase, stato HTTP, tipi dei campi e messaggi sicuri, senza credenziali, Authorization, codici o token. I log Worker di osservabilità sono disabilitati. Token, prove e transazioni hanno pulizia effettiva; i token hanno al massimo 30 giorni di conservazione. Identità e preferenze persistono. Audit/gruppi/conferme mantengono la retention di 30 giorni del servizio; la cronologia resta invariata. Nessun token o database D1 viene pubblicato negli artifact Pages.

Il Worker serve solo gli asset frontend consentiti e le icone di gioco verificate e inoltra solo i tre JSON pubblici dalla dashboard Pages, senza cookie o token. Il workflow esistente mantiene cron, recupero stato, retention e pubblicazione parziale del collector. Il deploy Worker è separato da quello Pages.

## Verifiche

```powershell
node --test tests/accounts.test.mjs tests/shared.test.mjs tests/dashboard.test.cjs tests/auction.test.mjs tests/public-cache.test.mjs tests/pages.test.cjs
node tests/accounts-browser.cjs
node backend/build.mjs
python -m unittest discover -s tests -v
python scripts/build.py
python scripts/validate_site.py
```

I test browser richiedono `playwright-core` in `NODE_PATH`, Edge e OpenSSL locali. Usano HTTPS e provider/D1 isolati, senza chiamate Blizzard o dati sintetici in produzione. Coprono consenso negato, replay, scadenze, proprietà, migrazione, preferenze tra sessioni, prenotazioni, assenza di privilegi organizzatore, assenza di quota settimanale e concorrenza. La prova browser HTTPS blocca i cookie di terze parti a 390 e 1440 px; non sostituisce un collaudo su telefono reale. `tests/battlenet-live.cjs` permette un login interattivo reale e un controllo di reload, senza leggere segreti né creare prenotazioni. I controlli pubblicati e su telefono vanno riportati separatamente dai test isolati.
