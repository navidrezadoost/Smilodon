#!/usr/bin/env python3
"""Compile local documentation to static, navigable JSON fragments. No network."""
from pathlib import Path
from collections import defaultdict
from urllib.parse import urlsplit, unquote, quote
import json, re, posixpath, html, hashlib
from markdown_it import MarkdownIt
from bs4 import BeautifulSoup

ROOT=Path(__file__).resolve().parents[1]
SRC=ROOT/'content-source'; OUT=ROOT/'content'; OUT.mkdir(exist_ok=True)
md=MarkdownIt('commonmark',{'html':False,'linkify':False}).enable('table').enable('strikethrough')
REPO='https://github.com/navidrezadoost/Smilodon/blob/main/'
NAMES={'overview':'Smilodon','core':'Core','react':'React','vue':'Vue','angular':'Angular','svelte':'Svelte','solid':'SolidJS','vanilla':'Vanilla JS','react-native':'React Native','data-hub':'Data Hub','data-hub-react':'Data Hub React','data-hub-vanilla':'Data Hub Vanilla'}
ICONS={'react':'react-svgrepo-com.svg','react-native':'react-svgrepo-com.svg','vue':'vue-svgrepo-com.svg','angular':'angular-icon-svgrepo-com.svg','solid':'Solidjs-Icon--Streamline-Svg-Logos.svg','svelte':'svelte-icon-svgrepo-com.svg','vanilla':'javascript-svgrepo-com.svg'}
ORDER=list(NAMES)

def slug(s):
 return re.sub(r'[^\w\- ]','',s.lower(),flags=re.UNICODE).replace(' ','-') or 'section'
def clean(s):
 # Generated package mastheads are decorative; the site has a single local brand.
 s=re.sub(r'\A\s*<div align="center">.*?</div>\s*','',s,flags=re.S)
 s=re.sub(r'\A\s*<p align="center">.*?(?=^# |^## |^---\s*$)','',s,flags=re.S|re.M)
 return s
files=sorted(SRC.rglob('*.md'))
manuals={'README.md':'overview',**{f'packages/{k}/README.md':k for k in ORDER if k!='overview'}}
page_list=[]; docs={}; anchors={}; search=[]
for f in files:
 rel=f.relative_to(SRC).as_posix(); text=clean(f.read_text(errors='replace')); ts=md.parse(text)
 chapter=manuals.get(rel); groups=[]; headings=[]; seen=defaultdict(int)
 for i,t in enumerate(ts):
  if t.type=='heading_open':
   title=ts[i+1].content; base=slug(title); count=seen[base]; seen[base]+=1
   anchor=base+(f'-{count}' if count else ''); t.attrSet('id',anchor)
   headings.append((i,title,anchor,int(t.tag[1:])))
 if chapter:
  cuts=[0]+[i for i,title,a,l in headings if l==2 and i>0]+[len(ts)]
 else:cuts=[0,len(ts)]
 if len(ts)==0: continue
 for j,(start,end) in enumerate(zip(cuts,cuts[1:])):
  hs=[(title,a,l) for i,title,a,l in headings if start<=i<end]
  title=(hs[0][0] if hs else f.stem.replace('-',' '))
  if chapter and j==0:title='Introduction'
  if chapter:route=f'{chapter}/{j:02d}-{slug(title)}'
  else:route='reference/'+re.sub(r'[^a-z0-9/-]','-',rel[:-3].lower())
  key=hashlib.sha1(route.encode()).hexdigest()[:16]
  obj={'id':route,'key':key,'title':title,'scope':chapter or 'reference','source':rel,'headings':[{'title':h,'anchor':a,'level':l} for h,a,l in hs],'tokens':ts[start:end]}
  page_list.append(obj); groups.append(route)
  for h,a,l in hs:anchors[(rel,a)]=route
 docs[rel]=groups[0] if groups else None

def fix_link(href,src):
 if not href:return href
 u=urlsplit(href)
 if u.scheme or href.startswith('//'):return href if u.scheme in ('http','https','mailto','') else '#'
 target=posixpath.normpath(posixpath.join(posixpath.dirname(src),unquote(u.path))) if u.path else src
 # Package manuals use repository-relative paths and can refer to a source file not in the docs archive.
 if target in docs:
  anchor=unquote(u.fragment);route=anchors.get((target,anchor),docs[target]);return '#/'+route+('~'+quote(anchor,safe='-_.') if anchor and (target,anchor) in anchors else '')
 if not u.path:return '#/'+docs[src]
 if target.startswith('../'):target=target.lstrip('./')
 return REPO+quote(target,safe='/')+('#'+u.fragment if u.fragment else '')
for p in page_list:
 rendered=md.renderer.render(p.pop('tokens'),md.options,{})
 soup=BeautifulSoup(rendered,'html.parser')
 for a in soup.select('a[href]'):a['href']=fix_link(a['href'],p['source'])
 for img in soup.select('img[src]'):
  # Local site assets are used for branding; reference images remain source links.
  src=img['src']; a=soup.new_tag('a',href=fix_link(src,p['source']));a.string=img.get('alt','View source image') or 'View source image';img.replace_with(a)
 for table in soup.select('table'):
  div=soup.new_tag('div',attrs={'class':'table-scroll'});table.wrap(div)
 for pre in soup.select('pre'):
  wrap=soup.new_tag('div',attrs={'class':'code-block'});pre.wrap(wrap)
 # Search chapter and heading excerpts; avoid dumping every code block into the index.
 page_text=soup.get_text(' ',strip=True)
 search.append({'id':p['id'],'anchor':'','title':p['title'],'scope':p['scope'],'text':page_text[:1600]})
 for h in soup.select('h2,h3,h4'):
  parts=[];n=h.next_sibling
  while n is not None and len(' '.join(parts))<500:
   if getattr(n,'name',None) in ('h1','h2','h3','h4'):break
   if getattr(n,'name',None) not in ('pre','div'):parts.append(n.get_text(' ',strip=True) if hasattr(n,'get_text') else str(n).strip())
   n=n.next_sibling
  search.append({'id':p['id'],'anchor':h.get('id',''),'title':h.get_text(' ',strip=True),'scope':p['scope'],'text':' '.join(parts)[:500]})
 (OUT/(p['key']+'.json')).write_text(json.dumps({'html':str(soup)},ensure_ascii=False,separators=(',',':')))
 p['headings']=[h for h in p['headings'] if h['level']<=4]
scopes=[]
for k in ORDER:
 path=SRC/f'packages/{k}/package.json';meta=json.loads(path.read_text()) if path.exists() else {}
 pages=[p['id'] for p in page_list if p['scope']==k]
 scopes.append({'id':k,'name':NAMES[k],'icon':ICONS.get(k,''),'version':meta.get('version',''),'package':meta.get('name',''),'pages':pages})
manifest={'scopes':scopes,'pages':page_list,'referenceCount':sum(p['scope']=='reference' for p in page_list),'sourceDocuments':len(files)}
(OUT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':')))
(OUT/'search.json').write_text(json.dumps(search,ensure_ascii=False,separators=(',',':')))
print(f'{len(files)} source Markdown documents; {len(page_list)} pages; {len(search)} search entries')
