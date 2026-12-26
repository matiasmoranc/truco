'use strict';
const fs=require('node:fs'),path=require('node:path');
const MAIN_ACTIVITY=`package com.matiasmoranc.truco;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TrucoAudioPlugin.class);
        super.onCreate(savedInstanceState);
        // The screen stays on while the game is in front, as on the web (screen-awake.js).
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
}
`;
const AUDIO_PLUGIN=`package com.matiasmoranc.truco;

import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Voice calls: WebRTC audio goes to the earpiece, like a phone call. This moves it to the
// loudspeaker while a call is on, unless headphones or Bluetooth are in use. Some phones move the
// audio back to the earpiece when the call audio starts, so on Android 12+ the route is watched
// and put back on the loudspeaker while the call lasts.
@CapacitorPlugin(name = "TrucoAudio")
public class TrucoAudioPlugin extends Plugin {
    private boolean wanted = false;
    private Object listener = null;

    @PluginMethod
    public void speaker(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> { wanted = on; route(on); call.resolve(); });
    }

    private boolean external(int type) {
        return type == AudioDeviceInfo.TYPE_WIRED_HEADSET || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
            || type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
            || type == AudioDeviceInfo.TYPE_USB_HEADSET || (Build.VERSION.SDK_INT >= 31 && type == AudioDeviceInfo.TYPE_BLE_HEADSET);
    }

    private void route(boolean on) {
        AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (audio == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (!on) {
                    if (listener != null) { audio.removeOnCommunicationDeviceChangedListener((AudioManager.OnCommunicationDeviceChangedListener) listener); listener = null; }
                    audio.clearCommunicationDevice();
                    return;
                }
                if (audio.getMode() != AudioManager.MODE_IN_COMMUNICATION) audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
                if (listener == null) {
                    AudioManager.OnCommunicationDeviceChangedListener watch = device -> {
                        if (wanted && device != null && device.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) route(true);
                    };
                    audio.addOnCommunicationDeviceChangedListener(getContext().getMainExecutor(), watch);
                    listener = watch;
                }
                AudioDeviceInfo current = audio.getCommunicationDevice();
                if (current != null && external(current.getType())) return;
                for (AudioDeviceInfo device : audio.getAvailableCommunicationDevices()) {
                    if (external(device.getType())) return;
                }
                for (AudioDeviceInfo device : audio.getAvailableCommunicationDevices()) {
                    if (device.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) { audio.setCommunicationDevice(device); return; }
                }
            } else {
                if (on && (audio.isWiredHeadsetOn() || audio.isBluetoothScoOn() || audio.isBluetoothA2dpOn())) return;
                // Older Android only moves call audio to the loudspeaker in communication mode.
                if (on && audio.getMode() != AudioManager.MODE_IN_COMMUNICATION) audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
                audio.setSpeakerphoneOn(on);
            }
        } catch (RuntimeException ignored) {
            // Best effort: if the route cannot change, the call keeps working on the earpiece.
        }
    }
}
`;
function prepareAndroidRelease(root,env=process.env){
 const app=path.join(root,'android/app'),gradle=path.join(app,'build.gradle');
 for(const key of ['CM_KEYSTORE_PATH','CM_KEYSTORE_PASSWORD','CM_KEY_ALIAS','CM_KEY_PASSWORD','ANDROID_VERSION_CODE'])if(!env[key])throw new Error('Falta '+key+' para preparar Android firmado.');
 const code=Number(env.ANDROID_VERSION_CODE);
 if(!/^\d+$/.test(env.ANDROID_VERSION_CODE)||!Number.isSafeInteger(code)||code<1||code>2100000000)throw new Error('ANDROID_VERSION_CODE debe ser un entero positivo y mayor que el publicado.');
 if(!fs.existsSync(env.CM_KEYSTORE_PATH))throw new Error('No se encontró la clave de firma configurada.');
 const encoded=env.GOOGLE_SERVICES_JSON_BASE64;
 let firebase;
 try{firebase=encoded?JSON.parse(Buffer.from(encoded,'base64').toString('utf8')):JSON.parse(fs.readFileSync(path.join(app,'google-services.json'),'utf8'));}catch{throw new Error('Falta un google-services.json válido o GOOGLE_SERVICES_JSON_BASE64.');}
 const client=firebase.client?.find(c=>c.client_info?.android_client_info?.package_name==='com.matiasmoranc.truco');
 if(firebase.project_info?.project_id!=='truco-6553d'||!client)throw new Error('El archivo Firebase debe corresponder a truco-6553d y com.matiasmoranc.truco.');
 if(!client.oauth_client?.some(c=>c.client_type===3))throw new Error('El archivo Firebase necesita un cliente OAuth web para Google.');
 let source=fs.readFileSync(gradle,'utf8');
 if(!source.includes('com.matiasmoranc.truco'))throw new Error('El proyecto Android tiene otro identificador.');
 const marker="apply from: 'truco-release.gradle'";
 if(!source.includes(marker))source+='\n'+marker+'\n';
 const config=`// Generated without embedding signing secrets.\nandroid {\n    defaultConfig {\n        versionCode Integer.parseInt(System.getenv('ANDROID_VERSION_CODE'))\n        versionName '1.0.25'\n    }\n    signingConfigs {\n        release {\n            storeFile file(System.getenv('CM_KEYSTORE_PATH'))\n            storePassword System.getenv('CM_KEYSTORE_PASSWORD')\n            keyAlias System.getenv('CM_KEY_ALIAS')\n            keyPassword System.getenv('CM_KEY_PASSWORD')\n        }\n    }\n    buildTypes {\n        release {\n            signingConfig signingConfigs.release\n        }\n    }\n}\nif (rootProject.ext.targetSdkVersion < 36 || rootProject.ext.compileSdkVersion < 36) {\n    throw new GradleException('Google Play requiere target/compile SDK 36 o superior para esta version.')\n}\n`;
 // Voice calls at a table: the microphone (the WebView asks for it only when a call starts). The match photo: the
 // game's own camera, asked for only when taking one.
 const manifest=path.join(app,'src/main/AndroidManifest.xml');
 if(fs.existsSync(manifest)){
  let xml=fs.readFileSync(manifest,'utf8');
  for(const name of ['android.permission.RECORD_AUDIO','android.permission.MODIFY_AUDIO_SETTINGS','android.permission.CAMERA'])if(!xml.includes('"'+name+'"'))xml=xml.replace(/\s*<\/manifest>/,'\n    <uses-permission android:name="'+name+'" />\n</manifest>');
  // Microphone and camera are optional: phones and tablets without them can still install the app.
  for(const name of ['android.hardware.microphone','android.hardware.camera','android.hardware.camera.autofocus'])if(!xml.includes('"'+name+'"'))xml=xml.replace(/\s*<\/manifest>/,'\n    <uses-feature android:name="'+name+'" android:required="false" />\n</manifest>');
  fs.writeFileSync(manifest,xml);
 }
 // Voice calls: Android sends WebRTC audio to the earpiece, like a phone call. MainActivity registers a plugin that lets
 // voice-call.js move it to the loudspeaker (the TrucoAudio plugin), unless headphones are in use.
 const javaDir=path.join(app,'src/main/java/com/matiasmoranc/truco');
 if(fs.existsSync(path.join(javaDir,'MainActivity.java'))){
  fs.writeFileSync(path.join(javaDir,'MainActivity.java'),MAIN_ACTIVITY);fs.writeFileSync(path.join(javaDir,'TrucoAudioPlugin.java'),AUDIO_PLUGIN);
 } else if(fs.existsSync(javaDir))throw new Error('No se encontró MainActivity.java para el altavoz de las llamadas.');
 fs.writeFileSync(path.join(app,'google-services.json'),JSON.stringify(firebase,null,2));
 fs.writeFileSync(path.join(app,'truco-release.gradle'),config);fs.writeFileSync(gradle,source);
 return code;
}
if(require.main===module){try{const code=prepareAndroidRelease(path.resolve(__dirname,'..'));console.log('Android preparado para generar AAB firmado. Version '+code+'. Las credenciales no se imprimen.');}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={prepareAndroidRelease};
