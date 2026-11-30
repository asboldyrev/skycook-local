import {active,deviceFault,PROGRAMS,REHEAT_PROGRAM,validate} from './protocol.js';
export const HISTORY_KEY='skycook-history-v1';
export const RESULTS={running:'В процессе',cancelled:'Отменено из приложения',likely:'Вероятно завершено по таймеру',unknown:'Результат неизвестен',error:'Ошибка прибора'};
export function loadHistory(raw,now=Date.now()){
 if(raw==null)return [];
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=='string'||!Object.hasOwn(RESULTS,r.result)||!Array.isArray(r.changes)||!Number.isFinite(r.startedAt)))throw Error('Некорректная история');
 return rows.map(r=>r.result==='running'?finish(r,'unknown',now):r);
}
export function begin(s,{id,now=Date.now(),demo=false,name,settings=null,observed=false}={}){
 if(!active(s)||deviceFault(s))return null;
 return {id,startedAt:now,endedAt:null,demo,observed,program:s.program,name:name||PROGRAMS[s.program]?.name||(s.program===REHEAT_PROGRAM?'Разогрев':'Неизвестная программа'),settings,delay:s.mode===2?s.timer:null,initial:{temp:s.temp,minutes:s.program>=10?null:s.minutes,keepWarm:s.keepWarm},last:{mode:s.mode,minutes:s.minutes,temp:s.temp,keepWarm:s.keepWarm},changes:[],result:'running'};
}
export function finish(r,result,now=Date.now(),error=null){return {...r,result,endedAt:now,error};}
export function observe(r,s,now=Date.now(),cancelled=false){
 if(!r||r.result!=='running')return r;
 if(!s)return finish(r,'unknown',now);
 const fault=deviceFault(s);if(fault)return finish(r,'error',now,fault.code);
 if(cancelled)return finish(r,'cancelled',now);
 if(!active(s))return finish(r,r.program<10&&r.last.mode===5&&r.last.minutes<=1?'likely':'unknown',now);
 if(s.program!==r.program)return finish(r,'unknown',now);
 const changes=[...r.changes];
 for(const key of ['temp','keepWarm'])if(s[key]!==r.last[key]&&s.mode!==6)changes.push({at:now,key,value:s[key]});
 if(s.mode===6&&r.last.mode===5&&r.program<10)return finish({...r,changes},'likely',now);
 return {...r,changes,last:{mode:s.mode,minutes:s.minutes,temp:s.temp,keepWarm:s.keepWarm}};
}
export function recordTime(r,minutes,now=Date.now()){return r?.result==='running'?{...r,changes:[...r.changes,{at:now,key:'minutes',value:minutes}]}:r;}
export function repeatSettings(r){try{validate(r.settings);return {...r.settings};}catch{return null;}}
