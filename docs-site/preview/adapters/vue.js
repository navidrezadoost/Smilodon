import {createApp,h} from 'vue';
import {Select} from '@smilodon/vue';
export function mountAdapter(target,props){const app=createApp({render:()=>h(Select,props)});app.mount(target);return()=>app.unmount();}
