package local.skycook.controller;

import android.app.*;
import android.content.*;
import android.os.*;
import android.bluetooth.*;
import java.util.UUID;
import java.util.Arrays;

public class CookerService extends Service {
 static CookerService instance;
 static final String CHANNEL="cooker_monitor", EVENTS="cooker_events";
 static final UUID SERVICE=UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e"), TX=UUID.fromString("6e400002-b5a3-f393-e0a9-e50e24dcca9e"), RX=UUID.fromString("6e400003-b5a3-f393-e0a9-e50e24dcca9e");
 final Handler h=new Handler(Looper.getMainLooper());
 PowerManager.WakeLock wakeLock;
 BluetoothGatt gatt; BluetoothGattCharacteristic tx;
 boolean ready=false, authorized=false, foreground=true, leased=false, events=true, writing=false;
 int seq=0, previous=-1, previousFault=-1;
 byte[] pending; Reply reply;
 interface Reply {void done(byte[] data,String error);}
 final Runnable timeout=()->{finish(null,"Нет ответа BLE");close(true);};
 final Runnable poll=new Runnable(){public void run(){if(ready&&authorized&&!foreground&&!leased&&pending==null&&!writing)request(new byte[]{85,(byte)(seq++%101),6,(byte)170},(d,e)->{});h.postDelayed(this,4000);}};
 @Override public void onCreate(){super.onCreate();instance=this;wakeLock=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"SkyCook:BLE");wakeLock.setReferenceCounted(false);wakeLock.acquire();NotificationManager n=getSystemService(NotificationManager.class);n.createNotificationChannel(new NotificationChannel(CHANNEL,"Мониторинг мультиварки",NotificationManager.IMPORTANCE_LOW));n.createNotificationChannel(new NotificationChannel(EVENTS,"События мультиварки",NotificationManager.IMPORTANCE_DEFAULT));h.postDelayed(poll,4000);}
 Notification notification(String title,String body,String channel,boolean ongoing){Intent i=getPackageManager().getLaunchIntentForPackage(getPackageName());PendingIntent pi=PendingIntent.getActivity(this,0,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);return new Notification.Builder(this,channel).setSmallIcon(android.R.drawable.ic_menu_info_details).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(pi).setOngoing(ongoing).setOnlyAlertOnce(ongoing).build();}
 void show(String title,String body){getSystemService(NotificationManager.class).notify(1,notification(title,body,CHANNEL,true));}
 @Override public int onStartCommand(Intent i,int flags,int id){getSystemService(NotificationManager.class).cancel(3);startForeground(1,notification("SkyCook Local","Подключение к мультиварке",CHANNEL,true));return START_NOT_STICKY;}
 @Override public IBinder onBind(Intent i){return null;}
 void event(String title,String body){if(events)getSystemService(NotificationManager.class).notify(2,notification(title,body,EVENTS,false));}
 void connect(String id,Reply cb){if(gatt!=null){cb.done(null,"Уже подключено");return;}reply=cb;try{BluetoothManager bm=getSystemService(BluetoothManager.class);gatt=bm.getAdapter().getRemoteDevice(id).connectGatt(this,false,callback,BluetoothDevice.TRANSPORT_LE);h.postDelayed(timeout,15000);}catch(Exception e){finish(null,e.toString());close(false);}}
 final BluetoothGattCallback callback=new BluetoothGattCallback(){
 @Override public void onConnectionStateChange(BluetoothGatt g,int status,int state){h.post(()->{if(g!=gatt)return;if(status!=0||state==BluetoothProfile.STATE_DISCONNECTED){close(true);return;}if(state==BluetoothProfile.STATE_CONNECTED&&!g.discoverServices())close(true);});}
 @Override public void onServicesDiscovered(BluetoothGatt g,int status){h.post(()->{if(g!=gatt)return;try{BluetoothGattService s=g.getService(SERVICE);if(status!=0||s==null)throw new Exception("Сервис не найден");tx=s.getCharacteristic(TX);BluetoothGattCharacteristic rx=s.getCharacteristic(RX);if(tx==null||rx==null)throw new Exception("Характеристики не найдены");tx.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);tx.setValue(new byte[]{1,0});if(!g.writeCharacteristic(tx))throw new Exception("Инициализация BLE");}catch(Exception e){finish(null,e.toString());close(true);}});}
 @Override public void onCharacteristicWrite(BluetoothGatt g,BluetoothGattCharacteristic c,int status){h.post(()->{if(g!=gatt)return;writing=false;if(status!=0){close(true);return;}if(!ready){try{BluetoothGattCharacteristic rx=g.getService(SERVICE).getCharacteristic(RX);BluetoothGattDescriptor d=rx.getDescriptor(UUID.fromString("00002902-0000-1000-8000-00805f9b34fb"));if(d==null||!g.setCharacteristicNotification(rx,true))throw new Exception("RX");d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);if(!g.writeDescriptor(d))throw new Exception("CCCD");}catch(Exception e){close(true);}}});}
 @Override public void onDescriptorWrite(BluetoothGatt g,BluetoothGattDescriptor d,int status){h.post(()->{if(g!=gatt)return;if(status!=0){close(true);return;}ready=true;finish(new byte[0],null);});}
 @Override public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c){byte[] data=c.getValue().clone();h.post(()->received(g,data));}
 };
 void received(BluetoothGatt g,byte[] d){if(g!=gatt||pending==null||d.length<4||d[0]!=85||d[d.length-1]!=(byte)170||d[1]!=pending[1]||d[2]!=pending[2])return;int cmd=d[2]&255;if(cmd==255&&d.length==5&&d[3]==1)authorized=true;if(cmd==6)status(Arrays.copyOfRange(d,3,d.length-1));finish(d,null);}
 void request(byte[] packet,Reply cb){if(!ready||pending!=null||writing){cb.done(null,"BLE занят или отключён");return;}pending=packet;reply=cb;try{tx.setValue(packet);writing=true;if(!gatt.writeCharacteristic(tx))throw new Exception("BLE write");h.postDelayed(timeout,5000);}catch(Exception e){finish(null,e.toString());close(true);}}
 void finish(byte[] data,String error){h.removeCallbacks(timeout);Reply cb=reply;reply=null;pending=null;if(cb!=null)cb.done(data,error);}
 void status(byte[] d){if(d.length!=16||(d[8]!=7&&((d[0]&255)>11||(d[1]&255)>3||(d[4]&255)>59||(d[6]&255)>59||(d[7]&255)>1||(d[9]&255)>1||(d[10]&255)>1))){show("SkyCook Local","Состояние неизвестно");return;}int p=d[0]&255,m=d[8]&255,err=d[15]&255;String[] programs={"Жарка","Рис / крупы","Мультиповар","Плов","На пару","Выпечка","Тушение","Суп","Молочная каша","Йогурт","Экспресс","Разогрев"};String mode;switch(m){case 0:mode="Ожидание";break;case 1:mode="Настройка";break;case 2:mode="Отложенный старт";break;case 3:mode="Нагрев";break;case 5:mode="Приготовление";break;case 6:mode=p==11?"Разогрев":"Подогрев";break;case 7:mode="Ошибка прибора";break;default:show("SkyCook Local","Состояние неизвестно");return;}if(err!=0||d[14]!=0)mode="Ошибка прибора";String body=mode;if(m>=2&&m<=6&&p<programs.length&&err==0&&d[14]==0){body=programs[p]+" · "+mode+" · "+(d[2]&255)+" °C";if(p!=10&&(m==2||m==5||m==3||(m==6&&p==11))){int j=(m==2||m==6)?5:3;body+=" · "+String.format(java.util.Locale.ROOT,"%02d:%02d",d[j]&255,d[j+1]&255);}}show("SkyCook Local",body);if(m==7||err!=0||d[14]!=0){if(previous!=7||previousFault!=err)event("Ошибка мультиварки","Код "+err+". Проверьте прибор.");}else if(previous==2&&(m==3||m==5))event("Начало приготовления",body);else if((previous==3||previous==5)&&m==6)event("Перешла на подогрев",body);else if((previous==2||previous==3||previous==5||previous==6)&&m==0)event("Программа остановлена или завершена","Проверьте мультиварку");previous=(err!=0||d[14]!=0)?7:m;previousFault=err;}
 void close(boolean lost){boolean was=gatt!=null;ready=false;authorized=false;writing=false;leased=false;BluetoothGatt old=gatt;gatt=null;finish(null,"Связь потеряна");if(old!=null){try{old.disconnect();old.close();}catch(Exception ignored){}}if(lost&&was){getSystemService(NotificationManager.class).notify(3,notification("Связь потеряна","Состояние неизвестно. Проверьте прибор.",CHANNEL,false));event("Связь потеряна","Состояние неизвестно. Приготовление может продолжаться.");CookerPlugin.lost();}stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();}
 @Override public void onDestroy(){h.removeCallbacksAndMessages(null);if(wakeLock!=null&&wakeLock.isHeld())wakeLock.release();if(gatt!=null){try{gatt.disconnect();gatt.close();}catch(Exception ignored){}gatt=null;}if(instance==this)instance=null;super.onDestroy();}
}
