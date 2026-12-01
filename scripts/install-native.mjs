import fs from 'node:fs';
const base='android/app/src/main';
const java=base+'/java/local/skycook/controller';
fs.mkdirSync(java,{recursive:true});
for(const file of ['CookerService.java','CookerPlugin.java'])fs.copyFileSync('native/android/'+file,java+'/'+file);
fs.writeFileSync(java+'/MainActivity.java',`package local.skycook.controller;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import androidx.activity.OnBackPressedCallback;
public class MainActivity extends BridgeActivity {
 @Override public void onCreate(Bundle state){registerPlugin(CookerPlugin.class);super.onCreate(state);getOnBackPressedDispatcher().addCallback(this,new OnBackPressedCallback(true){@Override public void handleOnBackPressed(){if(!CookerPlugin.systemBack())moveTaskToBack(true);}});}
}
`);
const path=base+'/AndroidManifest.xml';
let xml=fs.readFileSync(path,'utf8');
if(!xml.includes('android:name=".CookerService"'))xml=xml.replace('</application>','<service android:name=".CookerService" android:exported="false" android:foregroundServiceType="connectedDevice" />\n</application>');
for(const p of ['FOREGROUND_SERVICE','FOREGROUND_SERVICE_CONNECTED_DEVICE','POST_NOTIFICATIONS','WAKE_LOCK'])if(!xml.includes('android.permission.'+p+'"'))xml=xml.replace('</manifest>','<uses-permission android:name="android.permission.'+p+'" />\n</manifest>');
fs.writeFileSync(path,xml);
