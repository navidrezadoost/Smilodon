import {frameworks,defaults,presets,codeFor,cssFor,configFor,customKeyframes,resolveAppearance} from './lab-model.js';
const htmlEscape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const select=(key,label,values)=>`<label class="field">${label}<select data-key="${key}">${values.map(v=>{const [a,b]=Array.isArray(v)?v:[v,v];return `<option value="${htmlEscape(a)}">${htmlEscape(b)}</option>`;}).join('')}</select></label>`;
const check=(k,l)=>`<label class="check"><input type="checkbox" data-key="${k}">${l}</label>`;
const num=(k,l,min,max)=>`<label class="field">${l}<input data-key="${k}" type="number" min="${min}" max="${max}"></label>`;
const color=(k,l)=>`<label class="field">${l}<input data-key="${k}" type="color"></label>`;
const tabs=['Behavior','Data','Appearance','Custom CSS','Global'];
const styleKeys=new Set(['background','foreground','border','accent','radius','height','motion','css','shadowCSS']);
export function mountPlayground(container,{initialFramework,copy,toast}){
 let state={...defaults,siteTheme:document.documentElement.dataset.theme||'light',framework:frameworks.some(([k])=>k===initialFramework)?initialFramework:'core'},tab='Behavior',exportKind='code',ready=false,events=[],timer,frame;
 container.innerHTML=`<div class="pg-head"><div><div class="eyebrow">INTERACTIVE ENGINEERING LAB</div><h1>Live playground</h1><p>Change behavior and styling, inspect real events, and export integration code for your framework.</p></div><div class="btn-row"><button id="resetLab">Reset all</button><button id="downloadLab">Export settings</button></div></div><div class="lab"><div><section class="panel"><div class="panel-header"><span>Live component</span><span class="status-chip" id="runtimeBadge">Starting</span></div><div class="preview-area"><iframe id="labFrame" title="Interactive Smilodon select runtime" src="preview/index.html" sandbox="allow-scripts allow-same-origin"></iframe></div><div class="runtime-status" id="runtimeStatus">Connecting to preview…</div><div class="pg-actions">${[['open','Open'],['close','Close'],['clear','Clear'],['set-value','Select first'],['validate','Validate'],['capabilities','Capabilities'],['limitations','Limitations']].map(([k,l])=>`<button data-action="${k}">${l}</button>`).join('')}</div></section><section class="panel export-panel"><div class="panel-header"><span>Integration output</span><button id="copyOutput">Copy</button></div><div class="lab-tabs" role="tablist" aria-label="Output">${[['code','Framework code'],['css','CSS'],['config','Config JSON']].map(([k,l])=>`<button data-export="${k}" role="tab" aria-selected="${k==='code'}">${l}</button>`).join('')}</div><pre><code id="outputCode"></code></pre></section></div><div><section class="panel control-panel"><div class="panel-header">Configuration</div><div class="panel-body"><div class="controls-grid">${select('framework','Framework',frameworks)}${select('scenario','Scenario',[['local','Local single'],['multiple','Multi-select'],['grouped','Grouped options'],['large','Large local list'],['legacy','Legacy pages'],['remote','Acknowledged remote'],['empty','Empty data'],['error','Validation error'],['rich','Rich options']])}</div></div><div class="lab-tabs" role="tablist" aria-label="Configuration sections">${tabs.map(t=>`<button role="tab" aria-selected="${t===tab}" data-tab="${t}">${t}</button>`).join('')}</div><div class="panel-body" id="controls"></div></section><section class="panel export-panel"><div class="panel-header"><span>Observed runtime</span><button id="clearEvents">Clear log</button></div><div class="panel-body"><div class="metric-row"><div>Mount duration<b id="metricTime">—</b></div><div>Loaded items<b id="metricLoaded">—</b></div><div>Mounted option markers<b id="metricMounted">—</b></div><div>Selected values<b id="metricSelected">—</b></div></div><p class="lab-note">Measurements are local observations, not benchmark guarantees. Marker count can differ from logical items.</p><pre class="event-log" id="eventLog" aria-live="polite">No events yet.</pre></div></section></div></div><p class="warning">Core and Vanilla use the supplied local runtime. Other adapters use separately built framework bundles. React Native Web is a browser path, not a native Android/iOS WebView. Acknowledged request simulation is limited to Core and React; rich DOM renderer is exposed by Core, Vanilla (direct host), React, Vue, Solid and Svelte; Angular and React Native Web are not represented by this renderer demo. Data Hub and sparse architecture are covered in the documentation, not emulated by legacy chunking.</p>`;
 frame=container.querySelector('#labFrame');const $=q=>container.querySelector(q);
 function setStatus(s){$('#runtimeStatus').textContent=s;}
 function post(kind,other={}){if(ready)frame.contentWindow?.postMessage({channel:'smilodon-lab',kind,...other},location.origin);}
 function sync(){
    Object.assign(
        state,
        resolveAppearance({
            ...state,
            siteTheme: document.documentElement.dataset.theme || 'light'
        })
    );

    container.querySelectorAll('[data-key]').forEach(input=>{const v=state[input.dataset.key];if(input.type==='checkbox')input.checked=Boolean(v);else input.value=v;});}
 function controls(){const c=$('#controls');if(tab==='Behavior')c.innerHTML=`<div class="controls-grid">${select('mode','Selection',[['single','Single'],['multi','Multiple']])}${select('placement','Dropdown placement',['auto','top','bottom'])}${select('chips','Chip layout',['wrap','vertical','horizontal'])}${select('scrollTo','Open scroll policy',['preserve','reveal','align'])}${num('maxSelections','Max selections (0 = unlimited)',0,100)}<label class="field">Placeholder<input data-key="placeholder" maxlength="120"></label>${check('searchable','Searchable')}${check('clearable','Clear control')}${check('disabled','Disable control')}${check('required','Required')}${check('rtl','RTL direction')}${check('closeOnSelect','Close on select')}${check('allowDeselect','Allow deselect')}${check('selectedFirst','Selected first')}${check('dragScroll','Drag chips')}</div>`;
 else if(tab==='Data')c.innerHTML=`<div class="controls-grid">${num('size','Dataset rows',0,10000)}${num('pageSize','Page size',1,500)}${num('delay','Simulated latency (ms)',0,3000)}${check('fail','Simulate request failure')}${check('chunk','Legacy chunk rendering')}${check('disabledItems','Disabled options')}${check('rich','Rich DOM options')}</div><p class="lab-note">Large local lists are capped at 10,000 rows for this browser demo; sparse viewport is a separate API.</p>`;
 else if(tab==='Appearance')c.innerHTML=`<div class="controls-grid">${color('background','Surface')}${color('foreground','Text')}${color('border','Border')}${color('accent','Selected')}${num('radius','Corner radius (px)',0,40)}${num('height','Popup height (px)',100,500)}${select('motion','Motion',['standard','slow','none','custom'])}</div><div class="btn-row" style="margin-top:12px"><button data-palette="site">Follow site</button><button data-palette="light">Light</button><button data-palette="dark">Dark</button><button data-palette="mono">Monochrome</button></div><p class="lab-note">Uses shared CSS tokens and built-in Core enter/exit animation names.</p>`;
 else if(tab==='Global')c.innerHTML='<label class="field">Global configuration (JSON)<textarea class="editor" data-key="globalConfig" spellcheck="false" maxlength="16000"></textarea></label><div class="btn-row" style="margin-top:9px"><button id="applyGlobal">Apply defaults &amp; remount</button></div><p class="lab-note">Calls resetSelectConfig() then configureSelect(). Explicit per-instance settings take precedence. Try { &quot;selection&quot;: { &quot;showRemoveButton&quot;: false } }.</p>';
 else c.innerHTML='<label class="field">Custom CSS<textarea class="editor" data-key="css" spellcheck="false" maxlength="16000"></textarea></label><div class="btn-row" style="margin-top:9px"><button id="applyCSS">Apply CSS</button><button id="copyCSS">Copy full CSS</button></div><label class="field" style="margin-top:14px">Shadow-scoped animation CSS<textarea class="editor" data-key="shadowCSS" spellcheck="false" maxlength="16000"></textarea></label><div class="btn-row" style="margin-top:9px"><button id="copyKeyframes">Copy keyframes</button><button id="loadKeyframes">Load sample</button></div><p class="lab-note">Custom motion injects keyframes into the open preview Shadow DOM. This is a playground-only technique; use the documented public styling API in production. No JavaScript, @import or external URLs.</p>';
 sync();
c.querySelectorAll('[data-palette]').forEach(button => {

    button.setAttribute(
        'aria-pressed',
        String(state.palette === button.dataset.palette)
    );

    button.onclick = () => {

        state.palette = button.dataset.palette;

        Object.assign(
            state,
            resolveAppearance({
                ...state,
                siteTheme:
                    document.documentElement.dataset.theme ||
                    'light'
            })
        );

        c.querySelectorAll('[data-palette]').forEach(b =>
            b.setAttribute(
                'aria-pressed',
                String(b === button)
            )
        );

        sync();
        update(true);
    };
});
if($('#applyCSS'))$('#applyCSS').onclick=()=>update(true);if($('#copyCSS'))$('#copyCSS').onclick=()=>copy(cssFor(state));if($('#applyGlobal'))$('#applyGlobal').onclick=()=>update();if($('#copyKeyframes'))$('#copyKeyframes').onclick=()=>copy((state.motion==='custom'?customKeyframes+'\n':'')+state.shadowCSS);if($('#loadKeyframes'))$('#loadKeyframes').onclick=()=>{state.motion='custom';state.shadowCSS=customKeyframes;sync();update(true);};}
 function output(){const out=exportKind==='css'?cssFor(state):exportKind==='config'?JSON.stringify(configFor(state),null,2):codeFor(state);$('#outputCode').textContent=out;return out;}
 function update(onlyStyle=false){output();const payload={...state,siteTheme:document.documentElement.dataset.theme};if(onlyStyle){post('styles',{settings:payload});return;}clearTimeout(timer);if(!ready)return;$('#runtimeBadge').textContent='Mounting';setStatus('Applying configuration…');$('#metricTime').textContent='—';$('#metricLoaded').textContent='—';$('#metricMounted').textContent='—';$('#metricSelected').textContent='—';timer=setTimeout(() =>
        post('mount',{
            settings:{
                ...state,
                siteTheme:
                    document.documentElement.dataset.theme ||
                    'light'
            }
        }),
        120
    );}
 function inputChanged(e){const input=e.target;const key=input.dataset.key;if(!key)return;if(['css','shadowCSS','globalConfig'].includes(key)){state[key]=input.value;output();return;}let v=input.type==='checkbox'?input.checked:input.type==='number'?Math.min(Number(input.max),Math.max(Number(input.min),Number(input.value)||0)):input.value;if(key==='scenario'){const framework=state.framework;state={...defaults,framework,scenario:v,...presets[v]};}else {
        state[key]=v;

        if (
            ['background','foreground','border','accent']
                .includes(key)
        ) {
            state.palette = 'custom';

            container
                .querySelectorAll('[data-palette]')
                .forEach(b =>
                    b.setAttribute('aria-pressed','false')
                );
        }
    }

    sync();update(styleKeys.has(key));}
 const liveInput=e=>{if(['css','shadowCSS','globalConfig'].includes(e.target.dataset.key)){state[e.target.dataset.key]=e.target.value;output();}};container.addEventListener('change',inputChanged);container.addEventListener('input',liveInput);
 container.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;container.querySelectorAll('[data-tab]').forEach(x=>x.setAttribute('aria-selected',String(x===b)));controls();});container.querySelectorAll('[data-export]').forEach(b=>b.onclick=()=>{exportKind=b.dataset.export;container.querySelectorAll('[data-export]').forEach(x=>x.setAttribute('aria-selected',String(x===b)));output();});container.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>post('action',{action:b.dataset.action}));
 $('#resetLab').onclick=()=>{state={...defaults,framework:state.framework};controls();sync();update();};$('#copyOutput').onclick=()=>copy(output());$('#clearEvents').onclick=()=>{events=[];$('#eventLog').textContent='No events yet.';};$('#downloadLab').onclick=()=>{const blob=new Blob([JSON.stringify({settings:state,config:configFor(state),css:cssFor(state),example:codeFor(state)},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='smilodon-playground.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Settings exported');};
 function message(e){if(e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.channel!=='smilodon-preview')return;const m=e.data;if(m.kind==='handshake'){ready=true;update();}if(m.kind==='ready'){$('#runtimeBadge').textContent='Live';setStatus(`Running actual ${m.framework} adapter/runtime. Mount time ${m.mountMs} ms on this browser.`);$('#metricTime').textContent=m.mountMs+' ms';}if(m.kind==='error'){$('#runtimeBadge').textContent='Unavailable / error';setStatus(m.message);}if(m.kind==='event'){let value=JSON.stringify(m.detail);if(value.length>1400)value=value.slice(0,1400)+'…';events.unshift(`${new Date().toLocaleTimeString()}  ${m.event}\n${value}`);events=events.slice(0,35);$('#eventLog').textContent=events.join('\n\n');}if(m.kind==='metrics'){$('#metricLoaded').textContent=m.loaded??'n/a';$('#metricMounted').textContent=m.mounted??'n/a';$('#metricSelected').textContent=JSON.stringify(m.selected);}}
 window.addEventListener('message',message);const themeListener = () => {

        state.siteTheme =
            document.documentElement.dataset.theme ||
            'light';

        sync();
        update(true);
    };window.addEventListener('docs-theme',themeListener);controls();sync();output();return()=>{clearTimeout(timer);window.removeEventListener('message',message);window.removeEventListener('docs-theme',themeListener);container.removeEventListener('change',inputChanged);container.removeEventListener('input',liveInput);};
}
