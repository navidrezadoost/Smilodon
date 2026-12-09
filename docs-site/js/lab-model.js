export const frameworks=[['core','Core / Web Component'],['vanilla','Vanilla JS'],['react','React'],['vue','Vue 3'],['angular','Angular'],['svelte','Svelte 5'],['solid','SolidJS'],['react-native','React Native Web']];
export const defaults={framework:'core',scenario:'local',mode:'single',size:50,searchable:true,clearable:true,disabled:false,required:false,rtl:false,chunk:false,disabledItems:true,closeOnSelect:true,allowDeselect:true,selectedFirst:false,scrollTo:'preserve',chips:'wrap',dragScroll:false,placement:'bottom',maxSelections:0,pageSize:25,delay:350,fail:false,rich:false,placeholder:'Choose a product…',palette:'site',background:'#ffffff',foreground:'#17202e',border:'#cdd5df',accent:'#145c58',radius:8,height:300,motion:'standard',globalConfig:'{}',shadowCSS:'',css:'/* Applied to the isolated preview.\n   Try a CSS token or ::part() selector. */\n'};
export const presets={local:{size:50,mode:'single',searchable:true},multiple:{size:50,mode:'multi',closeOnSelect:false,chips:'horizontal',dragScroll:true},grouped:{size:50,mode:'multi',closeOnSelect:false},large:{size:2000,chunk:true,searchable:true},remote:{size:500,searchable:true,pageSize:25},legacy:{size:300,pageSize:25},empty:{size:0},error:{size:25,required:true},rich:{size:30,rich:true}};
export function itemsFor(s){const labels=['Atlas','Boreal','Cobalt','Delta','Ember','Fjord','Glacier','Harbor','Ion','Jade','Kestrel','Lumen','Meridian','Nova','Orbit','Pioneer','Quartz','Raven','Summit','Terra'];return Array.from({length:Number(s.size)},(_,i)=>({value:`p-${i+1}`,label:`${labels[i%labels.length]} ${String(i+1).padStart(3,'0')}`,disabled:s.disabledItems&&(i+1)%11===0,category:['Hardware','Software','Services'][i%3],sku:`SKU-${1000+i}`}));}
export function groupsFor(items){return ['Hardware','Software','Services'].map(label=>({label,options:items.filter(i=>i.category===label)}));}
export function configFor(s){const c={searchable:s.searchable,placeholder:s.placeholder,enabled:!s.disabled,virtualize:s.chunk,direction:s.rtl?'rtl':'ltr',dropdownPlacement:{mode:s.placement},selection:{mode:s.mode,closeOnSelect:s.closeOnSelect,allowDeselect:s.allowDeselect,maxSelections:Number(s.maxSelections),showSelectedIndicator:true},multiSelectDisplay:{mode:s.chips,maxHeight:'100px',dragScroll:s.dragScroll},selectedOptions:{placement:s.selectedFirst?'selected-first':'original',groupedPlacement:'within-group'},scrollToSelected:{enabled:s.scrollTo!=='preserve',onOpen:s.scrollTo,multiSelectTarget:'last'},clearControl:{enabled:s.clearable,clearSelection:true,clearSearch:true},tracking:{enabled:true,events:true,styling:false,limitations:true,emitDiagnostics:true,maxEntries:100},infiniteScroll:{enabled:['remote','legacy'].includes(s.scenario),pageSize:Number(s.pageSize)},busyBucket:{enabled:true}};if(s.scenario==='remote')c.dataLoading={protocol:'acknowledged',searchMode:'remote',paginationMode:'page',fetchLimit:Number(s.pageSize)};return c;}

// SMILODON_THEME_V3

export const appearancePalettes = {
    light: {
        background: '#ffffff',
        foreground: '#17202e',
        border: '#cdd5df',
        accent: '#145c58'
    },

    dark: {
        background: '#202630',
        foreground: '#edf2f7',
        border: '#455160',
        accent: '#145c58'
    },

    mono: {
        background: '#ffffff',
        foreground: '#161616',
        border: '#b5b5b5',
        accent: '#252525'
    }
};

export function resolveAppearance(s) {

    const siteTheme =
        s.siteTheme === 'dark'
            ? 'dark'
            : 'light';

    const palette = s.palette || 'site';

    if (palette === 'custom') {
        return { ...s };
    }

    return {
        ...s,
        ...appearancePalettes[
            palette === 'site'
                ? siteTheme
                : palette
        ]
    };
}

