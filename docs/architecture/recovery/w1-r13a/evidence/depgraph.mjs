import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, dirname } from 'path';

const ROOT = 'packages/core/src';
function walk(d){let out=[];for(const f of readdirSync(d)){const p=join(d,f);const s=statSync(p);if(s.isDirectory())out=out.concat(walk(p));else if(f.endsWith('.ts')&&!f.endsWith('.d.ts'))out.push(p);}return out;}
const files=walk(ROOT);
const byAbs={};for(const f of files)byAbs[relative(ROOT,f)]=f;

// module-name mapping for cross-subsystem grouping
function group(rel){
  if(rel.startsWith('components/')) return 'components';
  if(rel.startsWith('engine/')) return 'engine';
  if(rel.startsWith('data-loading/')) return 'data-loading';
  if(rel.startsWith('platform/')) return 'platform';
  if(rel.startsWith('renderers/')) return 'renderers';
  return rel.split('/')[0];
}

const edges=[]; // {from, to, typeOnly, runtime}
const typeOnlyImportRe=/^import\s+type\s/;
for(const f of files){
  const src=readFileSync(f,'utf8');
  const rel=relative(ROOT,f);
  const lines=src.split('\n');
  const re=/(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?)\s+from\s+['"](\.[^'"]+)['"]/g;
  // simpler: iterate import statements line-anchored (handles multiline less; good enough)
  for(const line of lines){
    const m=line.match(/^\s*(?:import|export)\s+(type\s+)?(?:.*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/);
    if(!m) continue;
    const typeOnly=!!m[1] || /import\s+type\b/.test(line);
    let target=m[2].replace(/\.js$/,'.ts');
    if(!target.endsWith('.ts'))target=target+'.ts';
    const tRel=join(dirname(rel),target);
    edges.push({from:rel,to:tRel,typeOnly});
  }
}

// cycle detection (runtime edges only)
const adj={};
for(const e of edges){ if(e.typeOnly)continue;(adj[e.from]=adj[e.from]||[]).push(e.to);}
const color={},stack=[],cycles=[];
function dfs(u){color[u]=1;stack.push(u);for(const v of (adj[u]||[])){if(color[v]===1){const i=stack.indexOf(v);cycles.push(stack.slice(i).concat(v));}else if(!color[v])dfs(v);}color[u]=2;stack.pop();}
for(const f of files){const rel=relative(ROOT,f);if(!color[rel])dfs(rel);}

// cross-group coupling
const cross={};
for(const e of edges){const g1=group(e.from),g2=group(e.to);if(g1!==g2){const k=g1+' -> '+g2;cross[k]=(cross[k]||0)+1;}}

// print
console.log('FILES',files.length,'EDGES',edges.length,'TYPEONLY',edges.filter(e=>e.typeOnly).length,'RUNTIME',edges.filter(e=>!e.typeOnly).length);
console.log('\nCYCLES (runtime):',cycles.length);
for(const c of cycles)console.log(' ',c.join(' -> '));
console.log('\nCROSS-GROUP EDGES:');
for(const k of Object.keys(cross).sort())console.log(' ',k,cross[k]);
// per-module fan-in/out within components
const fan={};
for(const e of edges){if(e.typeOnly)continue;fan[e.from]=(fan[e.from]||{out:0,in:0});fan[e.from].out++;fan[e.to]=(fan[e.to]||{out:0,in:0});fan[e.to].in++;}
console.log('\nHIGH FAN-IN (runtime, top 12):');
Object.entries(fan).sort((a,b)=>b[1].in-a[1].in).slice(0,12).forEach(([k,v])=>console.log(' ',v.in,k));
