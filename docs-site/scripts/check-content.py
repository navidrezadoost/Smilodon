from pathlib import Path
from urllib.parse import unquote
import json,sys
from bs4 import BeautifulSoup
base=Path(__file__).resolve().parents[1]
manifest=json.loads((base/'content/manifest.json').read_text());pages={p['id']:p for p in manifest['pages']};anchors={};links=[];broken=[];code=0
for p in pages.values():
 f=base/'content'/(p['key']+'.json');soup=BeautifulSoup(json.loads(f.read_text())['html'],'html.parser');anchors[p['id']]=set(h.get('id') for h in soup.select('[id]'));code+=len(soup.select('pre code'))
 for a in soup.select('a[href]'):
  href=a['href'];
  if href.startswith('#/'):
   target,_,anchor=href[2:].partition('~');links.append((p['id'],target,unquote(anchor)))
for src,target,a in links:
 if target not in pages or (a and a not in anchors[target]):broken.append((src,target,a))
for s in manifest['scopes']:
 if not s['pages'] or any(p not in pages for p in s['pages']):broken.append(('scope',s['id']))
search=json.loads((base/'content/search.json').read_text())
for r in search:
 if r['id'] not in pages or (r['anchor'] and r['anchor'] not in anchors[r['id']]):broken.append(('search',r['id'],r['anchor']))
print(json.dumps({'manuals':len(manifest['scopes']),'pages':len(pages),'source_documents':manifest['sourceDocuments'],'search_entries':len(search),'code_blocks':code,'internal_links':len(links),'broken':broken[:20]},indent=2));sys.exit(bool(broken))
