package local.skycook.controller;
import android.Manifest;
import android.content.Intent;
import android.os.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;

@CapacitorPlugin(name="CookerNative",permissions={@Permission(alias="notifications",strings={Manifest.permission.POST_NOTIFICATIONS})})
public class CookerPlugin extends Plugin {
 static CookerPlugin current;
 final Handler h=new Handler(Looper.getMainLooper());
 @Override public void load(){current=this;}
 static void lost(boolean retrying){JSObject o=new JSObject();o.put("retrying",retrying);if(current!=null)current.notifyListeners("lost",o,false);}
 static boolean systemBack(){if(current==null||!current.hasListeners("systemBack"))return false;current.notifyListeners("systemBack",new JSObject(),false);return true;}
 @PluginMethod public void backgroundApp(PluginCall c){getActivity().runOnUiThread(()->{getActivity().moveTaskToBack(true);c.resolve();});}
 static void restored(){if(current!=null)current.notifyListeners("restored",new JSObject(),false);}
 @PluginMethod public void notificationPermission(PluginCall c){if(Build.VERSION.SDK_INT<33||getPermissionState("notifications")==PermissionState.GRANTED)c.resolve();else requestPermissionForAlias("notifications",c,"permissionResult");}
 @PermissionCallback private void permissionResult(PluginCall c){c.resolve();}
 @PluginMethod public void connect(PluginCall c){String id=c.getString("id");if(id==null){c.reject("Нет адреса");return;}h.post(()->startConnection(c,id,0));}
 void startConnection(PluginCall c,String id,int attempt){CookerService s=CookerService.instance;if(s!=null&&s.closing){if(attempt>=40){c.reject("Предыдущее соединение ещё закрывается");return;}h.postDelayed(()->startConnection(c,id,attempt+1),100);return;}try{getContext().startForegroundService(new Intent(getContext(),CookerService.class));waitService(c,id,0);}catch(Exception e){c.reject(e.toString());}}
 void waitService(PluginCall c,String id,int attempt){CookerService s=CookerService.instance;if(s==null){if(attempt>=40){c.reject("Сервис не запущен");return;}h.postDelayed(()->waitService(c,id,attempt+1),100);return;}if(s.closing){startConnection(c,id,0);return;}s.connect(id,(d,e)->{if(e!=null)c.reject(e);else c.resolve();});}
 @PluginMethod public void exchange(PluginCall c){h.post(()->{CookerService s=CookerService.instance;if(s==null){c.reject("Нет соединения");return;}try{JSArray a=c.getArray("bytes");byte[] p=new byte[a.length()];for(int i=0;i<p.length;i++)p[i]=(byte)a.getInt(i);if(p.length<4||p[0]!=85||p[p.length-1]!=(byte)170)throw new Exception("Некорректный кадр");exchangeWhenFree(s,c,p,0);}catch(Exception e){c.reject(e.toString());}});}
 void exchangeWhenFree(CookerService s,PluginCall c,byte[] p,int attempt){if(s!=CookerService.instance||!s.ready||s.recovering){c.reject("Нет соединения");return;}if(s.pending!=null||s.writing){if(attempt>=100){c.reject("BLE занят");return;}h.postDelayed(()->exchangeWhenFree(s,c,p,attempt+1),50);return;}byte original=p[1];p[1]=(byte)(s.seq++%101);s.request(p,(d,e)->{if(e!=null){c.reject(e);return;}d[1]=original;JSArray a=new JSArray();for(byte v:d)a.put(v&255);JSObject out=new JSObject();out.put("bytes",a);c.resolve(out);});}
 @PluginMethod public void lease(PluginCall c){h.post(()->{CookerService s=CookerService.instance;if(s==null||!s.ready||s.recovering){c.reject("Нет соединения");return;}s.leased=Boolean.TRUE.equals(c.getBoolean("enabled"));c.resolve();});}
 @PluginMethod public void settings(PluginCall c){h.post(()->{CookerService s=CookerService.instance;if(s!=null){s.events=Boolean.TRUE.equals(c.getBoolean("events"));s.autoReconnect=Boolean.TRUE.equals(c.getBoolean("reconnect"));if(!s.autoReconnect&&s.recovering){s.close(false);lost(false);}}c.resolve();});}
 @PluginMethod public void disconnect(PluginCall c){h.post(()->{CookerService s=CookerService.instance;if(s!=null)s.close(false);c.resolve();});}
 @Override protected void handleOnPause(){h.post(()->{if(CookerService.instance!=null)CookerService.instance.foreground=false;});}
 @Override protected void handleOnResume(){h.post(()->{if(CookerService.instance!=null)CookerService.instance.foreground=true;});}
 @Override protected void handleOnDestroy(){h.post(()->{if(CookerService.instance!=null)CookerService.instance.close(false);if(current==this)current=null;});}
}
