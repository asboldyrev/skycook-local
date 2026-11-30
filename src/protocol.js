// Protocol reference: devbis/ble2mqtt (MIT), see THIRD_PARTY.md.
export const SERVICE='6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const TX='6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const RX='6e400003-b5a3-f393-e0a9-e50e24dcca9e';
export const CMD=Object.freeze({ VERSION:1, START:3, STOP:4, SET:5, STATUS:6, SELECT_PROGRAM:9, SET_TEMPERATURE:0x0b, SET_COOK_TIME:0x0c, SET_DELAY:0x14, GET_DELAY:0x15, SET_WARMING:0x16, SET_SOUND:0x3c, GET_SOUND:0x3d, SET_LOCK:0x3e, GET_LOCK:0x3f, AUTH:255 });
// Program mapping from upstream; time limits from RMC-M225S manual.
export const PROGRAMS=Object.freeze([
 [0,'Жарка',150,15,5,90,1], [1,'Рис / крупы',100,25,5,120,1],
 [2,'Мультиповар',100,30,2,720,1], [3,'Плов',110,60,5,120,1],
 [4,'На пару',100,25,5,120,1], [5,'Выпечка',140,60,5,240,1],
 [6,'Тушение',100,60,5,720,1], [7,'Суп',100,60,5,480,1],
 [8,'Молочная каша',100,30,5,90,1], [9,'Йогурт',40,480,5,720,5],
 [10,'Экспресс',100,30,30,30,1]
].map(([id,name,temp,minutes,min,max,step])=>Object.freeze({id,name,temp,minutes,min,max,step})));
export const REHEAT_PROGRAM=0x0b;
export const isReheating=s=>!!s&&s.program===REHEAT_PROGRAM&&s.mode===6;
export const STATES={0:'Ожидание',1:'Настройка программы',2:'Отложенный старт',3:'Нагрев',5:'Приготовление',6:'Подогрев',7:'Ошибка прибора'};
// Cooking timer presentation depends on state, not the selected program.
export function cookingTimer(s){
 if(s?.program===10)return null;
 if(s?.mode===2)return {minutes:s.timer,label:'Таймер отсрочки',hint:'До начала приготовления · ч:мин'};
 if(isReheating(s))return {minutes:s.timer,label:'Время разогрева',hint:'Прошло с начала разогрева · ч:мин'};
 if(!s||![3,5].includes(s.mode))return null;
 return {minutes:s.minutes,label:s.mode===3?'Время приготовления':'Осталось времени',hint:s.mode===3?'Предварительный нагрев · отсчёт ещё не начался':'По данным мультиварки · ч:мин'};
}
export const delayAllowed=program=>Number.isInteger(program)&&program>=1&&program<=9;
export function validateDelay(program,minutes){
 if(!delayAllowed(program))throw Error('Для этой программы отложенный старт недоступен');
 if(!Number.isInteger(minutes)||minutes<1||minutes>1439)throw Error('Отсрочка должна быть от 1 минуты до 23:59');
 return minutes;
}
// Return a concrete local date, not a repeating daily alarm.
export function nextClockTarget(clock,now=new Date()){
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock))throw Error('Выберите время запуска');
 const [h,m]=clock.split(':').map(Number);
 const target=new Date(now);target.setHours(h,m,0,0);
 if(target<=now){target.setDate(target.getDate()+1);target.setHours(h,m,0,0);}
 if(target.getHours()!==h||target.getMinutes()!==m)throw Error('Выбранное местное время не существует из-за перевода часов');
 return target;
}
export function delayUntil(target,now=new Date()){
 const minutes=Math.ceil((target.getTime()-now.getTime())/60000);
 if(!Number.isInteger(minutes)||minutes<1||minutes>1439)throw Error('Выбранное время вне допустимого интервала 1–1439 минут');
 return minutes;
}
export function deviceFault(s){
 if(!s)return null;
 const code=s.error;
 if(!code&&s.mode!==7&&!s.reservedErrorByte)return null;
 const names={1:'Слишком низкая температура',2:'Верхний датчик температуры не подключён',3:'Перегрев',4:'Приготовление без содержимого'};
 return {code,title:names[code]||'Неизвестная ошибка прибора',advice:'Прекратите использование, отключите прибор от сети, если это безопасно, и дайте ему остыть. Если ошибка сохраняется, обратитесь в сервис. Не разбирайте прибор.'};
}
export const idle=s=>s && [0,1].includes(s.mode) && !s.error && !s.reservedErrorByte && !s.locked;
export const active=s=>s && [2,3,5,6].includes(s.mode);
// Live temperature changes are limited to confirmed cooking states. The
// current program and its original duration must remain within safe limits.
export const canChangeTemperature=s=>!!s&&[3,5].includes(s.mode)&&!s.locked&&!s.error&&!s.reservedErrorByte&&s.program!==10&&!!PROGRAMS[s.program];
export const canChangeWarming=s=>canChangeTemperature(s)&&s.program!==9&&s.temp>=80;
export function validateLiveTemperature(s,temp){
 if(!canChangeTemperature(s))throw Error('Изменение температуры сейчас недоступно');
 if(!Number.isInteger(temp)||temp<35||temp>180)throw Error('Температура должна быть от 35 до 180 °C');
 if(temp>130&&s.minutes>120)throw Error('При температуре выше 130 °C время программы не должно превышать 2 часа');
 if(temp<80&&s.keepWarm)throw Error('При включённом автоподогреве температура ниже 80 °C недоступна');
 return temp;
}
// 0x0c is documented as cooker time by hassio-r4s and delay by BLE2MQTT.
 // Restrict experimental use to active cooking, never standby or delayed start.
