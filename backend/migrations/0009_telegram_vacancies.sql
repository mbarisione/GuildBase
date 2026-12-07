-- Separate notifications share the audited delivery lease, pacing and retry code.
-- Historical auction watches/alerts and all previously applied migrations stay intact.
CREATE TABLE telegram_vacancies (
 proposal_id TEXT PRIMARY KEY,
 parent_id TEXT NOT NULL REFERENCES proposal_instances(id) ON DELETE CASCADE,
 seat INTEGER NOT NULL CHECK(seat IN (0,1,2,3,4)), obsolete INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 1, delivered_version INTEGER NOT NULL DEFAULT 0,
 state TEXT NOT NULL, next_at INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
 message_id INTEGER, chat_id TEXT, bot_id INTEGER, last_error TEXT, updated_at TEXT NOT NULL
);
CREATE INDEX telegram_vacancies_pending ON telegram_vacancies(state,next_at);
CREATE UNIQUE INDEX telegram_vacancy_binding ON telegram_vacancies(bot_id,chat_id,message_id) WHERE message_id IS NOT NULL;
-- F02 uniqueness applies across both kinds of messages, including manual recovery.
CREATE TRIGGER telegram_original_binding_insert BEFORE INSERT ON telegram_outbox
WHEN NEW.message_id IS NOT NULL AND EXISTS(SELECT 1 FROM telegram_vacancies WHERE bot_id=NEW.bot_id AND chat_id=NEW.chat_id AND message_id=NEW.message_id)
BEGIN SELECT RAISE(ABORT,'UNIQUE constraint failed: telegram message binding'); END;
CREATE TRIGGER telegram_original_binding_update BEFORE UPDATE OF bot_id,chat_id,message_id ON telegram_outbox
WHEN NEW.message_id IS NOT NULL AND EXISTS(SELECT 1 FROM telegram_vacancies WHERE bot_id=NEW.bot_id AND chat_id=NEW.chat_id AND message_id=NEW.message_id)
BEGIN SELECT RAISE(ABORT,'UNIQUE constraint failed: telegram message binding'); END;
CREATE TRIGGER telegram_vacancy_binding_insert BEFORE INSERT ON telegram_vacancies
WHEN NEW.message_id IS NOT NULL AND EXISTS(SELECT 1 FROM telegram_outbox WHERE bot_id=NEW.bot_id AND chat_id=NEW.chat_id AND message_id=NEW.message_id)
BEGIN SELECT RAISE(ABORT,'UNIQUE constraint failed: telegram message binding'); END;
CREATE TRIGGER telegram_vacancy_binding_update BEFORE UPDATE OF bot_id,chat_id,message_id ON telegram_vacancies
WHEN NEW.message_id IS NOT NULL AND EXISTS(SELECT 1 FROM telegram_outbox WHERE bot_id=NEW.bot_id AND chat_id=NEW.chat_id AND message_id=NEW.message_id)
BEGIN SELECT RAISE(ABORT,'UNIQUE constraint failed: telegram message binding'); END;
-- Obsolescence is domain state, changed atomically with bookings. Delivery state
-- is still changed only by the live delivery lease. Never revive a refilled vacancy.
CREATE TRIGGER telegram_refilled AFTER INSERT ON reservations BEGIN
 UPDATE telegram_vacancies SET obsolete=1 WHERE seat=NEW.seat AND parent_id IN(SELECT id FROM proposal_instances WHERE slot=NEW.slot);
END;
CREATE TRIGGER telegram_changed_seat AFTER UPDATE OF seat ON reservations BEGIN
 UPDATE telegram_vacancies SET obsolete=1 WHERE seat=NEW.seat AND parent_id IN(SELECT id FROM proposal_instances WHERE slot=NEW.slot);
END;
CREATE TRIGGER telegram_closed AFTER UPDATE OF enrollment_closed ON day_proposals WHEN NEW.enrollment_closed=1 BEGIN
 UPDATE telegram_vacancies SET obsolete=1 WHERE parent_id IN(SELECT id FROM proposal_instances WHERE slot=NEW.slot);
END;
CREATE TRIGGER telegram_cancelled AFTER UPDATE OF cancelled ON groups WHEN NEW.cancelled=1 BEGIN
 UPDATE telegram_vacancies SET obsolete=1 WHERE parent_id IN(SELECT id FROM proposal_instances WHERE slot=NEW.slot);
END;
