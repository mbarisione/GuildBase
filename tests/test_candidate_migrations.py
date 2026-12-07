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

class DualHistoryUpgradeTests(unittest.TestCase):
 def test_upgrade_main_and_applied_candidate_by_full_filename(self):
  directory=ROOT/'backend/migrations'
  for side,extra in [('main',['0007_game_data.sql','0008_auction_watches.sql']),('candidate',['0007_day_proposals.sql','0008_auction_history.sql'])]:
   with self.subTest(side=side):
    db=sqlite3.connect(':memory:');db.execute('PRAGMA foreign_keys=ON')
    db.execute('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,applied_at TEXT)')
    def apply(name):
     db.executescript((directory/name).read_text(encoding='utf-8'));db.execute('INSERT INTO d1_migrations(name) VALUES (?)',(name,));db.commit()
    for path in sorted(directory.glob('000[1-6]*.sql')):apply(path.name)
    for name in extra:apply(name)
    db.execute("INSERT INTO participants VALUES ('p','Fixture','hash','2026-12-01T00:00:00Z')")
    db.execute("INSERT INTO participant_characters VALUES ('p','1')")
    db.execute("INSERT INTO accounts VALUES ('a','fixture','subject','p','Fixture','2026-12-01','2026-12-01',NULL)")
    db.execute("INSERT INTO groups VALUES ('legacy','2026-12-07T20:00:00Z','d','p',1,0,'now')")
    db.execute("INSERT INTO reservations VALUES ('legacy','p','1',0,1,'now')")
    if side=='main':db.execute("INSERT INTO auction_watches(id,account_id,item_id,target_copper,operator,created_at,updated_at) VALUES ('w','a',17056,200,'gte','now','now')")
    else:
     db.execute("INSERT INTO day_proposals VALUES ('legacy','2026-12-07',NULL,0,'2026-12-07T23:00:00Z')")
     db.execute("INSERT INTO auction_history_points VALUES (17056,'2026-12-07T10:00:00Z',100,12)")
    db.execute("INSERT INTO auction_cache VALUES ('quote:18:17056','{\"copper\":100,\"observed_at\":\"2026-12-07T10:00:00Z\"}','2026-12-07T10:00:00Z',0)")
    tables=['groups','reservations','accounts','auction_cache']+(['auction_watches'] if side=='main' else ['day_proposals','auction_history_points'])
    before={t:db.execute('SELECT * FROM '+t).fetchall() for t in tables};recorded=[r[0] for r in db.execute('SELECT name FROM d1_migrations ORDER BY id')]
    for path in sorted(directory.glob('*.sql')):
     if path.name not in recorded:apply(path.name)
    self.assertEqual(before,{t:db.execute('SELECT * FROM '+t).fetchall() for t in tables})
    self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(),[])
    self.assertEqual(len(db.execute('SELECT name FROM d1_migrations').fetchall()),10)
    self.assertEqual(recorded,[r[0] for r in db.execute('SELECT name FROM d1_migrations ORDER BY id')][:len(recorded)])
    if side=='main':db.execute("INSERT INTO auction_history_points VALUES (17056,'2026-12-07T10:00:00Z',100,12)")
    else:db.execute("INSERT INTO auction_watches(id,account_id,item_id,target_copper,operator,created_at,updated_at) VALUES ('w','a',17056,200,'gte','now','now')")
    self.assertEqual(db.execute('SELECT COUNT(*) FROM auction_watches').fetchone()[0],1)
    self.assertEqual(db.execute('SELECT COUNT(*) FROM auction_history_points').fetchone()[0],1)
    db.close()
