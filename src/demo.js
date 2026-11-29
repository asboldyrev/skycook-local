import {CMD,decodeFrame,frame} from './protocol.js';
export class DemoTransport {
 constructor(){this.data=Uint8Array.of(7,0,100,1,0,0,0,1,0,0,1,0,0,0,0,0);}
 async connect(receive,disconnected){this.receive=receive;this.disconnected=disconnected;this.connected=true;}
 async disconnect(){this.connected=false;this.disconnected?.();}
 async write(bytes){if(!this.connected)throw Error('Демо отключено');const f=decodeFrame(bytes);if(!f)throw Error('Неверный кадр');let response=[1];switch(f.cmd){case CMD.VERSION:response=[1,0];break;case CMD.STATUS:response=this.data;break;case CMD.SET:this.data.set(f.data);this.data[8]=1;response=[0];break;case CMD.SET_TEMPERATURE:if([3,5].includes(this.data[8])&&f.data.length===1)this.data[2]=f.data[0];else response=[0];break;case CMD.SET_COOK_TIME:if(this.data[8]===5&&f.data.length===2){this.data[3]=f.data[0];this.data[4]=f.data[1];this.data[5]=f.data[0];this.data[6]=f.data[1];}else response=[0];break;case CMD.SET_WARMING:if([3,5].includes(this.data[8])&&this.data[0]<9&&this.data[2]>=80&&f.data.length===1&&[0,1].includes(f.data[0]))this.data[7]=f.data[0]===1?0:1;else response=[0];break;case CMD.START:this.data[8]=5;break;case CMD.STOP:this.data[8]=0;break;case CMD.AUTH:break;default:response=[0];}this.receive(frame(f.seq,f.cmd,response));}
}
