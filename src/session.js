import {CMD,frame,decodeFrame,parseStatus,encodeProgram,matches,idle,active,requireAck,hex,validateLiveTemperature,canChangeTemperature,validateLiveTime,canChangeWarming,REHEAT_PROGRAM,isReheating,validateDelay,deviceFault} from './protocol.js';
// Transport-independent request/reply engine. No automatic retries of writes.
export class Session {
 constructor(transport,log=()=>{}){this.transport=transport;this.log=log;this.seq=0;this.pending=null;this.closed=false;}
 receive(bytes){const f=decodeFrame(bytes);this.log(`RX ${hex(bytes)}`);const p=this.pending;if(!f||!p||p.seq!==f.seq||p.cmd!==f.cmd)return; p.finish(null,f.data);}
 close(){this.closed=true;this.pending?.finish(Error('Соединение потеряно'));}
 async request(cmd,payload=[],timeout=12000){if(this.closed)throw Error('Соединение закрыто');if(this.pending)throw Error('Другая команда выполняется');const seq=this.seq;this.seq=(seq+1)%101;const packet=frame(seq,cmd,payload);this.log(cmd===CMD.AUTH?'TX авторизация (ключ скрыт)':`TX ${hex(packet)}`);return new Promise((resolve,reject)=>{let timer;const p={seq,cmd,finish:(error,data)=>{if(this.pending!==p)return;clearTimeout(timer);this.pending=null;error?reject(error):resolve(data);}};this.pending=p;timer=setTimeout(()=>p.finish(Error(`Нет ответа на команду 0x${cmd.toString(16)}`)),timeout);Promise.resolve().then(()=>{if(this.pending!==p)return;return this.transport.write(packet);}).catch(e=>p.finish(e));});}
 async login(key){requireAck(await this.request(CMD.AUTH,key));}
 async status(){return parseStatus(await this.request(CMD.STATUS));}
 async changeSound(enabled){
 if(typeof enabled!=='boolean')throw Error('Недопустимое значение звука');
 const before=await this.status();
 if(!idle(before))throw Object.assign(Error('Изменение звука доступно в ожидании без блокировки'),{actualState:before});
 const ack=await this.request(CMD.SET_SOUND,[enabled?1:0]);
 const after=await this.status();
 if(ack.length!==1||ack[0]!==1||after.sound!==enabled||deviceFault(after))throw Object.assign(Error('Изменение звука не подтверждено'),{actualState:after});
 return after;
 }
 async changeLock(enabled){
 if(typeof enabled!=='boolean')throw Error('Недопустимое значение блокировки');
 const before=await this.status();
 if(![0,1].includes(before.mode)||deviceFault(before))throw Object.assign(Error('Изменение блокировки доступно только в ожидании'),{actualState:before});
 if(before.locked===enabled)return before;
 const ack=await this.request(CMD.SET_LOCK,[enabled?1:0]);
 const after=await this.status();
 if(ack.length!==1||ack[0]!==1||after.locked!==enabled)throw Object.assign(Error('Изменение блокировки не подтверждено. Проверьте панель прибора'),{actualState:after});
 return after;
 }
 async configure(d){const before=await this.status();if(!idle(before))throw Error('Мультиварка не в режиме ожидания, заблокирована или сообщает об ошибке');const response=await this.request(CMD.SET,encodeProgram(d));if(response.length!==1)throw Error('Неожиданный ответ на установку программы'); // Some RMC-M200 firmware returns zero even on success; readback is authoritative.
 const state=await this.status();if(!matches(state,d)){const fields=[['program','Программа',d.program],['sub','Подрежим',0],['temp','Температура',d.temp],['minutes','Время (мин)',d.minutes],['keepWarm','Автоподогрев',d.keepWarm]];const differences=fields.filter(([k,,v])=>state[k]!==v).map(([k,label,v])=>`${label}: отправлено ${v}, получено ${state[k]}`);if(!idle(state))differences.push(`Состояние: ${state.mode}, блокировка: ${state.locked}, ошибка: ${state.error}`);const error=Error(`Параметры не совпали с ответом мультиварки. Запуск отменён. ${differences.join('; ')}`);error.actualState=state;throw error;}return state;}
 async start(d){const before=await this.status();if(!matches(before,d))throw Error('Параметры изменились. Примените программу снова');requireAck(await this.request(CMD.START));const after=await this.status();if(!active(after)||deviceFault(after))throw Object.assign(Error('Запуск не подтверждён состоянием. Проверьте панель прибора'),{actualState:after});return after;}
 async changeTemperature(temp,expectedProgram){
 const before=await this.status();
 if(before.program!==expectedProgram)throw Object.assign(Error('Программа изменилась. Проверьте состояние прибора'),{actualState:before});
 try{validateLiveTemperature(before,temp);}catch(e){e.actualState=before;throw e;}
 requireAck(await this.request(CMD.SET_TEMPERATURE,[temp]));
 const after=await this.status();
 if(!canChangeTemperature(after)||after.program!==before.program||after.sub!==before.sub||after.temp!==temp||after.keepWarm!==before.keepWarm||!(after.minutes===before.minutes||(before.mode===5&&after.mode===5&&after.minutes===before.minutes-1)))throw Object.assign(Error('Изменение температуры не подтверждено. Проверьте дисплей прибора'),{actualState:after});
 return after;
 }
 async changeTime(minutes,expectedProgram){
 const before=await this.status();
 if(before.program!==expectedProgram)throw Object.assign(Error('Программа изменилась'),{actualState:before});
 try{validateLiveTime(before,minutes);}catch(e){e.actualState=before;throw e;}
 requireAck(await this.request(CMD.SET_COOK_TIME,[Math.floor(minutes/60),minutes%60]));
 const after=await this.status();
 if(after.mode!==5||!canChangeTemperature(after)||after.program!==before.program||after.sub!==before.sub||after.temp!==before.temp||after.keepWarm!==before.keepWarm||after.minutes!==minutes)throw Object.assign(Error('Изменение времени не подтверждено. Задано: '+after.minutes+' мин; поле таймера: '+after.timer+' мин. Проверьте дисплей прибора'),{actualState:after});
 return after;
 }
 async changeWarming(enabled,expectedProgram){
 const before=await this.status();
 if(typeof enabled!=='boolean'||before.program!==expectedProgram||!canChangeWarming(before))throw Object.assign(Error('Изменение автоподогрева сейчас недоступно'),{actualState:before});
 if(before.keepWarm===enabled)return before;
 // Physical indicator and original RMC22X implementation agree: 1=enabled.
 requireAck(await this.request(CMD.SET_WARMING,[enabled?1:0]));
 const after=await this.status();
 if(!canChangeWarming(after)||after.program!==before.program||after.sub!==before.sub||after.temp!==before.temp||after.keepWarm!==enabled||!(after.minutes===before.minutes||(before.mode===5&&after.mode===5&&after.minutes===before.minutes-1)))throw Object.assign(Error('Изменение автоподогрева не подтверждено. Проверьте дисплей прибора'),{actualState:after});
 return after;
 }
 async startDelayed(d,getDelay,stillCurrent=()=>true){
 validateDelay(d.program,getDelay());encodeProgram(d);
 if(!stillCurrent())throw Error('Операция отменена');
 const before=await this.status();
 if(!idle(before)||!stillCurrent())throw Object.assign(Error('Прибор не готов или операция отменена'),{actualState:before});
 const minutes=validateDelay(d.program,getDelay());
 const reply=await this.request(CMD.SET,encodeProgram(d));
 if(reply.length!==1)throw Error('Неожиданный ответ на установку программы');
 const selected=await this.status();
 if(!matches(selected,d)||selected.mode!==1)throw Object.assign(Error('Параметры программы не подтверждены. Запуск отменён'),{actualState:selected});
 if(!stillCurrent())throw Error('Операция отменена');
 requireAck(await this.request(CMD.SET_DELAY,[Math.floor(minutes/60),minutes%60]));
 const delay=await this.request(CMD.GET_DELAY);
 if(delay.length!==2||delay[0]>23||delay[1]>59||delay[0]*60+delay[1]!==minutes)throw Object.assign(Error('Отсрочка не подтверждена. Запуск отменён. Ответ 0x15: '+hex(delay)),{actualState:selected});
 const verified=await this.status();
 if(!matches(verified,d)||verified.mode!==1)throw Object.assign(Error('Параметры изменились. Запуск отменён'),{actualState:verified});
 if(!stillCurrent())throw Error('Операция отменена');
 requireAck(await this.request(CMD.START));
 const after=await this.status();
 if(after.mode!==2||after.program!==d.program||after.sub!==0||after.temp!==d.temp||after.keepWarm!==d.keepWarm||deviceFault(after)||after.locked||![minutes,minutes-1].includes(after.timer)||after.timer<1)throw Object.assign(Error('Отложенный запуск не подтверждён. Проверьте прибор и при необходимости отмените вручную'),{actualState:after});
 return after;
 }
 async startExpress(stillCurrent=()=>true){
 const before=await this.status();
 if(!idle(before)||!stillCurrent())throw Object.assign(Error('Прибор не готов'),{actualState:before});
 requireAck(await this.request(CMD.SELECT_PROGRAM,[10]));
 const selected=await this.status();
 const valid=s=>s.program===10&&s.sub===0&&!deviceFault(s)&&!s.locked&&!s.keepWarm;
 if(valid(selected)&&[3,5].includes(selected.mode))return selected;
 if(!valid(selected)||selected.mode!==1||!stillCurrent())throw Object.assign(Error('Выбор Экспресса не подтверждён. Запуск отменён'),{actualState:selected});
 requireAck(await this.request(CMD.START));
 const after=await this.status();
 if(!valid(after)||![3,5].includes(after.mode))throw Object.assign(Error('Запуск Экспресса не подтверждён. Проверьте прибор'),{actualState:after});
 return after;
 }
 async startReheat(stillCurrent=()=>true){
 const before=await this.status();
 if(!idle(before))throw Object.assign(Error('Разогрев доступен только в режиме ожидания или настройки'),{actualState:before});
 if(!stillCurrent())throw Error('Операция отменена');
 requireAck(await this.request(CMD.SELECT_PROGRAM,[REHEAT_PROGRAM]));
 const selected=await this.status();
 // Do not send START if selection itself started the heating mode.
 if(isReheating(selected)&&selected.temp===70&&!deviceFault(selected)&&!selected.locked)return selected;
 if(!idle(selected)||selected.mode!==1||selected.program!==REHEAT_PROGRAM||selected.sub!==0||selected.temp!==70||selected.keepWarm)throw Object.assign(Error('Выбор разогрева не подтверждён. Запуск отменён'),{actualState:selected});
 if(!stillCurrent())throw Error('Операция отменена');
 requireAck(await this.request(CMD.START));
 const after=await this.status();
 if(!isReheating(after)||after.temp!==70||deviceFault(after)||after.locked)throw Object.assign(Error('Запуск разогрева не подтверждён. Проверьте дисплей прибора'),{actualState:after});
 return after;
 }
 async stop(){requireAck(await this.request(CMD.STOP));const after=await this.status();if(![0,1].includes(after.mode)||deviceFault(after))throw Object.assign(Error('Остановка не подтверждена. Проверьте прибор'),{actualState:after});return after;}
}