export function cssFor(settings) {

    const s = resolveAppearance(settings);

    const dark =
        s.palette === 'dark' ||
        (
            s.palette === 'site' &&
            s.siteTheme === 'dark'
        ) ||
        (
            s.palette === 'custom' &&
            s.siteTheme === 'dark'
        );

    const muted = dark
        ? '#a4afbd'
        : '#64748b';

    const disabledBackground = dark
        ? '#29313b'
        : '#edf0f4';

    const disabledForeground = dark
        ? '#9aa7b6'
        : '#64748b';

    const disabledBorder = dark
        ? '#3d4755'
        : '#d8dee6';

    const hover = dark
        ? '#303b47'
        : '#e9f4f1';

    const badge = dark
        ? '#30473f'
        : '#dceee9';

    const badgeText = dark
        ? '#cce9df'
        : '#145c58';

    const enter =
        s.motion === 'custom'
            ? 'labEnter 260ms ease-out forwards'
            : s.motion === 'none'
                ? 'none'
                : s.motion === 'slow'
                    ? 'dropdownEnter 380ms cubic-bezier(.2,.8,.2,1) forwards'
                    : 'dropdownEnter 200ms cubic-bezier(.2,.8,.2,1) forwards';

    const exit =
        s.motion === 'custom'
            ? 'labExit 180ms ease-in forwards'
            : s.motion === 'none'
                ? 'none'
                : 'dropdownExit ' +
                    (
                        s.motion === 'slow'
                            ? '300ms'
                            : '160ms'
                    ) +
                    ' ease-in forwards';

    return `
enhanced-select {

    color-scheme: ${dark ? 'dark' : 'light'};

    /* Shared surfaces */

    --select-surface: ${s.background};
    --select-surface-elevated: ${hover};
    --select-text: ${s.foreground};
    --select-text-muted: ${muted};
    --select-text-placeholder: ${muted};
    --select-border: ${s.border};

    /* Main control */

    --select-input-bg: ${s.background};
    --select-input-color: ${s.foreground};
    --select-input-placeholder-color: ${muted};
    --select-input-border: 1.5px solid ${s.border};
    --select-input-border-radius: ${s.radius}px;
    --select-input-hover-border: ${s.accent};
    --select-input-hover-shadow: none;

    /* Dropdown */

    --select-dropdown-bg: ${s.background};
    --select-dropdown-border: ${s.border};
    --select-dropdown-border-width: 1px;
    --select-dropdown-border-style: solid;
    --select-dropdown-border-radius: ${s.radius}px;
    --select-dropdown-max-height: ${s.height}px;

    /* Option states */

    --select-option-bg: transparent;
    --select-option-color: ${s.foreground};
    --select-option-hover-bg: ${hover};
    --select-option-hover-color: ${s.foreground};

    --select-option-active-bg: ${hover};
    --select-option-active-color: ${s.foreground};

    --select-option-selected-bg: ${s.accent};
    --select-option-selected-color: #ffffff;

    --select-option-selected-hover-bg: ${s.accent};
    --select-option-selected-hover-color: #ffffff;

    --select-option-selected-active-bg: ${s.accent};
    --select-option-selected-active-color: #ffffff;

    /* Disabled control */

    --select-disabled-bg: ${disabledBackground};
    --select-input-disabled-opacity: 1;
    --select-button-disabled-opacity: .65;

    /* Disabled options */

    --select-option-disabled-bg: ${disabledBackground};
    --select-option-disabled-color: ${disabledForeground};
    --select-option-disabled-opacity: 1;
    --select-option-disabled-cursor: not-allowed;

    /* Arrow and clear action */

    --select-arrow-color: ${muted};
    --select-arrow-hover-color: ${s.foreground};
    --select-arrow-bg: transparent;
    --select-arrow-hover-bg: ${hover};

    --select-separator-bg: ${s.border};
    --select-clear-button-color: ${muted};

    /* Selected chips */

    --select-badge-bg: ${badge};
    --select-badge-color: ${badgeText};
    --select-badge-hover-bg: ${hover};
    --select-badge-hover-color: ${s.foreground};
    --select-badge-remove-icon-color: ${badgeText};

    /* Groups and empty state */

    --select-group-header-bg: ${s.background};
    --select-group-header-color: ${muted};
    --select-empty-color: ${muted};

    /* Core dark-mode mappings */

    --select-dark-bg: ${s.background};
    --select-dark-text: ${s.foreground};
    --select-dark-border: ${s.border};

    --select-dark-dropdown-bg: ${s.background};

    --select-dark-option-bg: transparent;
    --select-dark-option-color: ${s.foreground};
    --select-dark-option-hover-bg: ${hover};
    --select-dark-option-hover-color: ${s.foreground};

    --select-dark-option-selected-bg: ${s.accent};
    --select-dark-option-selected-color: #ffffff;
    --select-dark-option-selected-hover-bg: ${s.accent};
    --select-dark-option-selected-hover-color: #ffffff;

    --select-dark-arrow-color: ${muted};
    --select-dark-arrow-hover-color: ${s.foreground};
    --select-dark-arrow-bg: transparent;
    --select-dark-arrow-hover-bg: ${hover};

    --select-dark-separator-bg: ${s.border};

    --select-dark-badge-bg: ${badge};
    --select-dark-badge-color: ${badgeText};

    --select-group-header-dark-bg: ${s.background};
    --select-group-header-dark-color: ${muted};
    --select-dark-empty-color: ${muted};

    /* Animation */

    --select-dropdown-animation: ${enter};
    --select-dropdown-exit-animation: ${exit};
}

/* Whole-control disabled appearance */

enhanced-select[data-lab-disabled="true"]::part(button) {
    background: ${disabledBackground};
    border-color: ${disabledBorder};
    box-shadow: none;
    cursor: not-allowed;
}

enhanced-select[data-lab-disabled="true"]::part(input) {
    background: transparent;
    color: ${disabledForeground};
    opacity: 1;
    cursor: not-allowed;
    -webkit-text-fill-color: ${disabledForeground};
}

enhanced-select[data-lab-disabled="true"]::part(input)::placeholder {
    color: ${disabledForeground};
    opacity: 1;
}

enhanced-select[data-lab-disabled="true"]::part(button):hover {
    background: ${disabledBackground};
    border-color: ${disabledBorder};
    box-shadow: none;
}

@media (prefers-reduced-motion: reduce) {
    enhanced-select {
        --select-dropdown-animation: none;
        --select-dropdown-exit-animation: none;
    }
}

/* User overrides remain last */

${s.css || ''}
`;
}

