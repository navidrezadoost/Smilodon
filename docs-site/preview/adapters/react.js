import React from 'react';
import {createRoot} from 'react-dom/client';
import {Select} from '@smilodon/react';
export function mountAdapter(target,props){const root=createRoot(target);root.render(React.createElement(Select,props));return()=>root.unmount();}
