import {PROGRAMS,validate} from './protocol.js';
export const STORAGE_KEY='skycook-presets-v1';
export function normalizePreset(p){
 if(!p||typeof p.id!=='string'||!p.id||typeof p.name!=='string'||!p.name.trim()||p.name.trim().length>80)throw Error('Укажите название (1–80 символов)');
 const result={id:p.id,name:p.name.trim(),program:p.program,temp:p.temp,minutes:p.minutes,keepWarm:p.keepWarm};
 validate(result);return result;
}
export function loadLibrary(raw){
 if(raw==null)return {favorites:[],presets:[]};
 const data=JSON.parse(raw);
 if(!data||!Array.isArray(data.favorites)||!Array.isArray(data.presets))throw Error('Неизвестный формат сохранённых программ');
 const favorites=[...new Set(data.favorites.filter(id=>Number.isInteger(id)&&PROGRAMS[id]))];
 const presets=data.presets.map(normalizePreset);
 if(new Set(presets.map(p=>p.id)).size!==presets.length)throw Error('Повторяющиеся идентификаторы');
 return {favorites,presets};
}
export function savePreset(library,p){
 const item=normalizePreset(p);
 const exists=library.presets.some(x=>x.id===item.id);
 return {...library,presets:exists?library.presets.map(x=>x.id===item.id?item:x):[...library.presets,item]};
}
export function toggleFavorite(library,id){
 if(!Number.isInteger(id)||!PROGRAMS[id])throw Error('Неизвестная программа');
 return {...library,favorites:library.favorites.includes(id)?library.favorites.filter(x=>x!==id):[...library.favorites,id]};
}
