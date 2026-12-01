<script setup>
import {ref,computed,onUnmounted,onMounted,watch} from 'vue';
import AppIcon from './AppIcon.vue';
import {Capacitor,registerPlugin} from '@capacitor/core';
const AndroidNavigation=registerPlugin('CookerNative');
import {NativeTransport} from './ble.js';
import {DemoTransport} from './demo.js';
import {STORAGE_KEY,loadLibrary,savePreset,toggleFavorite} from './presets.js';
import {Session} from './session.js';
import {PROGRAMS,STATES,idle,active,keyBytes,validate,matches,CMD,canChangeTemperature,validateLiveTemperature,validateLiveTime,cookingTimer,isReheating,canChangeWarming,delayAllowed,validateDelay,nextClockTarget,delayUntil,deviceFault,localClock,intervalMinutes} from './protocol.js';
const deviceList=ref([]), scanning=ref(false), busy=ref(false), connected=ref(false), demo=ref(false), status=ref(null), err=ref(''), notice=ref(''), version=ref(''), name=ref(''), logs=ref([]), lastRead=ref(''), armed=ref(false), advanced=ref(false), selected=ref(7), minutes=ref(60), temp=ref(100), warm=ref(false), deviceKey=ref(localStorage.getItem('r4s-key')||'ffffffffffffffff');
let session, transport, scanTimer, pollTimer, noticeTimer, generation=0, backgroundRead=null;
let recoveryNoticePending=false;
const restoredNotice='Связь восстановлена';
function clearNoticeTimer(){clearTimeout(noticeTimer);}
function showNotice(message,persistent=false){clearNoticeTimer();notice.value=message;if(!persistent){noticeTimer=setTimeout(()=>{if(notice.value===message)notice.value='';},5000);}}
watch(notice,()=>clearNoticeTimer(),{flush:'sync'});
const native=Capacitor.isNativePlatform();
const copyFeedback=ref('');
const reconnecting=ref(false), autoReconnect=ref(localStorage.getItem('skycook-reconnect')!=='false');
watch(autoReconnect,v=>{localStorage.setItem('skycook-reconnect',String(v));transport?.settings?.(eventNotifications.value,v).catch(fail);});
const eventNotifications=ref(localStorage.getItem('skycook-events')!=='false');
watch(eventNotifications,v=>{localStorage.setItem('skycook-events',String(v));transport?.settings?.(v,autoReconnect.value).catch(fail);});
function visible(){if(!document.hidden&&connected.value){status.value=null;armed.value=false;refresh(true);}}
onMounted(()=>document.addEventListener('visibilitychange',visible));
onUnmounted(()=>document.removeEventListener('visibilitychange',visible));
async function copyLogs(){const snapshot=logs.value.join('\n');if(!snapshot)return;try{if(!navigator.clipboard?.writeText)throw Error('Clipboard API unavailable');await navigator.clipboard.writeText(snapshot);copyFeedback.value='Журнал скопирован';return;}catch{}const field=document.createElement('textarea');field.value=snapshot;field.setAttribute('readonly','');field.style.cssText='position:fixed;left:0;top:0;opacity:0;pointer-events:none';document.body.appendChild(field);try{field.select();field.setSelectionRange(0,snapshot.length);copyFeedback.value=document.execCommand('copy')?'Журнал скопирован':'Не удалось скопировать журнал';}catch{copyFeedback.value='Не удалось скопировать журнал';}finally{field.remove();}}
watch(temp,v=>{if(v<80)warm.value=false;});
const liveTemp=ref(null), liveTime=ref(null), liveProgram=ref(null);
const library=ref({favorites:[],presets:[]}), libraryError=ref(''), presetName=ref(''), presetId=ref(null);
try{library.value=loadLibrary(localStorage.getItem(STORAGE_KEY));}catch(e){libraryError.value='Не удалось прочитать сохранённые программы. Данные не перезаписаны.';}
function persistLibrary(next){if(libraryError.value)return false;try{localStorage.setItem(STORAGE_KEY,JSON.stringify(next));library.value=next;return true;}catch(e){fail(Error('Не удалось сохранить программы'));return false;}}
function favorite(id){try{persistLibrary(toggleFavorite(library.value,id));}catch(e){fail(e);}}
function openPreset(p){choose(PROGRAMS[p.program]);minutes.value=p.minutes;temp.value=p.temp;warm.value=p.keepWarm;presetName.value=p.name;presetId.value=p.id;go('program');}
function saveCurrentPreset(asNew=false){if(!valid.value||busy.value)return;try{const id=!asNew&&presetId.value?presetId.value:(globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));const next=savePreset(library.value,{...draft.value,id,name:presetName.value});if(persistLibrary(next)){presetId.value=id;presetName.value=presetName.value.trim();showNotice('Предустановка сохранена.');}}catch(e){fail(e);}}
function removePreset(p){if(persistLibrary({...library.value,presets:library.value.presets.filter(x=>x.id!==p.id)})){if(presetId.value===p.id){presetId.value=null;presetName.value='';}showNotice('Предустановка удалена.');}}
function openStandard(p){selectProgram(p);}
const theme=ref(localStorage.getItem('skycook-theme')||'system');
watch(theme,v=>localStorage.setItem('skycook-theme',v));
const search=ref('');
const filteredPrograms=computed(()=>PROGRAMS.filter(p=>p.name.toLowerCase().includes(search.value.trim().toLowerCase())));
const confirmation=ref(null);
let confirmResolve=null;
function askConfirm(message){if(confirmResolve)return Promise.resolve(false);return new Promise(resolve=>{confirmResolve=resolve;confirmation.value=message;});}
function settleConfirm(value){const resolve=confirmResolve;confirmResolve=null;confirmation.value=null;resolve?.(value);}
const screen=ref('home'), build=import.meta.env.VITE_BUILD_SHA||'local';
const remembered=ref(null), autoConnect=ref(localStorage.getItem('r4s-auto')==='true');
try{remembered.value=JSON.parse(localStorage.getItem('r4s-device')||'null');}catch{}
watch(autoConnect,v=>localStorage.setItem('r4s-auto',String(v)));
const duration=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const icons=['flame','grain','multi','plov','steam','oven','pot','soup','milk','yogurt','bolt'];
const shortTime=n=>n>=60?Math.floor(n/60)+' ч'+(n%60?' '+n%60+' мин':''):n+' мин';
const programSubtitle=p=>p.id===10?'Автоматическая программа':p.temp+' °C · '+shortTime(p.minutes);
const presetSubtitle=p=>PROGRAMS[p.program].name+' · '+p.temp+' °C · '+shortTime(p.minutes);
const dialIcon=computed(()=>!connected.value?'wifi':fault.value?'alert':!status.value?'question':status.value.mode===3?'flame':status.value.mode===6?'warm':active(status.value)?'steam':'pot');
const parentScreen=computed(()=>({program:'catalog',connection:'settings',favorites:'settings',about:'settings',diagnostics:'settings',developer:'diagnostics',errorDetails:'home',delay:'program',master:'home'})[screen.value]||'home');
const sheetTitle=computed(()=>({catalog:'Программы',program:program.value.name,settings:'Настройки',connection:'Подключение',favorites:'Избранное',about:'О приложении',diagnostics:'Диагностика Bluetooth',developer:'Для разработчиков',errorDetails:'Подробности ошибки',delay:'Отложенный старт',master:'Мастершеф Лайт'})[screen.value]);
function closeSheet(){if(!confirmation.value)go('home');}
function goBack(){if(screen.value==='delay'){screen.value='program';return;}go(parentScreen.value);}
function setMinutes(v){minutes.value=Math.min(program.value.max,Math.max(program.value.min,Math.round(v/program.value.step)*program.value.step));disarm();}
function openMaster(){if(liveEditable.value){go('master');openLiveTemperature();if(timeEditable.value)openLiveTime();}}
function openDelay(){if(delayMode.value==='off')setDelayMode('interval');screen.value='delay';}
function exitDemo(){if(demo.value)disconnect();else if(!connected.value&&!reconnecting.value)connect({name:'Виртуальная мультиварка'},true);}
function handleBack(){if(confirmation.value){settleConfirm(false);return;}if(screen.value!=='home'){goBack();return;}if(native)AndroidNavigation.backgroundApp().catch(fail);}
function escapeAction(e){if(e.key==='Escape'){e.preventDefault();handleBack();}}
let backListener;
let disposed=false;
onMounted(async()=>{if(native){try{const listener=await AndroidNavigation.addListener('systemBack',handleBack);if(disposed)await listener.remove();else backListener=listener;}catch(e){fail(e);}}});
onUnmounted(()=>{disposed=true;backListener?.remove();});
onMounted(()=>document.addEventListener('keydown',escapeAction));onUnmounted(()=>document.removeEventListener('keydown',escapeAction));
function go(to){settleConfirm(false);search.value='';liveTemp.value=null;liveTime.value=null;liveProgram.value=null;screen.value=to;err.value='';notice.value='';document.querySelector('.sheet-body')?.scrollTo(0,0);}
function selectProgram(p){if(busy.value)return;choose(p);go('program');}
function forget(){remembered.value=null;localStorage.removeItem('r4s-device');}
onMounted(()=>{if(native&&autoConnect.value&&remembered.value?.id)connect(remembered.value);});
const delayMode=ref('off'),delayInterval=ref('00:05'),delayClock=ref(localClock());
function setDelayMode(mode){if(mode==='clock'&&delayMode.value!=='clock')delayClock.value=localClock();delayMode.value=mode;}
const delayValid=computed(()=>{try{if(delayMode.value==='off')return true;if(delayMode.value==='clock')validateDelay(selected.value,delayUntil(nextClockTarget(delayClock.value)));else validateDelay(selected.value,intervalMinutes(delayInterval.value));return true;}catch{return false;}});
const program=computed(()=>PROGRAMS[selected.value]);
const draft=computed(()=>({program:selected.value,minutes:minutes.value,temp:temp.value,keepWarm:warm.value}));
const valid=computed(()=>{try{validate(draft.value);return true;}catch{return false;}});
const draftEditable=computed(()=>!busy.value);
const editable=computed(()=>connected.value&&!busy.value&&idle(status.value));
const canStart=computed(()=>editable.value&&armed.value&&valid.value&&matches(status.value,draft.value));
const displayedTimer=computed(()=>cookingTimer(status.value));
const fault=computed(()=>deviceFault(status.value));
const faultClass=computed(()=>({1:'Проверьте условия работы',2:'Нужен сервис',3:'Дайте прибору остыть',4:'Проверьте содержимое чаши'})[fault.value?.code]||'Неизвестная ошибка');
const faultNext=computed(()=>({1:'Проверьте допустимую температуру окружающей среды. Если ошибка сохраняется, обратитесь в сервис.',2:'Не запускайте прибор повторно до проверки в сервисе.',3:'Не открывайте горячую крышку и не касайтесь горячих поверхностей. После полного остывания проверьте состояние.',4:'После остывания проверьте наличие чаши и продуктов. Не запускайте прибор пустым.'})[fault.value?.code]||'Сообщите код ошибки сервисному специалисту.');
const savedPreset=computed(()=>library.value.presets.find(p=>p.id===presetId.value));
const dialTone=computed(()=>!connected.value?'grey':!status.value?'amber':fault.value?'ruby':status.value.mode===2?'violet':isReheating(status.value)||status.value.mode===6?'amber':active(status.value)?'ember':'grey');
const dialTitle=computed(()=>!connected.value?(reconnecting.value?'Восстановление связи':'Нет связи'):!status.value?'Не подтверждено':fault.value?'Ошибка':status.value.program===10&&active(status.value)?'Готовится':status.value.mode===5?'Готовится':status.value.mode===2?'Отложено':title.value);
const dialActive=computed(()=>!!(connected.value&&status.value&&!fault.value&&active(status.value)));
const dialTimer=computed(()=>connected.value&&!fault.value&&status.value?.program!==10&&status.value?.mode!==3?displayedTimer.value:null);
const title=computed(()=>status.value?(isReheating(status.value)?'Разогрев':STATES[status.value.mode]):'Нет данных');
function log(message){logs.value=[...logs.value,`${new Date().toLocaleTimeString()} ${message}`].slice(-1000);}
function fail(e){err.value=e?.message||String(e);log(`Ошибка: ${err.value}`);}
function disarm(){armed.value=false;notice.value='';}
function choose(p){presetId.value=null;presetName.value='';delayMode.value='off';selected.value=p.id;minutes.value=p.minutes;temp.value=p.temp;warm.value=false;disarm();}
function update(s){if(screen.value==='master'&&!canChangeTemperature(s))screen.value='home';if(screen.value==='errorDetails'&&!deviceFault(s))screen.value='home';if(!canChangeTemperature(s)||s.program!==liveProgram.value){liveTemp.value=null;liveTime.value=null;liveProgram.value=null;}status.value=s;if(recoveryNoticePending){recoveryNoticePending=false;err.value='';showNotice(restoredNotice);}lastRead.value=new Date().toLocaleTimeString();if(!matches(s,draft.value))armed.value=false;}
function lost(retrying=false){if(screen.value==='master'||screen.value==='errorDetails')screen.value='home';settleConfirm(false);clearNoticeTimer();recoveryNoticePending=false;reconnecting.value=!!retrying;liveTemp.value=null;liveTime.value=null;liveProgram.value=null;generation++;session?.close();session=null;connected.value=false;status.value=null;armed.value=false;clearInterval(pollTimer);lastRead.value='';notice.value='Связь потеряна. Приготовление может продолжаться — проверьте прибор.';}
async function disconnect(){const t=transport;lost();transport=null;demo.value=false;version.value='';name.value='';try{await t?.disconnect();}catch(e){fail(e);}}
async function stopScan(){clearTimeout(scanTimer);if(scanning.value){scanning.value=false;try{await NativeTransport.stopScan();}catch(e){fail(e);}}}
async function scan(){err.value='';notice.value='';if(!native){err.value='Для реального BLE установите Android-приложение. В браузере доступна демонстрация.';return;}if(busy.value||connected.value||scanning.value||reconnecting.value)return;busy.value=true;deviceList.value=[];try{await NativeTransport.initialize();scanning.value=true;await NativeTransport.scan(d=>{if(!scanning.value)return;const i=deviceList.value.findIndex(x=>x.id===d.id);if(i>=0)deviceList.value[i]=d;else deviceList.value.push(d);});scanTimer=setTimeout(stopScan,15000);}catch(e){await stopScan();fail(e);}finally{busy.value=false;}}
async function connect(d,isDemo=false){if(busy.value||connected.value||reconnecting.value)return;busy.value=true;err.value='';notice.value='';try{await transport?.disconnect();await stopScan();if(!isDemo)await NativeTransport.initialize();const key=keyBytes(deviceKey.value);const token=++generation;const t=isDemo?new DemoTransport():new NativeTransport(d.id);transport=t;const s=new Session(t,log);session=s;await t.connect(bytes=>{if(transport===t)session?.receive(bytes);},retrying=>{if(transport===t)lost(retrying);},()=>{if(transport!==t)return;reconnecting.value=false;session=new Session(t,log);connected.value=true;recoveryNoticePending=true;notice.value='Связь восстановлена. Получение состояния…';clearInterval(pollTimer);pollTimer=setInterval(()=>{if(connected.value&&!busy.value&&!backgroundRead&&!document.hidden)refresh(true);},4000);refresh(true);});await t.lease?.(true);await t.settings?.(eventNotifications.value,autoReconnect.value);await s.login(key);const v=await s.request(CMD.VERSION);if(v.length<2)throw Error('Не удалось определить версию устройства');const initial=await s.status();await t.lease?.(false);if(token!==generation)throw Error('Соединение потеряно');name.value=d.name;version.value=Array.from(v).join('.');demo.value=isDemo;update(initial);connected.value=true;if(!isDemo){localStorage.setItem('r4s-key',deviceKey.value);remembered.value={id:d.id,name:d.name};localStorage.setItem('r4s-device',JSON.stringify(remembered.value));}screen.value='home';pollTimer=setInterval(()=>{if(connected.value&&!busy.value&&!backgroundRead&&!document.hidden)refresh(true);},4000);showNotice(isDemo?'Демонстрация: команды не передаются прибору.':'Подключено. Сравните состояние с дисплеем мультиварки.',isDemo);}catch(e){await disconnect();fail(e);}finally{busy.value=false;}}
async function operation(fn,silent=false){if(busy.value||!connected.value||!session)return;busy.value=true;if(!silent){err.value='';notice.value='';}const token=generation;const t=transport;try{if(backgroundRead)await backgroundRead;if(token!==generation||!session)return;await t?.lease?.(true);await fn(session,token);}catch(e){if(token===generation){if(e.actualState)update(e.actualState);else status.value=null;armed.value=false;fail(e);notice.value='Состояние не подтверждено. Проверьте дисплей прибора; при необходимости остановите его вручную.';}}finally{try{await t?.lease?.(false);}catch{}busy.value=false;}}
async function refresh(silent=false){if(!silent){await operation(async(s,token)=>{const state=await s.status();if(token===generation)update(state);});return;}if(busy.value||backgroundRead||!connected.value||!session)return;const token=generation;const s=session;backgroundRead=(async()=>{try{const state=await s.status();if(token===generation)update(state);}catch(e){if(token===generation){status.value=null;armed.value=false;fail(e);notice.value='Не удалось обновить состояние. Проверьте прибор.';}}})();try{await backgroundRead;}finally{backgroundRead=null;}}
async function apply(){if(!editable.value||!valid.value)return;const d={...draft.value};disarm();await operation(async(s,token)=>{const state=await s.configure(d);if(token!==generation)return;update(state);armed.value=true;notice.value='Настройки прочитаны обратно. Сверьте их с дисплеем перед запуском.';});}
async function start(){if(!editable.value||!valid.value||!delayValid.value)return;if(delayMode.value!=='off'){await startDelayed();return;}if(!await askConfirm(`Начать: ${program.value.name}, ${temp.value} °C, ${minutes.value} мин? Убедитесь, что чаша и продукты на месте и вы рядом.`))return;if(!editable.value||!valid.value||!delayValid.value)return;const d={...draft.value};armed.value=false;await operation(async(s,token)=>{await s.configure(d);if(token!==generation)return;const state=await s.start(d);if(token===generation){update(state);screen.value='home';showNotice('Прибор подтвердил запуск.');}});}
async function startDelayed(){
 if(!editable.value||!valid.value||!delayValid.value||delayMode.value==='off')return;
 const d={...draft.value};let target=null,interval;
 try{if(delayMode.value==='clock'){target=nextClockTarget(delayClock.value);interval=delayUntil(target);}else interval=intervalMinutes(delayInterval.value);validateDelay(d.program,interval);}catch(e){fail(e);return;}
 const label=target?target.toLocaleString():'через '+duration(interval);
 if(!await askConfirm('Отложенный старт: '+program.value.name+', '+d.temp+' °C, '+d.minutes+' мин. Начало '+label+'. Оставайтесь рядом с прибором, не используйте скоропортящиеся продукты.'))return;
 armed.value=false;
 await operation(async(s,token)=>{const state=await s.startDelayed(d,()=>target?delayUntil(target):interval,()=>token===generation);if(token===generation){update(state);screen.value='home';showNotice('Прибор подтвердил режим отсрочки. Сверьте таймер с дисплеем.');}});
}
const liveEditable=computed(()=>connected.value&&!busy.value&&canChangeTemperature(status.value));
const liveValid=computed(()=>{try{return liveTemp.value!==null&&liveProgram.value===status.value?.program&&validateLiveTemperature(status.value,liveTemp.value)===liveTemp.value;}catch{return false;}});
function openLiveTemperature(){if(!liveEditable.value)return;liveTemp.value=status.value.temp;liveProgram.value=status.value.program;err.value='';notice.value='';}
function closeLiveTemperature(){liveTemp.value=null;liveTime.value=null;liveProgram.value=null;}
async function saveLiveTemperature(){
 if(!liveEditable.value||!liveValid.value)return;
 const target=liveTemp.value, expected=liveProgram.value;
 if(!await askConfirm('Изменить температуру до '+target+' °C?'))return;
 await operation(async(s,token)=>{const state=await s.changeTemperature(target,expected);if(token===generation){update(state);if(screen.value==='master'&&canChangeTemperature(state)){liveProgram.value=state.program;liveTemp.value=state.temp;}showNotice('Прибор подтвердил изменение температуры.');}});
}
const timeEditable=computed(()=>liveEditable.value&&status.value?.mode===5);
const timeValid=computed(()=>{try{return liveTime.value!==null&&liveProgram.value===status.value?.program&&validateLiveTime(status.value,liveTime.value)===liveTime.value;}catch{return false;}});
function openLiveTime(){if(!timeEditable.value)return;liveTime.value=status.value.minutes;liveProgram.value=status.value.program;err.value='';notice.value='';}
async function saveLiveTime(){
 if(!timeEditable.value||!timeValid.value)return;
 const target=liveTime.value, expected=liveProgram.value;
 if(!await askConfirm('Установить оставшееся время: '+target+' мин?'))return;
 await operation(async(s,token)=>{const state=await s.changeTime(target,expected);if(token===generation){update(state);if(screen.value==='master'&&canChangeTemperature(state)){liveProgram.value=state.program;liveTime.value=state.minutes;}showNotice('Прибор подтвердил изменение времени.');}});
}
const lockEditable=computed(()=>connected.value&&!busy.value&&!!status.value&&!fault.value);
async function toggleSound(){if(!editable.value)return;const target=!status.value.sound;await operation(async(s,token)=>{const state=await s.changeSound(target);if(token===generation){update(state);showNotice(state.sound?'Звуковые сигналы включены.':'Звуковые сигналы выключены.');}});}
async function toggleLock(){
 if(!lockEditable.value)return;
 const target=!status.value.locked;
 await operation(async(s,token)=>{const state=await s.changeLock(target);if(token===generation){update(state);showNotice(state.locked?'Панель управления заблокирована.':'Панель управления разблокирована.');}});
}
const warmingEditable=computed(()=>connected.value&&!busy.value&&canChangeWarming(status.value));
async function toggleWarming(){
 if(!warmingEditable.value)return;
 const target=!status.value.keepWarm, expected=status.value.program;
 if(!await askConfirm(target?'Включить автоподогрев после приготовления?':'Выключить автоподогрев после приготовления?'))return;
 await operation(async(s,token)=>{const state=await s.changeWarming(target,expected);if(token===generation){update(state);showNotice('Прибор подтвердил изменение автоподогрева.');}});
}
async function startExpress(){
 if(!editable.value||!await askConfirm('Запустить Экспресс? Убедитесь, что чаша с продуктами на месте и вы рядом.'))return;
 armed.value=false;
 await operation(async(s,token)=>{const state=await s.startExpress(()=>token===generation);if(token===generation){update(state);screen.value='home';showNotice('Прибор подтвердил запуск Экспресса.');}});
}
async function startReheat(){
 if(!editable.value)return;
 if(!await askConfirm('Начать самостоятельный разогрев при 70 °C? Убедитесь, что чаша и продукты на месте и вы рядом.'))return;
 armed.value=false;
 await operation(async(s,token)=>{const state=await s.startReheat(()=>token===generation);if(token===generation){update(state);screen.value='home';showNotice('Прибор подтвердил разогрев.');}});
}
async function simulateFault(code){if(!demo.value||!(transport instanceof DemoTransport)||busy.value)return;transport.data[15]=code;transport.data[8]=code?7:0;await refresh();go('home');}
async function confirmStop(){if(await askConfirm('Остановить работу мультиварки? Блюдо может быть не готово.'))stop();}
async function stop(){if(!connected.value||busy.value)return;armed.value=false;await operation(async(s,token)=>{const state=await s.stop();if(token===generation){update(state);showNotice('Прибор подтвердил остановку.');}});}
function adjust(delta){minutes.value=Math.min(program.value.max,Math.max(program.value.min,Number(minutes.value)+delta));disarm();}
function adjustTemp(delta){temp.value=Math.min(180,Math.max(35,Number(temp.value)+delta));if(temp.value<80)warm.value=false;disarm();}
function cleanup(){settleConfirm(false);clearNoticeTimer();recoveryNoticePending=false;clearTimeout(scanTimer);clearInterval(pollTimer);if(scanning.value)stopScan();session?.close();transport?.disconnect().catch(()=>{});}
onUnmounted(cleanup);
</script>
<template>
<main class="phone" :data-theme="theme">
 <div class="appbar" :inert="screen!=='home'||!!confirmation">
  <button class="chip" :class="{off:!connected,demo:demo,err:!!fault,warn:connected&&!status}" @click="go('connection')"><span class="dot"></span>{{demo?'Демо':reconnecting?'Связь…':connected?(fault?'Ошибка':status?'На связи':'Нет данных'):'Нет связи'}}</button>
  <div class="right">
   <button class="iconbtn" :class="{on:status?.locked}" :disabled="!lockEditable" aria-label="Блокировка панели" @click="toggleLock"><AppIcon :name="status?.locked?'lock':'unlock'"/></button>
   <button class="iconbtn" :class="{on:status&&!status.sound}" :disabled="!editable" aria-label="Звук мультиварки" @click="toggleSound"><AppIcon :name="status?.sound?'sound':'mute'"/></button>
   <button class="iconbtn" :disabled="busy||!connected" aria-label="Обновить состояние" title="Обновить состояние" @click="refresh()"><AppIcon name="refresh"/></button>
   <button class="iconbtn" aria-label="Настройки" @click="go('settings')"><AppIcon name="gear"/></button>
  </div>
 </div>
 <div class="main" :inert="screen!=='home'||!!confirmation">
  <div v-if="demo" class="demostrip"><AppIcon name="flask"/><span><b>Демонстрационный режим · без нагрева</b>Прибор не управляется.</span></div>
  <div class="dial" :data-tone="dialTone" role="status"><div class="ring" :class="{spinning:dialActive}"></div><div class="center"><template v-if="dialTimer"><strong class="big">{{duration(dialTimer.minutes)}}</strong><span class="unit">{{dialTimer.label}}</span></template><AppIcon v-else :name="dialIcon" class="dial-icon"/></div><span v-if="status?.locked" class="dial-lock"><AppIcon name="lock"/></span><span v-if="demo" class="dial-demo">Демо</span></div>
  <h1 class="sname" :data-tone="dialTone">{{dialTitle}}</h1>
  <p v-if="!fault&&!status?.locked" class="ssub">{{!connected?'Связь с прибором отсутствует':!status?'Состояние прибора не подтверждено':active(status)?(isReheating(status)?'Самостоятельный разогрев':status.program===10?'Автоматическая программа':'«'+PROGRAMS[status.program]?.name+'»'):'Прибор свободен — выберите программу'}}</p>
  <div v-if="connected&&status&&!fault&&active(status)&&status.program!==10" class="meta"><span class="mchip">{{status.temp}} °C</span><span v-if="!isReheating(status)" class="mchip">Автоподогрев {{status.keepWarm?'вкл.':'выкл.'}}</span></div>
  <p v-if="connected&&status&&active(status)&&lastRead" class="fresh">Данные прибора · {{lastRead}}</p>
  <div v-if="!connected" class="banner warn"><AppIcon name="wifi"/><div><b>Приготовление может продолжаться</b>Проверьте мультиварку на месте. {{reconnecting?'Восстанавливаем соединение…':''}}</div></div>
  <div v-else-if="!status" class="banner warn"><AppIcon name="question"/><div><b>Состояние не подтверждено</b>Управление ограничено. Проверьте прибор и запросите состояние повторно.</div></div>
  <template v-if="fault"><div class="errhead" :class="fault.code===1?'warn':fault.code===255?'neutral':'danger'"><AppIcon name="alert"/><div><small>{{faultClass}}</small><b>{{fault.title}}</b></div></div><div class="sec"><h2 class="seclabel">Что сделать сейчас</h2><p class="errtext">{{fault.advice}}</p></div><div class="sec"><h2 class="seclabel">Что дальше</h2><p class="errtext">{{faultNext}}</p></div><button class="linkbtn" @click="go('errorDetails')"><AppIcon name="flask"/>Подробности и код BLE<AppIcon class="chev" name="chev"/></button></template>
  <div v-if="status?.locked" class="lockbar"><AppIcon name="lock"/><div><b>Панель управления заблокирована</b><small>{{active(status)?'Панель прибора заблокирована во время работы.':'Запуск готовки недоступен.'}}</small></div><button class="btn violet" :disabled="!lockEditable" @click="toggleLock">Разблокировать панель</button></div>
  <template v-if="connected&&status&&!fault&&active(status)">
   <div v-if="status.mode===3&&status.program!==10" class="banner"><AppIcon name="flame"/><div><b>Идёт предварительный нагрев</b>Отсчёт времени начнётся после нагрева.</div></div>
   <div v-if="status.program===10" class="banner"><AppIcon name="bolt"/><div><b>Идёт «Экспресс»</b>Автоматическая программа, время и температура не задаются.</div></div>
   <div v-if="isReheating(status)" class="banner"><AppIcon name="warm"/><div><b>Разогрев при 70 °C</b>Выключите вручную, когда блюдо прогреется.</div></div>
   <div v-if="status.mode===2" class="banner"><AppIcon name="clock"/><div><b>Отложенный старт</b>Прибор начнёт программу автоматически по истечении отсрочки.</div></div>
   <div v-if="[3,5].includes(status.mode)&&status.program!==10" class="actions sec"><button class="btn sec" :disabled="!liveEditable" @click="openMaster"><AppIcon name="edit"/>Мастершеф Лайт</button></div>
  </template>
  <div v-if="editable" class="sec"><h2 class="seclabel"><AppIcon name="bolt"/>Быстрый доступ</h2><div class="plist">
   <div v-if="!library.favorites.length&&!library.presets.length" class="emptystate"><AppIcon name="bolt"/><p>Пока пусто. Отметьте программу звёздочкой или сохраните предустановку — они появятся здесь.</p></div>
   <button v-for="id in library.favorites" :key="'fav-'+id" class="prow" :disabled="busy" @click="openStandard(PROGRAMS[id])"><span class="ic"><AppIcon :name="icons[id]"/></span><span class="tt"><b>{{PROGRAMS[id].name}}</b><small>{{programSubtitle(PROGRAMS[id])}}</small></span><AppIcon class="chev" name="chev"/></button>
   <button v-for="p in library.presets" :key="p.id" class="prow" :disabled="busy" @click="openPreset(p)"><span class="ic"><AppIcon :name="icons[p.program]"/></span><span class="tt"><b>{{p.name}}</b><small>{{presetSubtitle(p)}}</small></span><AppIcon class="chev" name="chev"/></button>
   <button class="prow linkrow" @click="go('catalog')"><span class="ic"><AppIcon name="catalog"/></span><span class="tt"><b>Программы и предустановки</b><small>Все программы и звёзды</small></span><AppIcon class="chev" name="chev"/></button>
  </div></div>
 </div>
 <div class="primary-bar" :inert="screen!=='home'||!!confirmation">
  <button v-if="!connected" class="btn pri" :disabled="busy||reconnecting" @click="remembered?connect(remembered):go('connection')"><AppIcon name="bluetooth"/>{{reconnecting?'Восстановление связи…':'Подключить мультиварку'}}</button>
  <button v-else-if="!status||active(status)||status.mode===1" class="btn danger" :disabled="busy" @click="confirmStop"><AppIcon name="stop"/>{{status?.mode===2?'Отменить отсрочку':isReheating(status)?'Остановить разогрев':status?.mode===6?'Остановить подогрев':'Остановить'}}</button>
  <div v-if="connected&&status&&!fault&&!active(status)&&status.mode!==1" class="pair"><button class="btn pri" :disabled="!editable" @click="go('catalog')"><AppIcon name="catalog"/>Приготовить</button><button class="btn pri light" :disabled="!editable" @click="startReheat"><AppIcon name="warm"/>Разогреть</button></div>
 </div>
 <template v-if="screen!=='home'">
  <div class="scrim" @click="closeSheet"></div>
  <section class="sheet tall" :inert="!!confirmation" role="dialog" aria-modal="true" :aria-label="sheetTitle">
   <div class="grab"></div><div class="sheet-head"><button v-if="parentScreen!=='home'" class="iconbtn" aria-label="Назад" @click="goBack"><AppIcon name="back"/></button><h2>{{sheetTitle}}</h2><button class="iconbtn" aria-label="Закрыть" @click="closeSheet"><AppIcon name="close"/></button></div>
   <div class="sheet-body" :key="screen">
    <template v-if="screen==='catalog'">
     <input class="search" v-model="search" placeholder="Поиск программы" aria-label="Поиск программы">
     <p v-if="libraryError" class="alert">{{libraryError}}</p>
     <h3 class="seclabel"><AppIcon name="preset"/>Предустановки</h3><div class="plist">
      <div v-if="!library.presets.length" class="emptystate"><AppIcon name="preset"/><p>Выберите программу, задайте параметры и сохраните её под своим названием.</p></div>
      <div v-for="p in library.presets" :key="p.id" class="prow presetrow"><button class="row-main" :disabled="busy" @click="openPreset(p)"><span class="ic"><AppIcon :name="icons[p.program]"/></span><span class="tt"><b>{{p.name}}</b></span></button><button class="del" :disabled="busy||!!libraryError" @click="removePreset(p)"><AppIcon name="trash"/>Удалить</button><small class="psub">{{presetSubtitle(p)}}</small></div>
     </div>
     <h3 class="seclabel sec">Все программы</h3><div class="plist">
      <div v-for="p in filteredPrograms" :key="p.id" class="prow catalog-row"><button class="row-main" :disabled="busy" @click="openStandard(p)"><span class="ic"><AppIcon :name="icons[p.id]"/></span><span class="tt"><b>{{p.name}}</b><small>{{programSubtitle(p)}}</small></span></button><button class="star" :class="{on:library.favorites.includes(p.id)}" :disabled="busy||!!libraryError" :aria-pressed="library.favorites.includes(p.id)" :aria-label="(library.favorites.includes(p.id)?'Убрать из избранного: ':'В избранное: ')+p.name" @click="favorite(p.id)"><AppIcon :name="library.favorites.includes(p.id)?'starFill':'star'"/></button><button class="row-chevron" aria-label="Открыть программу" :disabled="busy" @click="openStandard(p)"><AppIcon name="chev"/></button></div>
      <p v-if="!filteredPrograms.length" class="hintline">Ничего не найдено</p>
     </div>
    </template>
    <template v-else-if="screen==='program'">
     <template v-if="selected===10"><div class="field"><div class="lbl">Экспресс</div><div class="val compact">Автоматическая программа</div><p class="hintline">Время и температуру задавать не нужно.</p></div><div class="rowtoggle"><div class="left"><b><AppIcon name="star"/>В избранном</b><small>Программа появится в быстром доступе</small></div><button class="star" :class="{on:library.favorites.includes(selected)}" :aria-pressed="library.favorites.includes(selected)" @click="favorite(selected)"><AppIcon :name="library.favorites.includes(selected)?'starFill':'star'"/></button></div><div class="kick"><AppIcon name="preset"/><div><b>Предустановку из «Экспресса» сохранить нельзя</b>У программы нет настроек.</div></div><button class="btn pri full" :disabled="!editable" @click="startExpress"><AppIcon name="play"/>Запустить «Экспресс»</button></template>
     <template v-else>
      <div class="field"><label class="lbl" for="minutes">Время приготовления</label><div class="val">{{duration(minutes)}}</div><div class="stepper"><button class="rb" :disabled="!draftEditable" @click="adjust(-program.step)">−</button><input id="minutes" type="number" v-model.number="minutes" :disabled="!draftEditable" :min="program.min" :max="program.max" :step="program.step" @input="disarm"><button class="rb" :disabled="!draftEditable" @click="adjust(program.step)">+</button></div><div class="quick"><button :disabled="busy" @click="adjust(-10)">−10 мин</button><button :disabled="busy" @click="adjust(10)">+10 мин</button><button :disabled="busy" @click="setMinutes(30)">30 мин</button><button :disabled="busy" @click="setMinutes(60)">1 ч</button></div><p class="hintline">Допустимо {{program.min}}–{{program.max}} мин</p></div>
      <div class="field"><label class="lbl" for="temp">Температура</label><div class="val">{{temp}} <small>°C</small></div><template v-if="selected===2"><div class="stepper"><button class="rb" :disabled="!draftEditable" @click="adjustTemp(-1)">−</button><input id="temp" type="number" v-model.number="temp" :disabled="!draftEditable" min="35" max="180" @input="disarm"><button class="rb" :disabled="!draftEditable" @click="adjustTemp(1)">+</button></div><div class="quick"><button :disabled="busy" @click="adjustTemp(-10)">−10 °C</button><button :disabled="busy" @click="adjustTemp(10)">+10 °C</button></div><p class="hintline">Допустимо 35–180 °C</p></template><p v-else class="hintline">Температуру задаёт сама программа.</p></div>
      <label class="rowtoggle"><div class="left"><b>Автоподогрев</b><small>Держать тёплым после готовности</small></div><input class="sw" type="checkbox" v-model="warm" :disabled="!draftEditable||temp<80||selected===9" @change="disarm"></label>
      <div v-if="delayAllowed(selected)" class="rowtoggle"><div class="left"><b>Отложенный старт</b><small>{{delayMode==='off'?'Без отсрочки':delayMode==='interval'?'Через '+delayInterval:'Начать в '+delayClock}}</small></div><button class="iconbtn" :disabled="busy" aria-label="Настроить отсрочку" @click="openDelay"><AppIcon name="chev"/></button></div>
      <h3 class="seclabel sec"><AppIcon name="preset"/>Предустановка</h3>
      <div class="field"><p v-if="libraryError" class="alert">{{libraryError}}</p><label class="lbl left" for="preset-name">Название</label><input id="preset-name" class="namefield" v-model="presetName" maxlength="80" placeholder="Например, Гречка" :disabled="busy||!!libraryError"><p class="hintline left">До 80 символов. Отложенный старт не сохраняется.</p><div v-if="savedPreset" class="presetstate"><AppIcon name="check"/><span><b>Сохранена как «{{savedPreset.name}}»</b><small>{{presetSubtitle(savedPreset)}}</small></span></div><button class="btn pri full" :disabled="busy||!valid||!presetName.trim()||!!libraryError" @click="saveCurrentPreset()">{{presetId?'Сохранить изменения':'Сохранить предустановку'}}</button><button v-if="presetId" class="btn ghost full" :disabled="busy||!valid||!presetName.trim()||!!libraryError" @click="saveCurrentPreset(true)">Сохранить как новую</button><p v-if="!presetName.trim()" class="hintline left">Кнопка станет доступной, когда появится название.</p></div>
      <p v-if="!valid||!delayValid" class="alert">Проверьте время, температуру, отсрочку и автоподогрев.</p><button class="btn pri full" :disabled="!editable||!valid||!delayValid" @click="start"><AppIcon name="play"/>{{busy?'Выполняется…':delayMode==='off'?'Начать приготовление':'Запланировать запуск'}}</button>
     </template><p class="hintline">Приложение проверит настройки прибора перед запуском.</p>
    </template>
    <template v-else-if="screen==='delay'">
     <div class="seg"><button v-for="opt in [{id:'off',label:'Без'},{id:'interval',label:'Через'},{id:'clock',label:'Время'}]" :key="opt.id" :class="{on:delayMode===opt.id}" @click="setDelayMode(opt.id)">{{opt.label}}</button></div>
     <div v-if="delayMode!=='off'" class="field"><label class="lbl">{{delayMode==='interval'?'Начать через (ч:мин)':'Начать в (местное время)'}}</label><input v-if="delayMode==='interval'" class="timefield" type="time" v-model="delayInterval" :disabled="busy"><input v-else class="timefield" type="time" v-model="delayClock" :disabled="busy"><div v-if="delayMode==='interval'" class="quick"><button v-for="v in ['00:15','00:30','01:00','02:00']" :key="v" :class="{on:delayInterval===v}" @click="delayInterval=v">{{v}}</button></div><p v-else class="hintline">Если время уже прошло сегодня — старт завтра.</p><p v-if="!delayValid" class="alert">Допустимая отсрочка: 1 минута – 23:59.</p></div><div v-else class="banner">Программа начнётся без отсрочки.</div><div v-if="delayMode!=='off'" class="banner warn"><AppIcon name="clock"/><div><b>Отложенный старт</b>{{program.name}} · {{temp}} °C · {{shortTime(minutes)}}. Не используйте скоропортящиеся продукты.</div></div><button class="btn pri full" :disabled="busy||!delayValid" @click="screen='program'">Готово</button>
    </template>
    <template v-else-if="screen==='master'">
     <div class="field"><label class="lbl" for="live-temp">Температура процесса</label><div class="val">{{liveTemp??status?.temp??'—'}} <small>°C</small></div><div class="stepper"><button class="rb" :disabled="!liveEditable||liveTemp<=35" @click="liveTemp=Math.max(35,Number(liveTemp??status?.temp)-1)">−</button><input id="live-temp" type="number" min="35" max="180" v-model.number="liveTemp" :disabled="!liveEditable"><button class="rb" :disabled="!liveEditable||liveTemp>=180" @click="liveTemp=Math.min(180,Number(liveTemp??status?.temp)+1)">+</button></div><button class="btn pri full" :disabled="!liveEditable||!liveValid" @click="saveLiveTemperature">Применить температуру</button></div>
     <div class="field"><label class="lbl" for="live-time">Оставшееся время</label><div class="val">{{duration(liveTime??status?.minutes??0)}}</div><div class="stepper"><button class="rb" :disabled="!timeEditable" @click="liveTime=Math.max(PROGRAMS[status.program].min,Number(liveTime??status.minutes)-1)">−</button><input id="live-time" type="number" v-model.number="liveTime" :disabled="!timeEditable"><button class="rb" :disabled="!timeEditable" @click="liveTime=Math.min(PROGRAMS[status.program].max,Number(liveTime??status.minutes)+1)">+</button></div><p v-if="!timeEditable" class="hintline">Изменение доступно после предварительного нагрева.</p><button class="btn pri full" :disabled="!timeEditable||!timeValid" @click="saveLiveTime">Применить время</button></div>
     <label class="rowtoggle"><div class="left"><b>Автоподогрев</b><small>{{status?.keepWarm?'Включён':'Выключен'}}</small></div><input class="sw" type="checkbox" :checked="!!status?.keepWarm" :disabled="!warmingEditable" @click.prevent="toggleWarming"></label><button class="linkbtn centered" @click="closeSheet">Готово</button>
    </template>
    <template v-else-if="screen==='settings'">
     <h3 class="seclabel"><AppIcon name="bluetooth"/>Подключение</h3>
     <label class="rowtoggle"><div class="left"><b>Автоподключение</b><small>При открытии приложения</small></div><input class="sw" type="checkbox" v-model="autoConnect"></label>
     <label class="rowtoggle"><div class="left"><b>Автоматическое восстановление связи</b><small>После неожиданного отключения</small></div><input class="sw" type="checkbox" v-model="autoReconnect"></label>
     <label class="rowtoggle"><div class="left"><b><AppIcon name="flask"/>Демонстрационный режим</b><small>{{demo?'Включён — прибор не управляется':'Интерфейс без реального прибора'}}</small></div><input class="sw" type="checkbox" :checked="demo" :disabled="busy||(!demo&&(connected||reconnecting))" @click.prevent="exitDemo"></label>
     <button class="linkbtn" @click="go('connection')"><AppIcon name="bluetooth"/>Настройки подключения<AppIcon class="chev" name="chev"/></button>
     <h3 class="seclabel sec"><AppIcon name="pot"/>Мультиварка</h3>
     <label class="rowtoggle"><div class="left"><b><AppIcon name="lock"/>Блокировка панели управления</b><small>{{status?(status.locked?'Заблокирована':'Разблокирована'):'Состояние неизвестно'}}</small></div><input class="sw" type="checkbox" :checked="!!status?.locked" :disabled="!lockEditable" @click.prevent="toggleLock"></label>
     <label class="rowtoggle"><div class="left"><b><AppIcon name="sound"/>Звук мультиварки</b><small>{{status?(status.sound?'Звук включён':'Звук выключен'):'Состояние неизвестно'}}</small></div><input class="sw" type="checkbox" :checked="!!status?.sound" :disabled="!editable" @click.prevent="toggleSound"></label>
     <h3 class="seclabel sec"><AppIcon name="sun"/>Оформление</h3><div class="seg"><button v-for="t in [{id:'system',label:'Системная'},{id:'light',label:'Светлая'},{id:'dark',label:'Тёмная'}]" :key="t.id" :class="{on:theme===t.id}" @click="theme=t.id">{{t.label}}</button></div>
     <h3 class="seclabel sec">Уведомления</h3><label class="rowtoggle"><div class="left"><b>События мультиварки</b><small>Начало, остановка, подогрев, ошибки и потеря связи</small></div><input class="sw" type="checkbox" v-model="eventNotifications"></label><p class="hintline left">Постоянное уведомление требуется Android для фонового мониторинга.</p>
     <button class="linkbtn" @click="go('favorites')"><AppIcon name="star"/>Избранные программы<AppIcon class="chev" name="chev"/></button><button class="linkbtn" @click="go('diagnostics')"><AppIcon name="flask"/>Диагностика Bluetooth<AppIcon class="chev" name="chev"/></button><button class="linkbtn" @click="go('about')"><AppIcon name="info"/>О приложении<small>0.4.1</small><AppIcon class="chev" name="chev"/></button>
    </template>
    <template v-else-if="screen==='connection'">
     <div class="kick"><AppIcon name="bluetooth"/><div><b>Bluetooth</b>При первом сопряжении удерживайте «+» на приборе до трёх сигналов. Закройте фирменное приложение.</div></div>
     <div v-if="remembered" class="prow"><span class="ic"><AppIcon name="pot"/></span><span class="tt"><b>{{remembered.name}}</b><small>{{remembered.id}}</small></span></div>
     <p v-if="reconnecting" class="hintline">Восстановление соединения…</p>
     <button v-if="remembered&&!connected" class="btn pri full" :disabled="busy||scanning||reconnecting" @click="connect(remembered)">Подключить сохранённый прибор</button>
     <button v-if="connected||reconnecting" class="btn sec full" :disabled="busy" @click="disconnect">Отключиться</button>
     <button class="btn sec full" :disabled="busy||scanning||connected||reconnecting" @click="scan">{{scanning?'Поиск…':'Найти мультиварку'}}</button><button v-if="scanning" class="btn sec full" @click="stopScan">Остановить поиск</button>
     <div class="plist sec"><div v-for="d in deviceList" :key="d.id" class="prow"><span class="tt"><b>{{d.name}}</b><small>{{d.id}} · {{d.rssi??'—'}} dBm</small></span><button class="btn sec" :disabled="busy||connected||reconnecting" @click="connect(d)">Подключить</button></div></div>
     <label class="field key-field"><span class="lbl left">Ключ сопряжения (16 HEX)</span><input class="namefield" v-model.trim="deviceKey" :disabled="connected||busy||reconnecting" type="password" maxlength="16" autocomplete="off" spellcheck="false"></label><button class="btn danger full" :disabled="busy||connected||reconnecting||!remembered" @click="forget">Забыть прибор</button>
    </template>
    <template v-else-if="screen==='favorites'"><p class="hintline left">Отмечайте звёздочкой в списке программ — избранное появляется в быстром доступе на главной.</p><div class="plist sec"><div v-if="!library.favorites.length" class="emptystate"><AppIcon name="star"/><p>Пока пусто. Отметьте программы звёздочкой в списке.</p></div><div v-for="id in library.favorites" :key="id" class="prow"><span class="ic"><AppIcon :name="icons[id]"/></span><span class="tt"><b>{{PROGRAMS[id].name}}</b><small>{{programSubtitle(PROGRAMS[id])}}</small></span><button class="star on" :disabled="busy||!!libraryError" aria-label="Убрать из избранного" @click="favorite(id)"><AppIcon name="starFill"/></button></div></div><button class="btn sec full" @click="go('catalog')">Открыть программы</button></template>
    <template v-else-if="screen==='about'"><div class="kick"><AppIcon name="info"/><div><b>SkyCook Local · 0.4.1</b>Управление REDMOND RMC-M225S напрямую по Bluetooth. Без облака.</div></div><div class="banner"><AppIcon name="shield"/><div><b>Используйте прибор под присмотром</b>Не оставляйте мультиварку без присмотра во время приготовления.</div></div><h3 class="seclabel sec">Версия</h3><div class="plist"><div class="prow"><span class="tt"><b>Версия приложения</b><small>0.4.1</small></span></div><div class="prow"><span class="tt"><b>Прошивка прибора</b><small>{{version||'—'}}</small></span></div></div><button class="linkbtn" @click="go('diagnostics')"><AppIcon name="flask"/>Технические детали и сервис<AppIcon class="chev" name="chev"/></button></template>
    <template v-else-if="screen==='diagnostics'"><div class="kick"><AppIcon name="flask"/><div><b>Диагностика Bluetooth · для сервиса</b>Данные для сервиса и разработчика.</div></div><h3 class="seclabel sec">Информация</h3><div class="plist"><div v-for="item in [['Сборка',build],['Прошивка',version||'—'],['Последний ответ',lastRead||'—'],['Поля времени 1 / 2 (мин)',(status?.minutes??'—')+' / '+(status?.timer??'—')],['Код состояния',status?.mode??'—'],['Код ошибки',status?.error??'—'],['Дополнительный байт',status?.reservedErrorByte??'—']]" :key="item[0]" class="prow"><span class="tt"><b>{{item[0]}}</b><small>{{item[1]}}</small></span></div></div><h3 class="seclabel sec">Журнал Bluetooth</h3><p class="hintline left">Ключ авторизации скрыт.</p><textarea class="btlog" readonly :value="logs.join('\n')" rows="10" aria-label="Журнал Bluetooth"></textarea><div class="actions"><button class="btn sec" :disabled="!logs.length" @click="copyLogs">Скопировать журнал</button><button class="btn sec" @click="logs=[];copyFeedback=''">Очистить</button></div><p v-if="copyFeedback" class="hintline" role="status">{{copyFeedback}}</p><button v-if="demo" class="linkbtn" @click="go('developer')"><AppIcon name="flask"/>Для разработчиков<AppIcon class="chev" name="chev"/></button></template>
    <template v-else-if="screen==='developer'"><div class="kick"><AppIcon name="flask"/><div><b>Только для тестирования</b>Имитация ошибок доступна в деморежиме, без реального прибора.</div></div><div class="codes"><button v-for="code in [1,2,3,4,255]" :key="code" class="codebtn" :disabled="busy||!demo" @click="simulateFault(code)">Ошибка {{code}}</button></div><button class="btn sec full" :disabled="busy||!demo" @click="simulateFault(0)">Сбросить ошибку</button></template>
    <template v-else-if="screen==='errorDetails'&&fault"><div class="errhead danger"><AppIcon name="alert"/><div><small>{{faultClass}}</small><b>{{fault.title}}</b></div></div><h3 class="seclabel sec">Что сделать сейчас</h3><p class="errtext">{{fault.advice}}</p><h3 class="seclabel sec">Что дальше</h3><p class="errtext">{{faultNext}}</p><details class="details"><summary>Технические детали</summary><div class="dtbody"><code>Код BLE: {{fault.code}} (0x{{fault.code.toString(16).padStart(2,'0')}})</code><code>Дополнительный байт: {{status?.reservedErrorByte??'—'}}</code></div></details></template>
   </div>
  </section>
 </template>
 <div v-if="err||notice" class="toast" :class="{error:!!err,warn:!err&&!connected,pending:!err&&connected&&(!status||recoveryNoticePending)}" role="status"><span>{{err||notice}}</span><button aria-label="Закрыть сообщение" @click="err='';notice=''"><AppIcon name="close"/></button></div>
 <template v-if="confirmation"><div class="scrim confirmation-scrim" @click="settleConfirm(false)"></div><section class="dialog" role="alertdialog" aria-modal="true" aria-label="Подтверждение"><h2>Подтвердите действие</h2><p>{{confirmation}}</p><div class="btns"><button class="btn sec" @click="settleConfirm(false)">Отмена</button><button class="btn pri" @click="settleConfirm(true)">Подтвердить</button></div></section></template>
</main>
</template>