export function validateLiveTime(s,minutes){
 if(!canChangeTemperature(s)||s.mode!==5)throw Error('Изменение времени доступно только во время приготовления');
 const p=PROGRAMS[s.program];
 if(!Number.isInteger(minutes)||minutes<p.min||minutes>p.max||(s.temp>130&&minutes>120))throw Error('Недопустимое время приготовления');
 return minutes;
}
export const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(' ');
export function keyBytes(key){if(!/^[0-9a-f]{16}$/i.test(key)) throw Error('Ключ должен содержать 16 HEX-символов');return Uint8Array.from(key.match(/../g),x=>parseInt(x,16));}
export function frame(seq,cmd,data=[]){return Uint8Array.of(0x55,seq,cmd,...data,0xaa);}
export function decodeFrame(bytes){if(bytes.length<4||bytes[0]!==0x55||bytes.at(-1)!==0xaa) return null;return {seq:bytes[1],cmd:bytes[2],data:bytes.slice(3,-1)};}
export function parseStatus(d){if(d.length!==16)throw Error(`Неизвестный формат состояния: ${d.length} байт`);if(d[8]!==7&&((!PROGRAMS[d[0]]&&!(d[0]===REHEAT_PROGRAM&&[1,6].includes(d[8])))||![0,1,2,3].includes(d[1])||![0,1].includes(d[7])||!(d[8] in STATES)||d[4]>59||d[6]>59||![0,1].includes(d[9])||![0,1].includes(d[10])))throw Error('Неизвестные значения состояния');return {program:d[0],sub:d[1],temp:d[2],minutes:d[3]*60+d[4],timer:d[5]*60+d[6],keepWarm:d[0]!==REHEAT_PROGRAM&&d[0]!==9&&d[0]!==10&&d[2]>=80&&d[7]===1,mode:d[8],locked:!!d[9],sound:!!d[10],error:d[15],reservedErrorByte:d[14]};}
export function validate(d){const p=PROGRAMS[d.program];if(!p||!Number.isInteger(d.program)||p.id===10)throw Error('Экспресс пока не поддерживается для запуска');if(!Number.isInteger(d.temp)||(p.id===2?(d.temp<35||d.temp>180):d.temp!==p.temp))throw Error('Недопустимая температура');if(!Number.isInteger(d.minutes)||d.minutes<p.min||d.minutes>p.max||d.minutes%p.step!==0||(p.id===2&&d.temp>130&&d.minutes>120))throw Error('Недопустимое время приготовления');if(typeof d.keepWarm!=='boolean'||(d.keepWarm&&(d.temp<80||d.program===9)))throw Error('Автоподогрев недоступен при этой температуре');return p;}
export function encodeProgram(d,delay=0){validate(d);if(delay!==0)validateDelay(d.program,delay);return Uint8Array.of(d.program,0,d.temp,Math.floor(d.minutes/60),d.minutes%60,Math.floor(delay/60),delay%60,d.keepWarm?1:0);}
export function matches(s,d){return idle(s)&&s.program===d.program&&s.sub===0&&s.temp===d.temp&&s.minutes===d.minutes&&s.keepWarm===d.keepWarm;}
export function requireAck(data){if(data.length!==1||data[0]===0)throw Error('Мультиварка не подтвердила команду');}

export function localClock(now=new Date()){return String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');}
export function intervalMinutes(value){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error('Введите интервал ЧЧ:ММ');const [h,m]=value.split(':').map(Number);return h*60+m;}