export const customKeyframes = '@keyframes labEnter { from { opacity: 0; transform: translateY(-7px) scale(.99); } to { opacity: 1; transform: translateY(0) scale(1); } }\n@keyframes labExit { from { opacity: 1; transform: translateY(0); } to { opacity: 0; transform: translateY(-5px); } }';
export function adapterProps(s,items,config){const grouped=s.scenario==='grouped';return {...(grouped?{groupedItems:s.framework==='vanilla'?groupsFor(items).map(g=>({group:g.label,items:g.options})):groupsFor(items)}:{items}),multiple:s.mode==='multi',searchable:s.searchable,disabled:s.disabled,required:s.required,placeholder:s.placeholder,clearable:s.clearable,virtualized:s.chunk,config};}
const json=x=>JSON.stringify(x,null,2);
export function codeFor(s){const all=itemsFor(s),items=all.slice(0,['remote','legacy'].includes(s.scenario)?Number(s.pageSize):all.length);const c=configFor(s),f=s.framework;const data=`const labels = ['Atlas', 'Boreal', 'Cobalt', 'Delta', 'Ember', 'Fjord', 'Glacier', 'Harbor', 'Ion', 'Jade', 'Kestrel', 'Lumen', 'Meridian', 'Nova', 'Orbit', 'Pioneer', 'Quartz', 'Raven', 'Summit', 'Terra'];\nconst allItems = Array.from({ length: ${s.size} }, (_, i) => ({\n  value: 'p-' + (i + 1),\n  label: labels[i % labels.length] + ' ' + String(i + 1).padStart(3, '0'),\n  disabled: ${s.disabledItems} && (i + 1) % 11 === 0,\n  category: ['Hardware', 'Software', 'Services'][i % 3],\n  sku: 'SKU-' + (1000 + i)\n}));\nconst items = ${['remote','legacy'].includes(s.scenario)?'allItems.slice(0, '+s.pageSize+')':'allItems'};\nconst config = ${json(c)};\n`;
 const group=s.scenario==='grouped';const groupLine=group?`const groupedItems = ['Hardware', 'Software', 'Services'].map(label => ({ label, options: items.filter(item => item.category === label) }));\n`:'';const base=`${data}${groupLine}${s.rich?`function renderRich(item) {\n  const row = document.createElement('div');\n  row.style.padding = '4px 0';\n  const label = document.createElement('strong');\n  label.textContent = item.label;\n  const meta = document.createElement('small');\n  meta.style.display = 'block';\n  meta.textContent = item.category + ' · ' + item.sku;\n  row.append(label, meta);\n  return row;\n}\n`:''}`;const props=`const props = { ${group?(f==='vanilla'?'groupedItems: groupedItems.map(g => ({ group: g.label, items: g.options }))':'groupedItems'):'items'}, multiple: ${s.mode==='multi'}, searchable: ${s.searchable}, clearable: ${s.clearable}, disabled: ${s.disabled}, required: ${s.required}, config${s.rich&&['react','vue','solid','svelte'].includes(f)?', optionRenderer: renderRich':''} };\n`;
 let code='';if(f==='core')code=`import '@smilodon/core';\n${base}await customElements.whenDefined('enhanced-select');\nconst select = document.createElement('enhanced-select');\ndocument.querySelector('#app').append(select);\nselect.updateConfig(config);\nselect.${group?'setGroupedItems(groupedItems)':'setItems(items)'};\nselect.setRequired(${s.required});${s.rich?'\nselect.optionRenderer = renderRich;':''}\nselect.addEventListener('change', event => console.log(event.detail.selectedValues));`;
 else if(f==='vanilla')code=`import { createSelect } from '@smilodon/vanilla';\n${base}${props}const select = createSelect({ ...props, onChange: value => console.log(value) });\ndocument.querySelector('#app').append(select);${s.rich?'\nselect.optionRenderer = renderRich;':''}`;
 else if(f==='react'||f==='react-native')code=`import React from 'react';\nimport { Select } from '@smilodon/${f}';\n${base}${props}export default function Example() {\n  return <Select {...props} onChange={value => console.log(value)} />;\n}`;
 else if(f==='vue')code=`<script setup>\nimport { Select } from '@smilodon/vue';\n${base}${props}</script>\n<template>\n  <Select v-bind="props" @update:model-value="value => console.log(value)" />\n</template>`;
 else if(f==='solid')code=`import { Select } from '@smilodon/solid';\n${base}${props}export default function Example() {\n  return <Select {...props} onChange={value => console.log(value)} />;\n}`;
 else if(f==='svelte')code=`<script>\nimport { Select } from '@smilodon/svelte';\n${base}${props}</script>\n<Select {...props} on:change={event => console.log(event.detail.value)} />`;
 else if(f==='angular')code=`import { Component } from '@angular/core';\nimport { SmilodonSelectComponent } from '@smilodon/angular';\n${base}@Component({\n  selector: 'app-example',\n  standalone: true,\n  imports: [SmilodonSelectComponent],\n  template: \`<smilodon-angular-select [${group?'groupedItems':'items'}]="data" [multiple]="${s.mode==='multi'}" [searchable]="${s.searchable}" [disabled]="${s.disabled}" [required]="${s.required}" [config]="config" (change)="onChange($event)" />\`\n})\nexport class Example {\n  data = ${group?'groupedItems':'items'};\n  config = config;\n  onChange(event: unknown) { console.log(event); }\n}`;
 if(s.scenario==='remote')code+=`

// Host-side request completion example (Core and React only).
async function completeRequest(select, request) {
  if (!request) return;
  await new Promise(resolve => setTimeout(resolve, ${s.delay}));
  const filtered = allItems.filter(item => item.label.toLowerCase().includes(request.query.toLowerCase()));
  const start = (request.position.page - 1) * request.fetchLimit;
  const pageItems = filtered.slice(start, start + request.fetchLimit);
  const hasMore = start + request.fetchLimit < filtered.length;
  const id = { requestId: request.requestId, queryGeneration: request.queryGeneration };
  const result = select.completeDataRequest(${s.fail}?{ ...id, status: 'failed', error: { message: 'Simulated failure', retryable: true } }:hasMore?{ ...id, status: 'succeeded', items: pageItems, hasMore: true }:{ ...id, status: 'exhausted', items: pageItems, hasMore: false });
  console.log(result);
}
${f==='core'?"for (const name of ['search', 'loadMore']) {\n  select.addEventListener(name, event => completeRequest(select, event.detail.request));\n}":f==='react'?"// Wire in your React component: useRef(null), ref={ref},\n// onSearch={(q, results, count, req) => completeRequest(ref.current, req)}\n// onLoadMore={(page, req) => completeRequest(ref.current, req)}":"// Unsupported acknowledged integration in this lab: choose Core or React."}
`;
 if(s.scenario==='legacy')code+='\n\n// Implement onLoadMore in your host: append the next page, then replace\n// items with the accumulated list. Do not mix with acknowledged protocol.\n';
 if(s.rich)code+='\n\n// Rich rendering: see the selected adapter renderer contract in its manual.\n';return code+'\n';}
