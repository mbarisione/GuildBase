"""Upload a repository-scoped Actions token via a hidden prompt and Wrangler stdin."""
import argparse,getpass,json,urllib.request,urllib.error
from pathlib import Path
try:
 from wrangler_target import target,provisioned,run
except ModuleNotFoundError:
 from scripts.wrangler_target import target,provisioned,run
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--config',required=True)
args=parser.parse_args();selected=target(args.config);provisioned(selected)
print('Selected Worker: '+selected['data']['name'])
token=getpass.getpass('GitHub fine-grained Actions token (hidden): ').strip()
if not token or any(c.isspace() for c in token):raise SystemExit('Invalid token format. Nothing uploaded.')
request=urllib.request.Request('https://api.github.com/user',headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','User-Agent':'MAGAZ-secure-setup'})
try:
 with urllib.request.urlopen(request,timeout=20) as response:user=json.load(response)
except urllib.error.HTTPError as error:raise SystemExit('GitHub validation failed (HTTP '+str(error.code)+'). Nothing uploaded.') from None
except Exception:raise SystemExit('GitHub validation unavailable. Nothing uploaded.') from None
if user.get('login','').lower()!='mbarisione':raise SystemExit('Expected personal account mbarisione. Nothing uploaded.')
run(selected,['secret','bulk'],json.dumps({'GITHUB_COLLECTION_TOKEN':token}))
print('Validated token uploaded to '+selected['data']['name']+'. No workflow dispatched. No credentials printed or saved.')
