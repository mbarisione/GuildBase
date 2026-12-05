import sqlite3
import unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
class CandidateMigrationTests(unittest.TestCase):
 def test_additive_migrations_preserve_legacy_records_and_bindings(self):
  db=sqlite3.connect(':memory:');db.execute('PRAGMA foreign_keys=ON')
  try:
   for name in sorted((ROOT/'backend/migrations').glob('000[1-6]*.sql')): db.executescript(name.read_text(encoding='utf-8'))
   db.execute("INSERT INTO participants VALUES ('p','Fixture','hash','2026-12-01T00:00:00Z')")
   db.execute("INSERT INTO participant_characters VALUES ('p','1')")
   db.execute("INSERT INTO groups VALUES ('2026-12-05/21:00','2026-12-05T20:00:00.000Z','d','p',2,0,'2026-12-01T00:00:00Z')")
   db.execute("INSERT INTO reservations VALUES ('2026-12-05/21:00','p','1',0,2,'2026-12-01T00:00:00Z')")
   db.execute("INSERT INTO proposal_instances VALUES ('00000000-0000-0000-0000-000000000001','2026-12-05/21:00','2026-12-05T20:00:00.000Z','d','p',2,0,1,'2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')")
   db.execute("INSERT INTO telegram_outbox(proposal_id,state,message_id,chat_id,bot_id,updated_at) VALUES ('00000000-0000-0000-0000-000000000001','synced',1,'fixture-chat','fixture-bot','2026-12-01T00:00:00Z')")
   tables=['participants','participant_characters','groups','reservations','proposal_instances','telegram_outbox'];before={t:db.execute('SELECT * FROM '+t).fetchall() for t in tables}
   for name in ['0007_day_proposals.sql','0008_auction_history.sql']:db.executescript((ROOT/'backend/migrations'/name).read_text(encoding='utf-8'))
   self.assertEqual(before,{t:db.execute('SELECT * FROM '+t).fetchall() for t in tables});self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(),[])
   self.assertEqual(db.execute('SELECT COUNT(*) FROM day_proposals').fetchone()[0],0)
  finally:db.close()
