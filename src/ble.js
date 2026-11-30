import {registerPlugin} from '@capacitor/core';
import {BleClient} from '@capacitor-community/bluetooth-le';
const Cooker=registerPlugin('CookerNative');
export class NativeTransport {
 constructor(id){this.id=id;this.connected=false;}
 static async initialize(){await BleClient.initialize();if(!await BleClient.isEnabled())throw Error('Включите Bluetooth на телефоне');}
 static async scan(onDevice){await BleClient.requestLEScan({allowDuplicates:true},r=>{const name=r.localName||r.device.name||'';if(/RFS-KMC002|RMC[- ]?M225S/i.test(name))onDevice({id:r.device.deviceId,name,rssi:r.rssi});});}
 static async stopScan(){await BleClient.stopLEScan();}
 async connect(receive,disconnected,restored){this.receive=receive;this.listener=await Cooker.addListener('lost',({retrying})=>{this.connected=false;disconnected(retrying);});this.restoredListener=await Cooker.addListener('restored',()=>{this.connected=true;restored?.();});try{await Cooker.notificationPermission();await Cooker.connect({id:this.id});this.connected=true;}catch(e){await this.disconnect();throw e;}}
 async lease(enabled){await Cooker.lease({enabled});}
 async settings(events,reconnect){await Cooker.settings({events,reconnect});}
 async write(bytes){if(!this.connected)throw Error('Bluetooth отключён');const result=await Cooker.exchange({bytes:Array.from(bytes)});this.receive(Uint8Array.from(result.bytes));}
 async disconnect(){this.connected=false;try{await Cooker.disconnect();}finally{await this.listener?.remove();await this.restoredListener?.remove();}}
}
