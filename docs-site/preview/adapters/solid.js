import {render} from 'solid-js/web';
import {createComponent} from 'solid-js';
import {Select} from '@smilodon/solid';
export function mountAdapter(target,props){return render(()=>createComponent(Select,props),target);}
