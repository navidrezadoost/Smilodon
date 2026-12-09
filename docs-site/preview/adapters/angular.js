import '@angular/compiler';
import {createComponent,provideZonelessChangeDetection} from '@angular/core';
import {createApplication} from '@angular/platform-browser';
import {SmilodonSelectComponent} from '@smilodon/angular';
export async function mountAdapter(target,props){const app=await createApplication({providers:[provideZonelessChangeDetection()]});const host=document.createElement('smilodon-angular-select');target.append(host);const ref=createComponent(SmilodonSelectComponent,{hostElement:host,environmentInjector:app.injector});for(const key of ['items','groupedItems','multiple','searchable','disabled','required','placeholder','config'])if(key in props)ref.setInput(key,props[key]);app.attachView(ref.hostView);ref.changeDetectorRef.detectChanges();return()=>{app.detachView(ref.hostView);ref.destroy();app.destroy();host.remove();};}
