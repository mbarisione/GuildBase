import hashlib,json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from acquire_static_metadata import acquire
class StaticMetadataTests(unittest.TestCase):
 def test_valid_cache_does_not_make_requests_and_changed_source_fails_closed(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);(root/'one.json').write_bytes(b'{}');source={'url':'https://example.invalid/data.json','bytes':2,'sha256':hashlib.sha256(b'{}').hexdigest()};plan={'limits':{'gets':0,'bytes':10,'file_bytes':10,'seconds':1200,'minimum_interval_seconds':1},'sources':{'one.json':source}}
   with patch('urllib.request.urlopen') as get:
    self.assertEqual(acquire(root,plan)['gets'],0);(root/'one.json').write_bytes(b'changed')
    with self.assertRaises(RuntimeError):acquire(root,plan)
    get.assert_not_called()
if __name__=='__main__':unittest.main()
