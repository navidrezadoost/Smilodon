import {Select} from '@smilodon/svelte';
import {mount,unmount} from 'svelte';
export function mountAdapter(target,props){const component=mount(Select,{target,props});return()=>{unmount(component);};}
