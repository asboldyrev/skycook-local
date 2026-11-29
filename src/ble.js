import {BleClient,numbersToDataView} from '@capacitor-community/bluetooth-le';
import {SERVICE,TX,RX} from './protocol.js';
export class NativeTransport {
 constructor(id){this.id=id;this.connected=false;}
 static async initialize(){await BleClient.initialize();if(!await BleClient.isEnabled())throw Error('Включите Bluetooth на телефоне');}
 static async scan(onDevice){await BleClient.requestLEScan({allowDuplicates:true},r=>{const name=r.localName||r.device.name||'';if(/RFS-KMC002|RMC[- ]?M225S/i.test(name))onDevice({id:r.device.deviceId,name,rssi:r.rssi});});}
 static async stopScan(){await BleClient.stopLEScan();}
 async connect(receive,disconnected){await BleClient.connect(this.id,()=>{this.connected=false;disconnected();});this.connected=true;const services=await BleClient.getServices(this.id);const service=services.find(s=>s.uuid.toLowerCase()===SERVICE);if(!service||![TX,RX].every(id=>service.characteristics.some(c=>c.uuid.toLowerCase()===id)))throw Error('Устройство не имеет ожидаемых характеристик Ready for Sky');await this.write(Uint8Array.of(1,0));await BleClient.startNotifications(this.id,SERVICE,RX,v=>receive(new Uint8Array(v.buffer,v.byteOffset,v.byteLength)));}
 async write(bytes){if(!this.connected)throw Error('Bluetooth отключён');await BleClient.write(this.id,SERVICE,TX,numbersToDataView(Array.from(bytes)));}
 async disconnect(){if(this.connected){this.connected=false;try{await BleClient.stopNotifications(this.id,SERVICE,RX);}catch{}await BleClient.disconnect(this.id);}}
}
