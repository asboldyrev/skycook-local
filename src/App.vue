<script setup>
import {ref,computed,onUnmounted,onMounted,watch} from 'vue';
import {Capacitor} from '@capacitor/core';
import {NativeTransport} from './ble.js';
import {DemoTransport} from './demo.js';
import {Session} from './session.js';
import {PROGRAMS,STATES,idle,active,keyBytes,validate,matches,CMD,canChangeTemperature,validateLiveTemperature,validateLiveTime,cookingTimer,isReheating,canChangeWarming,delayAllowed,validateDelay,nextClockTarget,delayUntil,deviceFault} from './protocol.js';
const deviceList=ref([]), scanning=ref(false), busy=ref(false), connected=ref(false), demo=ref(false), status=ref(null), err=ref(''), notice=ref(''), version=ref(''), name=ref(''), logs=ref([]), lastRead=ref(''), armed=ref(false), advanced=ref(false), selected=ref(7), minutes=ref(60), temp=ref(100), warm=ref(false), deviceKey=ref(localStorage.getItem('r4s-key')||'ffffffffffffffff');
let session, transport, scanTimer, pollTimer, generation=0, backgroundRead=null;
const native=Capacitor.isNativePlatform();
const copyFeedback=ref('');
async function copyLogs(){const snapshot=logs.value.join('\n');if(!snapshot)return;try{if(!navigator.clipboard?.writeText)throw Error('Clipboard API unavailable');await navigator.clipboard.writeText(snapshot);copyFeedback.value='Журнал скопирован';return;}catch{}const field=document.createElement('textarea');field.value=snapshot;field.setAttribute('readonly','');field.style.cssText='position:fixed;left:0;top:0;opacity:0;pointer-events:none';document.body.appendChild(field);try{field.select();field.setSelectionRange(0,snapshot.length);copyFeedback.value=document.execCommand('copy')?'Журнал скопирован':'Не удалось скопировать журнал';}catch{copyFeedback.value='Не удалось скопировать журнал';}finally{field.remove();}}
watch(temp,v=>{if(v<80)warm.value=false;});
const liveTemp=ref(null), liveTime=ref(null), liveProgram=ref(null);
const screen=ref('home'), build=import.meta.env.VITE_BUILD_SHA||'local';
const remembered=ref(null), autoConnect=ref(localStorage.getItem('r4s-auto')==='true');
try{remembered.value=JSON.parse(localStorage.getItem('r4s-device')||'null');}catch{}
watch(autoConnect,v=>localStorage.setItem('r4s-auto',String(v)));
const duration=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const icons=['♨','◈','⚙','◉','♧','▧','◒','♨','◍','◌','⚡'];
function go(to){liveTemp.value=null;liveTime.value=null;liveProgram.value=null;screen.value=to;err.value='';notice.value='';document.querySelector('.mobile-content')?.scrollTo(0,0);}
function selectProgram(p){if(!editable.value)return;choose(p);go('program');}
function forget(){remembered.value=null;localStorage.removeItem('r4s-device');}
onMounted(()=>{if(native&&autoConnect.value&&remembered.value?.id)connect(remembered.value);});
const delayMode=ref('off'),delayHours=ref(0),delayMinutes=ref(5),delayClock=ref('10:00');
const delayValid=computed(()=>{try{if(delayMode.value==='off')return true;if(delayMode.value==='clock')validateDelay(selected.value,delayUntil(nextClockTarget(delayClock.value)));else{if(!Number.isInteger(delayHours.value)||!Number.isInteger(delayMinutes.value)||delayHours.value<0||delayHours.value>23||delayMinutes.value<0||delayMinutes.value>59)return false;validateDelay(selected.value,delayHours.value*60+delayMinutes.value);}return true;}catch{return false;}});
const program=computed(()=>PROGRAMS[selected.value]);
const draft=computed(()=>({program:selected.value,minutes:minutes.value,temp:temp.value,keepWarm:warm.value}));
const valid=computed(()=>{try{validate(draft.value);return true;}catch{return false;}});
const editable=computed(()=>connected.value&&!busy.value&&idle(status.value));
const canStart=computed(()=>editable.value&&armed.value&&valid.value&&matches(status.value,draft.value));
const displayedTimer=computed(()=>cookingTimer(status.value));
const fault=computed(()=>deviceFault(status.value));
const title=computed(()=>status.value?(isReheating(status.value)?'Разогрев':STATES[status.value.mode]):'Нет данных');
function log(message){logs.value=[...logs.value,`${new Date().toLocaleTimeString()} ${message}`].slice(-1000);}
function fail(e){err.value=e?.message||String(e);log(`Ошибка: ${err.value}`);}
function disarm(){armed.value=false;notice.value='';}
function choose(p){delayMode.value='off';selected.value=p.id;minutes.value=p.minutes;temp.value=p.temp;warm.value=false;disarm();}
function update(s){if(!canChangeTemperature(s)||s.program!==liveProgram.value){liveTemp.value=null;liveTime.value=null;liveProgram.value=null;}if(active(s)&&screen.value==='program')screen.value='home';status.value=s;lastRead.value=new Date().toLocaleTimeString();if(!matches(s,draft.value))armed.value=false;}
function lost(){liveTemp.value=null;liveTime.value=null;liveProgram.value=null;generation++;session?.close();session=null;connected.value=false;status.value=null;armed.value=false;clearInterval(pollTimer);lastRead.value='';notice.value='Связь потеряна. Приготовление может продолжаться — проверьте прибор.';}
async function disconnect(){const t=transport;lost();transport=null;demo.value=false;version.value='';name.value='';try{await t?.disconnect();}catch(e){fail(e);}}
async function stopScan(){clearTimeout(scanTimer);if(scanning.value){scanning.value=false;try{await NativeTransport.stopScan();}catch(e){fail(e);}}}
async function scan(){err.value='';notice.value='';if(!native){err.value='Для реального BLE установите Android-приложение. В браузере доступна демонстрация.';return;}if(busy.value||connected.value||scanning.value)return;busy.value=true;deviceList.value=[];try{await NativeTransport.initialize();scanning.value=true;await NativeTransport.scan(d=>{if(!scanning.value)return;const i=deviceList.value.findIndex(x=>x.id===d.id);if(i>=0)deviceList.value[i]=d;else deviceList.value.push(d);});scanTimer=setTimeout(stopScan,15000);}catch(e){await stopScan();fail(e);}finally{busy.value=false;}}
async function connect(d,isDemo=false){if(busy.value||connected.value)return;busy.value=true;err.value='';notice.value='';try{await stopScan();if(!isDemo)await NativeTransport.initialize();const key=keyBytes(deviceKey.value);const token=++generation;const t=isDemo?new DemoTransport():new NativeTransport(d.id);transport=t;const s=new Session(t,log);session=s;await t.connect(bytes=>{if(token===generation)s.receive(bytes);},()=>{if(token===generation)lost();});await s.login(key);const v=await s.request(CMD.VERSION);if(v.length<2)throw Error('Не удалось определить версию устройства');const initial=await s.status();if(token!==generation)throw Error('Соединение потеряно');name.value=d.name;version.value=Array.from(v).join('.');demo.value=isDemo;update(initial);connected.value=true;if(!isDemo){localStorage.setItem('r4s-key',deviceKey.value);remembered.value={id:d.id,name:d.name};localStorage.setItem('r4s-device',JSON.stringify(remembered.value));}screen.value='home';pollTimer=setInterval(()=>{if(connected.value&&!busy.value&&!backgroundRead&&!document.hidden)refresh(true);},4000);notice.value=isDemo?'Демонстрация: команды не передаются прибору.':'Подключено. Сравните состояние с дисплеем мультиварки.';}catch(e){await disconnect();fail(e);}finally{busy.value=false;}}
async function operation(fn,silent=false){if(busy.value||!connected.value||!session)return;busy.value=true;if(!silent){err.value='';notice.value='';}const token=generation;try{if(backgroundRead)await backgroundRead;if(token!==generation||!session)return;await fn(session,token);}catch(e){if(token===generation){if(e.actualState)update(e.actualState);else status.value=null;armed.value=false;fail(e);notice.value='Состояние не подтверждено. Проверьте дисплей прибора; при необходимости остановите его вручную.';}}finally{busy.value=false;}}
async function refresh(silent=false){if(!silent){await operation(async(s,token)=>{const state=await s.status();if(token===generation)update(state);});return;}if(busy.value||backgroundRead||!connected.value||!session)return;const token=generation;const s=session;backgroundRead=(async()=>{try{const state=await s.status();if(token===generation)update(state);}catch(e){if(token===generation){status.value=null;armed.value=false;fail(e);notice.value='Не удалось обновить состояние. Проверьте прибор.';}}})();try{await backgroundRead;}finally{backgroundRead=null;}}
async function apply(){if(!editable.value||!valid.value)return;const d={...draft.value};disarm();await operation(async(s,token)=>{const state=await s.configure(d);if(token!==generation)return;update(state);armed.value=true;notice.value='Настройки прочитаны обратно. Сверьте их с дисплеем перед запуском.';});}
async function start(){if(!editable.value||!valid.value||!delayValid.value)return;if(delayMode.value!=='off'){await startDelayed();return;}if(!window.confirm(`Начать: ${program.value.name}, ${temp.value} °C, ${minutes.value} мин? Убедитесь, что чаша и продукты на месте и вы рядом.`))return;const d={...draft.value};armed.value=false;await operation(async(s,token)=>{await s.configure(d);if(token!==generation)return;const state=await s.start(d);if(token===generation){update(state);screen.value='home';notice.value='Прибор подтвердил запуск.';}});}
async function startDelayed(){
 if(!editable.value||!valid.value||!delayValid.value||delayMode.value==='off')return;
 const d={...draft.value};let target=null,interval;
 try{if(delayMode.value==='clock'){target=nextClockTarget(delayClock.value);interval=delayUntil(target);}else interval=delayHours.value*60+delayMinutes.value;validateDelay(d.program,interval);}catch(e){fail(e);return;}
 const label=target?target.toLocaleString():'через '+duration(interval);
 if(!window.confirm('Отложенный старт: '+program.value.name+', '+d.temp+' °C, '+d.minutes+' мин. Начало '+label+'. Оставайтесь рядом с прибором, не используйте скоропортящиеся продукты.'))return;
 armed.value=false;
 await operation(async(s,token)=>{const state=await s.startDelayed(d,()=>target?delayUntil(target):interval,()=>token===generation);if(token===generation){update(state);screen.value='home';notice.value='Прибор подтвердил режим отсрочки. Сверьте таймер с дисплеем.';}});
}
const liveEditable=computed(()=>connected.value&&!busy.value&&canChangeTemperature(status.value));
const liveValid=computed(()=>{try{return liveTemp.value!==null&&liveProgram.value===status.value?.program&&validateLiveTemperature(status.value,liveTemp.value)===liveTemp.value;}catch{return false;}});
function openLiveTemperature(){if(!liveEditable.value)return;liveTime.value=null;liveTemp.value=status.value.temp;liveProgram.value=status.value.program;err.value='';notice.value='';}
function closeLiveTemperature(){liveTemp.value=null;liveTime.value=null;liveProgram.value=null;}
async function saveLiveTemperature(){
 if(!liveEditable.value||!liveValid.value)return;
 const target=liveTemp.value, expected=liveProgram.value;
 if(!window.confirm('Изменить температуру до '+target+' °C?'))return;
 await operation(async(s,token)=>{const state=await s.changeTemperature(target,expected);if(token===generation){update(state);closeLiveTemperature();notice.value='Прибор подтвердил изменение температуры.';}});
}
const timeEditable=computed(()=>liveEditable.value&&status.value?.mode===5);
const timeValid=computed(()=>{try{return liveTime.value!==null&&liveProgram.value===status.value?.program&&validateLiveTime(status.value,liveTime.value)===liveTime.value;}catch{return false;}});
function openLiveTime(){if(!timeEditable.value)return;liveTemp.value=null;liveTime.value=status.value.minutes;liveProgram.value=status.value.program;err.value='';notice.value='';}
async function saveLiveTime(){
 if(!timeEditable.value||!timeValid.value)return;
 const target=liveTime.value, expected=liveProgram.value;
 if(!window.confirm('Установить оставшееся время: '+target+' мин?'))return;
 await operation(async(s,token)=>{const state=await s.changeTime(target,expected);if(token===generation){update(state);closeLiveTemperature();notice.value='Прибор подтвердил изменение времени.';}});
}
const lockEditable=computed(()=>connected.value&&!busy.value&&!!status.value&&[0,1].includes(status.value.mode)&&!fault.value);
async function toggleLock(){
 if(!lockEditable.value)return;
 const target=!status.value.locked;
 await operation(async(s,token)=>{const state=await s.changeLock(target);if(token===generation){update(state);notice.value=state.locked?'Панель управления заблокирована.':'Панель управления разблокирована.';}});
}
const warmingEditable=computed(()=>connected.value&&!busy.value&&canChangeWarming(status.value));
async function toggleWarming(){
 if(!warmingEditable.value)return;
 const target=!status.value.keepWarm, expected=status.value.program;
 if(!window.confirm(target?'Включить автоподогрев после приготовления?':'Выключить автоподогрев после приготовления?'))return;
 await operation(async(s,token)=>{const state=await s.changeWarming(target,expected);if(token===generation){update(state);notice.value='Прибор подтвердил изменение автоподогрева.';}});
}
async function startExpress(){
 if(!editable.value||!window.confirm('Запустить Экспресс? Убедитесь, что чаша с продуктами на месте и вы рядом.'))return;
 armed.value=false;
 await operation(async(s,token)=>{const state=await s.startExpress(()=>token===generation);if(token===generation){update(state);screen.value='home';notice.value='Прибор подтвердил запуск Экспресса.';}});
}
async function startReheat(){
 if(!editable.value)return;
 if(!window.confirm('Начать самостоятельный разогрев при 70 °C? Убедитесь, что чаша и продукты на месте и вы рядом.'))return;
 armed.value=false;
 await operation(async(s,token)=>{const state=await s.startReheat(()=>token===generation);if(token===generation){update(state);screen.value='home';notice.value='Прибор подтвердил разогрев.';}});
}
async function simulateFault(code){if(!demo.value||!(transport instanceof DemoTransport)||busy.value)return;transport.data[15]=code;transport.data[8]=code?7:0;await refresh();go('home');}
async function stop(){if(!connected.value||busy.value)return;armed.value=false;await operation(async(s,token)=>{const state=await s.stop();if(token===generation){update(state);notice.value='Прибор подтвердил остановку.';}});}
function adjust(delta){minutes.value=Math.min(program.value.max,Math.max(program.value.min,Number(minutes.value)+delta));disarm();}
function adjustTemp(delta){temp.value=Math.min(180,Math.max(35,Number(temp.value)+delta));if(temp.value<80)warm.value=false;disarm();}
function cleanup(){clearTimeout(scanTimer);clearInterval(pollTimer);if(scanning.value)stopScan();session?.close();transport?.disconnect().catch(()=>{});}
onUnmounted(cleanup);
</script>
<template>
<main class="shell mobile">
 <div class="mobile-content">
 <header class="app-header"><p class="eyebrow">SKYCOOK LOCAL · 0.3.17</p><h1>{{({home:'Мультиварка',catalog:'Программы',program:program.name,settings:'Настройки',diagnostics:'Диагностика',connection:'Подключение'})[screen]}}</h1><button class="pill" :class="{online:connected}" @click="go(connected?'home':'connection')"><i></i>{{demo?'Демо':connected?'На связи':'Нет связи'}}</button></header>
 <div v-if="demo" class="demo-banner">Демонстрационный режим · без нагрева</div>
 <section v-if="screen==='home'">
  <div class="panel hero"><div class="hero-icon" aria-hidden="true">♨</div><p class="eyebrow">REDMOND RMC-M225S</p><h2>{{connected?(status?title:'Нет данных'):'Не подключена'}}</h2><p v-if="connected&&status" class="muted">{{active(status)?(isReheating(status)?'Самостоятельный разогрев':PROGRAMS[status.program]?.name):'Готовность зависит от состояния прибора'}}</p>
   <div v-if="connected&&status&&!fault&&active(status)" class="metrics cooking-metrics" :class="{'two-metrics':displayedTimer||isReheating(status)||status.program===10}"><div><small>Температура</small><strong>{{status.temp}}°</strong></div><div v-if="!displayedTimer&&!isReheating(status)&&status.program!==10"><small>Время прибора</small><strong>{{duration(status.minutes)}}</strong></div><div><small>{{isReheating(status)?'Разогрев':'Автоподогрев'}}</small><strong class="small-metric">{{isReheating(status)||status.keepWarm?'Вкл.':'Выкл.'}}</strong></div></div>
   <p v-if="connected&&!fault&&active(status)&&status.program===10" class="muted">Автоматическое завершение · без заданного времени</p>
   <div v-if="connected&&!fault&&displayedTimer" class="device-timer"><small>{{displayedTimer.label}}</small><strong>{{duration(displayedTimer.minutes)}}</strong><small>{{displayedTimer.hint}}</small></div>
   <div v-if="fault" class="alert" role="alert"><strong>{{fault.title}}</strong><p>Код BLE: {{fault.code}} (0x{{fault.code.toString(16).padStart(2,'0')}})</p><p v-if="status.reservedErrorByte">Дополнительный байт: {{status.reservedErrorByte}}</p><p>{{fault.advice}}</p></div><p v-if="status?.locked" class="alert">Панель управления заблокирована</p><button v-if="connected&&status?.locked" class="secondary wide" :disabled="!lockEditable" @click="toggleLock">Разблокировать панель</button>
   <button v-if="!connected" class="primary wide" :disabled="busy" @click="go('connection')">Подключить мультиварку</button>
   <button v-if="connected&&(!status||active(status)||status.mode===1)" class="danger wide" :disabled="busy" @click="stop">Остановить / отменить</button>
   <button v-if="connected" class="text-button wide" :disabled="busy" @click="refresh()">Обновить состояние</button>
  </div>
  <button v-if="connected&&status&&!active(status)" class="action-card" :disabled="!editable" @click="go('catalog')"><span class="action-icon">♨</span><span><strong>Приготовить</strong><small>Выбрать программу</small></span><span class="chevron">›</span></button>
  <button v-if="connected&&status&&!active(status)" class="action-card" :disabled="!editable" @click="startReheat"><span class="action-icon">♨</span><span><strong>Разогреть</strong><small>70 °C · самостоятельный разогрев</small></span><span class="chevron">›</span></button>
  <div v-if="connected&&status&&active(status)&&[3,5].includes(status.mode)&&!isReheating(status)&&status.program!==10" class="panel live-controls"><h2>Мастершеф Лайт</h2>
   <template v-if="liveTemp===null&&liveTime===null"><button class="secondary wide" :disabled="!liveEditable" @click="openLiveTemperature">Изменить температуру</button><button class="secondary wide" :disabled="!timeEditable" @click="openLiveTime">Изменить время</button><button v-if="status.temp>=80&&status.program!==9&&status.program!==10" class="secondary wide" :disabled="!warmingEditable" @click="toggleWarming">{{status.keepWarm?'Выключить автоподогрев':'Включить автоподогрев'}}</button></template>
   <template v-else-if="liveTemp!==null"><label for="live-temp">Новая температура, °C</label><div class="large-stepper"><button :disabled="!liveEditable||liveTemp<=35" @click="liveTemp=Math.max(35,Number(liveTemp)-1)">−</button><input id="live-temp" type="number" min="35" max="180" step="1" v-model.number="liveTemp" :disabled="!liveEditable"><button :disabled="!liveEditable||liveTemp>=180" @click="liveTemp=Math.min(180,Number(liveTemp)+1)">+</button></div><p v-if="!liveValid" class="alert">Проверьте температуру, длительность и автоподогрев.</p><button class="primary wide" :disabled="!liveEditable||!liveValid" @click="saveLiveTemperature">Применить температуру</button><button class="text-button wide" :disabled="busy" @click="closeLiveTemperature">Отмена</button></template>
   <template v-else><label for="live-time">Оставшееся время, мин</label><div class="large-stepper"><button :disabled="!timeEditable||liveTime<=PROGRAMS[status.program].min" @click="liveTime=Math.max(PROGRAMS[status.program].min,Number(liveTime)-1)">−</button><input id="live-time" type="number" :min="PROGRAMS[status.program].min" :max="PROGRAMS[status.program].max" step="1" v-model.number="liveTime" :disabled="!timeEditable"><button :disabled="!timeEditable||liveTime>=PROGRAMS[status.program].max" @click="liveTime=Math.min(PROGRAMS[status.program].max,Number(liveTime)+1)">+</button></div><p v-if="!timeValid" class="alert">Проверьте допустимое время приготовления.</p><button class="primary wide" :disabled="!timeEditable||!timeValid" @click="saveLiveTime">Применить время</button><button class="text-button wide" :disabled="busy" @click="closeLiveTemperature">Отмена</button></template>
   </div>
  <p v-if="connected&&!status" class="alert">Состояние неизвестно. При необходимости остановите прибор вручную.</p>
 </section>
 <section v-else-if="screen==='catalog'"><button class="text-button back" @click="go('home')">‹ На главную</button><div class="catalog"><button v-for="p in PROGRAMS" :key="p.id" class="action-card" :disabled="!editable" @click="p.id===10?startExpress():selectProgram(p)"><span class="action-icon">{{icons[p.id]}}</span><span><strong>{{p.name}}</strong><small>{{p.id===10?'Автоматическая программа':p.temp+' °C · '+duration(p.minutes)}}</small></span><span class="chevron">›</span></button></div></section>
 <section v-else-if="screen==='program'" class="program-settings"><button class="text-button back" @click="go('catalog')">‹ Все программы</button>
  <div class="panel parameter"><label for="minutes">Время приготовления</label><strong class="big-value">{{duration(minutes)}}</strong><div class="large-stepper"><button :disabled="!editable" @click="adjust(-program.step)">−</button><input id="minutes" aria-label="Время в минутах" type="number" v-model.number="minutes" :disabled="!editable" :min="program.min" :max="program.max" :step="program.step" @input="disarm"><button :disabled="!editable" @click="adjust(program.step)">+</button></div><small>Минуты · {{program.min}}–{{program.max}}</small></div>
  <div class="panel parameter"><label for="temp">Температура</label><strong class="big-value">{{temp}} °C</strong><div v-if="selected===2" class="large-stepper"><button :disabled="!editable" @click="adjustTemp(-1)">−</button><input id="temp" type="number" v-model.number="temp" :disabled="!editable" min="35" max="180" @input="disarm"><button :disabled="!editable" @click="adjustTemp(1)">+</button></div><small>{{selected===2?'35–180 °C':'Задана программой'}}</small></div>
  <label class="panel toggle-row"><span><strong>Автоподогрев</strong><small>После приготовления</small></span><input type="checkbox" v-model="warm" :disabled="!editable||temp<80||selected===9" @change="disarm"></label>
  <div v-if="delayAllowed(selected)" class="panel delay-settings"><label class="toggle-row"><span><strong>Отложенный старт</strong><small>Начало работы программы</small></span><input type="checkbox" :checked="delayMode!=='off'" :disabled="!editable" @change="delayMode=$event.target.checked?'interval':'off'"></label><template v-if="delayMode!=='off'"><div class="delay-modes"><button class="secondary" :class="{chosen:delayMode==='interval'}" :disabled="!editable" @click="delayMode='interval'">Начать через</button><button class="secondary" :class="{chosen:delayMode==='clock'}" :disabled="!editable" @click="delayMode='clock'">Начать в</button></div><div v-if="delayMode==='interval'" class="delay-fields"><label>Часы<input type="number" min="0" max="23" step="1" v-model.number="delayHours" :disabled="!editable"></label><label>Минуты<input type="number" min="0" max="59" step="1" v-model.number="delayMinutes" :disabled="!editable"></label></div><label v-else class="delay-clock">Местное время<input type="time" v-model="delayClock" :disabled="!editable"><small>Ближайшее будущее наступление выбранного времени. Дата будет показана перед запуском.</small></label><p v-if="!delayValid" class="alert">Допустимая отсрочка: 1 минута – 23:59.</p><small>Не используйте скоропортящиеся продукты.</small></template></div>
  <p v-if="!valid" class="alert">Проверьте время, температуру и автоподогрев.</p><button class="primary wide start-button" :disabled="!editable||!valid||!delayValid" @click="start">{{busy?'Выполняется…':delayMode==='off'?'Начать приготовление':'Запланировать запуск'}}</button><p class="small muted center">Приложение проверит настройки прибора перед запуском.</p>
 </section>
 <section v-else-if="screen==='connection'"><button class="text-button back" @click="go('home')">‹ На главную</button><div class="panel"><h2>Bluetooth</h2><p>При первом сопряжении удерживайте «+» на приборе до трёх сигналов. Закройте фирменное приложение.</p><button v-if="remembered&&!connected" class="primary wide" :disabled="busy||scanning" @click="connect(remembered)">Подключить сохранённый прибор</button><button class="secondary wide" :disabled="busy||scanning||connected" @click="scan">{{scanning?'Поиск…':'Найти мультиварку'}}</button><button v-if="scanning" class="text-button wide" @click="stopScan">Остановить поиск</button><div v-for="d in deviceList" :key="d.id" class="device"><div><strong>{{d.name}}</strong><small>{{d.id}} · {{d.rssi??'—'}} dBm</small></div><button class="secondary" :disabled="busy||connected" @click="connect(d)">Подключить</button></div><button class="text-button wide" @click="go('settings')">Настройки сопряжения</button></div></section>
 <section v-else-if="screen==='settings'"><div class="panel"><h2>Подключение</h2><label class="toggle-row"><span><strong>Автоподключение</strong><small>При открытии приложения</small></span><input type="checkbox" v-model="autoConnect"></label><p v-if="remembered" class="small muted">{{remembered.name}} · {{remembered.id}}</p><button class="secondary wide" :disabled="busy||connected||!remembered" @click="forget">Забыть прибор</button><button v-if="connected" class="secondary wide" :disabled="busy" @click="disconnect">Отключиться</button><label class="key-label">Ключ сопряжения (16 HEX)<input v-model.trim="deviceKey" :disabled="connected||busy" type="password" maxlength="16" autocomplete="off" spellcheck="false"></label><button class="text-button wide" :disabled="busy||connected" @click="connect({name:'Виртуальная мультиварка'},true)">Демонстрационный режим</button></div><div class="panel"><h2>Мультиварка</h2><label class="toggle-row"><span><strong>Блокировка панели управления</strong><small>{{status?(status.locked?'Заблокирована':'Разблокирована'):'Состояние неизвестно'}}</small></span><input type="checkbox" :checked="status?.locked===true" :disabled="!lockEditable" @click.prevent="toggleLock"></label><p class="small muted">Изменение доступно в режиме ожидания или настройки.</p></div><button class="action-card" @click="go('diagnostics')"><span><strong>Диагностика Bluetooth</strong><small>Журнал команд и информация</small></span><span class="chevron">›</span></button><div class="panel"><h2>О приложении</h2><p>Версия 0.3.17 · {{build.slice(0,7)}}</p><p class="small muted">Локальное управление, без облака.</p></div></section>
 <section v-else-if="screen==='diagnostics'"><button class="text-button back" @click="go('settings')">‹ Настройки</button><div class="panel"><h2>Информация</h2><p class="build-details">Сборка: {{build}}<br>Прошивка: {{version||'—'}}<br>Последний ответ: {{lastRead||'—'}}<br>Поля времени 1 / 2 (мин): {{status?.minutes??'—'}} / {{status?.timer??'—'}}<br>Код состояния: {{status?.mode??'—'}}<br>Код ошибки: {{status?.error??'—'}}<br>Дополнительный байт: {{status?.reservedErrorByte??'—'}}</p><template v-if="demo"><h2>Имитация ошибки</h2><button v-for="code in [1,2,3,4,255,0]" :key="code" class="secondary wide" :disabled="busy" @click="simulateFault(code)">{{code?'Ошибка '+code:'Сбросить ошибку'}}</button></template><h2>Журнал Bluetooth</h2><p class="small muted">Ключ авторизации скрыт.</p><textarea readonly :value="logs.join('\n')" rows="16" aria-label="Журнал Bluetooth"></textarea><button class="primary wide" :disabled="!logs.length" @click="copyLogs">Скопировать журнал</button><p v-if="copyFeedback" class="small muted" role="status">{{copyFeedback}}</p><button class="secondary wide" @click="logs=[];copyFeedback=''">Очистить</button></div></section>
 <p v-if="err" class="alert" role="alert">{{err}}</p><p v-if="notice" class="message" role="status">{{notice}}</p>
 <footer>Используйте прибор под присмотром.</footer>
 </div>
 <nav class="bottom-nav" aria-label="Основная навигация"><button :class="{current:screen==='home'}" @click="go('home')"><span>⌂</span>Главная</button><button :class="{current:['catalog','program'].includes(screen)}" :disabled="!connected||!idle(status)" @click="go('catalog')"><span>▤</span>Программы</button><button :class="{current:['settings','diagnostics','connection'].includes(screen)}" @click="go('settings')"><span>⚙</span>Настройки</button></nav>
</main>
</template>
