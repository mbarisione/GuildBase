# PR #20 ? confirmed field report and separate calendar editors

## Evidence and diagnosis

Owner-confirmed field report: two independent proposals used the same dungeon/day/time. A second account booked one group. On the populated proposal the owner selected another dungeon and pressed Save; the old name remained with no error or confirmation. Event cancellation worked separately. Persistence immediately after that attempted edit is **unknown** from the field report. The later authenticated cancellation is preserved; no remote test record was repaired, recreated or reset.

The reported interaction was reproduced against deployed source `2831712` using two disposable local proposals, two isolated OAuth accounts and the normal 390px browser UI. The owner had a Tank seat and the other account a Healer seat; the parallel group was empty. Selecting `excavation-site-wetlands` and pressing the old **Salva e riconferma posto** submitted `/reserve` with the selected stable proposal ID, character, role and revision, **without dungeon_id**. SQLite still contained `hall-of-thanes` on both groups. The form offered proposal fields alongside a submit button that only saved the booking. This establishes that client-side cause in the controlled reproduction; it does not prove which historical request corresponded to every field-test click.

## Revised interaction

Saved proposal and seat values are ordinary text/icons. **Modifica proposta** is visible only to the creator and edits that proposal's dungeon and optional suggested time. **Modifica prenotazione** is visible for the member's own seat and edits only their verified character and role. A seated creator has both independent actions. New proposals still support an explicit optional self-booking; the default is no seat.

Each editor has **Salva** and **Annulla modifiche**. Cancelling an edit only discards the draft and returns to saved values. **Annulla proposta**, its confirmation, and **Lascia il gruppo** remain separate mutations. New bookings retain their explicit **Prenota posto** action. Existing timed proposals can change dungeon but retain their original fixed-time/expiry semantics.

On submit the editor disables duplicate submissions and fields, marks itself busy and shows Italian progress. Only a confirmed server response exits the editor to the saved calendar display. A rejected request keeps the editor open with its attempted selections and a visible Italian error. A nominally successful response whose saved dungeon/time do not match the request is also rejected visibly. Ordinary/background refreshes do not replace the editor. Completion of an older mutation cannot close an unrelated newly opened dialog. Command IDs remain scoped/idempotent; ambiguous outcomes are not blindly replayed.

## Server and data consistency

New `/edit-proposal` route resolves the stable proposal ID and atomically validates creator, active/unexpired group, reviewed revision and the previously saved optional time. It commits dungeon/time together, retaining the group ID, participants and Telegram binding. Dungeon changes increment revision and require reconfirmation; time-only edits retain revision and confirmations. Stale concurrent time edits are rejected. Transactional outbox enqueue uses the same proposal, preserving existing lease fences and same-message behavior.

Seat saves remain `/reserve`, derive identity from the session and enforce ownership, role capacity and revision. They cannot change another member's seat or proposal. Proposal fields sent to `/reserve` now receive an explicit Italian 400 rather than being silently ignored. Old supported routes remain available. No database migration or reset is needed for this change.

## Verification

Focused server regression: two same-day groups, occupied and empty; creator-only proposal edits; duplicate request idempotency; parallel group unchanged; reconfirmation; time-only save; stale time rejection; mixed proposal fields on a seat request rejected. All writes are in disposable SQLite.

`tests/calendar-edit-browser.cjs` runs two independent mocked Battle.net identities in phone-width browsers. It traces the proposal ID and selected dungeon from the visible editor through `/edit-proposal`, database and returned snapshot. Both accounts reload and see the new dungeon. It verifies the other group remains unchanged, the existing Healer reconfirms, both creator actions coexist, cancelling either editor does not cancel/withdraw, rejected saves and inconsistent 200 responses retain the draft, refresh preserves attempted values, and repeated submit produces one request. A forged non-creator proposal save is rejected by the server. No real Telegram request is made.

These are **automated isolated two-account checks**, not a new real two-person acceptance report. The owner's earlier real booking/cancellation report remains separate evidence. All existing remote test records, including the cancelled group and its history, must remain as currently recorded. The prior candidate's migration, history, watchlist, equipment and planner follow-up remains documented in [pr20-followup.md](pr20-followup.md).

Deploy only `guildbase-telegram-test` with its explicit selected configuration and `TELEGRAM_ENABLED=false`. Keep PR #20 draft, production unchanged and real sends disabled.

Shortest real check: open the active test group with two members, book explicitly, use **Modifica proposta ? Salva**, reload both phones, then **Modifica prenotazione ? Salva** to reconfirm. Also try **Annulla modifiche** without cancelling the proposal. Existing cancellation stays preserved; create a fresh test group if needed.


Update, 7 December: the owner subsequently accepted the fix after repeated real two-account tests. See [final stabilization](pr20-final-stabilization.md) for the current scope; the historical watch/equipment acceptance instructions above are superseded.
