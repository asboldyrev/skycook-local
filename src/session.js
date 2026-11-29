import {CMD,frame,decodeFrame,parseStatus,encodeProgram,matches,idle,active,requireAck,hex} from './protocol.js';
// Transport-independent request/reply engine. No automatic retries of writes.
export class Session {
 constructor(transport,log=()=>{}){this.transport=transport;this.log=log;this.seq=0;this.pending=null;this.closed=false;}
 receive(bytes){const f=decodeFrame(bytes);this.log(`RX ${hex(bytes)}`);const p=this.pending;if(!f||!p||p.seq!==f.seq||p.cmd!==f.cmd)return; p.finish(null,f.data);}
 close(){this.closed=true;this.pending?.finish(Error('Соединение потеряно'));}
 async request(cmd,payload=[],timeout=5000){if(this.closed)throw Error('Соединение закрыто');if(this.pending)throw Error('Другая команда выполняется');const seq=this.seq;this.seq=(seq+1)%101;const packet=frame(seq,cmd,payload);this.log(cmd===CMD.AUTH?'TX авторизация (ключ скрыт)':`TX ${hex(packet)}`);return new Promise((resolve,reject)=>{let timer;const p={seq,cmd,finish:(error,data)=>{if(this.pending!==p)return;clearTimeout(timer);this.pending=null;error?reject(error):resolve(data);}};this.pending=p;timer=setTimeout(()=>p.finish(Error(`Нет ответа на команду 0x${cmd.toString(16)}`)),timeout);Promise.resolve().then(()=>{if(this.pending!==p)return;return this.transport.write(packet);}).catch(e=>p.finish(e));});}
 async login(key){requireAck(await this.request(CMD.AUTH,key));}
 async status(){return parseStatus(await this.request(CMD.STATUS));}
 async configure(d){const before=await this.status();if(!idle(before))throw Error('Мультиварка не в режиме ожидания, заблокирована или сообщает об ошибке');const response=await this.request(CMD.SET,encodeProgram(d));if(response.length!==1)throw Error('Неожиданный ответ на установку программы'); // Some RMC-M200 firmware returns zero even on success; readback is authoritative.
 const state=await this.status();if(!matches(state,d))throw Error('Параметры не совпали с ответом мультиварки. Запуск отменён');return state;}
 async start(d){const before=await this.status();if(!matches(before,d))throw Error('Параметры изменились. Примените программу снова');requireAck(await this.request(CMD.START));const after=await this.status();if(!active(after))throw Error('Запуск не подтверждён состоянием. Проверьте панель прибора');return after;}
 async stop(){requireAck(await this.request(CMD.STOP));const after=await this.status();if(![0,1].includes(after.mode))throw Error('Остановка не подтверждена. Используйте кнопку отмены на приборе');return after;}
}
