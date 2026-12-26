'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {prepareAndroidRelease}=require('../scripts/prepare-android-release.cjs');
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'truco-release-'));fs.mkdirSync(path.join(root,'android/app'),{recursive:true});
 fs.mkdirSync(path.join(root,'android/app/src/main'),{recursive:true});fs.writeFileSync(path.join(root,'android/app/src/main/AndroidManifest.xml'),'<manifest>\n</manifest>\n');
 fs.writeFileSync(path.join(root,'android/app/build.gradle'),'android { defaultConfig { applicationId "com.matiasmoranc.truco" } }');
 const key=path.join(root,'test.jks');fs.writeFileSync(key,'fixture');
 const firebase={project_info:{project_id:'truco-6553d'},client:[{client_info:{android_client_info:{package_name:'com.matiasmoranc.truco'}},oauth_client:[{client_type:3}]}]};
 return {root,firebase,env:{CM_KEYSTORE_PATH:key,CM_KEYSTORE_PASSWORD:'not-a-real-secret',CM_KEY_ALIAS:'upload',CM_KEY_PASSWORD:'fixture-secret',ANDROID_VERSION_CODE:'7',GOOGLE_SERVICES_JSON_BASE64:Buffer.from(JSON.stringify(firebase)).toString('base64')}};
}
test('Android release preserves application ID, reads secrets from environment and is idempotent',()=>{
 const h=fixture();try{
  assert.equal(prepareAndroidRelease(h.root,h.env),7);assert.equal(prepareAndroidRelease(h.root,h.env),7);
  const gradle=fs.readFileSync(path.join(h.root,'android/app/build.gradle'),'utf8'),config=fs.readFileSync(path.join(h.root,'android/app/truco-release.gradle'),'utf8');
  assert.equal(gradle.match(/apply from:/g).length,1);assert.match(config,/signingConfig signingConfigs.release/);assert.match(config,/targetSdkVersion < 36/);
  const manifest=fs.readFileSync(path.join(h.root,'android/app/src/main/AndroidManifest.xml'),'utf8');assert.equal(manifest.match(/RECORD_AUDIO/g).length,1);assert.equal(manifest.match(/MODIFY_AUDIO_SETTINGS/g).length,1);
  assert.equal(config.includes(h.env.CM_KEYSTORE_PASSWORD),false);assert.equal(config.includes(h.env.CM_KEY_PASSWORD),false);
 }finally{fs.rmSync(h.root,{recursive:true,force:true});}
});
test('Android release rejects missing signing data and invalid version codes before editing',()=>{
 const h=fixture();try{
  for(const code of ['0','-1','1.5','99999999999999999999'])assert.throws(()=>prepareAndroidRelease(h.root,{...h.env,ANDROID_VERSION_CODE:code}),/VERSION_CODE/);
  assert.throws(()=>prepareAndroidRelease(h.root,{...h.env,CM_KEYSTORE_PASSWORD:''}),/CM_KEYSTORE_PASSWORD/);
  assert.equal(fs.existsSync(path.join(h.root,'android/app/truco-release.gradle')),false);
 }finally{fs.rmSync(h.root,{recursive:true,force:true});}
});
test('Android release rejects Firebase projects/packages without a valid Google client',()=>{
 const h=fixture();try{
  for(const change of [f=>f.project_info.project_id='another',f=>f.client[0].client_info.android_client_info.package_name='another',f=>f.client[0].oauth_client=[]]){
   const f=structuredClone(h.firebase);change(f);
   assert.throws(()=>prepareAndroidRelease(h.root,{...h.env,GOOGLE_SERVICES_JSON_BASE64:Buffer.from(JSON.stringify(f)).toString('base64')}),/Firebase/);
  }
  assert.equal(fs.existsSync(path.join(h.root,'android/app/truco-release.gradle')),false);
 }finally{fs.rmSync(h.root,{recursive:true,force:true});}
});
test('Android release adds the loudspeaker plugin for voice calls and keeps the microphone optional',()=>{
 const h=fixture();try{
  const dir=path.join(h.root,'android/app/src/main/java/com/matiasmoranc/truco');fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'MainActivity.java'),'package com.matiasmoranc.truco;\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {}\n');
  prepareAndroidRelease(h.root,h.env);prepareAndroidRelease(h.root,h.env);
  const activity=fs.readFileSync(path.join(dir,'MainActivity.java'),'utf8'),plugin=fs.readFileSync(path.join(dir,'TrucoAudioPlugin.java'),'utf8');
  assert.match(activity,/registerPlugin\(TrucoAudioPlugin\.class\);\s*super\.onCreate/);
  assert.match(activity,/super\.onCreate\(savedInstanceState\);[^]*FLAG_KEEP_SCREEN_ON/);assert.match(activity,/import android\.view\.WindowManager;/);
  assert.match(plugin,/@CapacitorPlugin\(name = "TrucoAudio"\)/);assert.match(plugin,/public void speaker\(PluginCall call\)/);
  // Phones that move the audio back to the earpiece: the route is watched (Android 12+) and older ones use communication mode.
  assert.match(plugin,/addOnCommunicationDeviceChangedListener/);assert.match(plugin,/removeOnCommunicationDeviceChangedListener/);assert.match(plugin,/setMode\(AudioManager\.MODE_IN_COMMUNICATION\)[^]*setSpeakerphoneOn\(on\)/);
  assert.match(plugin,/TYPE_BUILTIN_SPEAKER/);assert.match(plugin,/isWiredHeadsetOn/);
  const manifest=fs.readFileSync(path.join(h.root,'android/app/src/main/AndroidManifest.xml'),'utf8');
  assert.equal(manifest.match(/android\.hardware\.microphone" android:required="false"/g).length,1);
  // The match photo's camera: allowed once, and never needed to install.
  assert.equal(manifest.match(/android\.permission\.CAMERA"/g).length,1);
  for(const name of ['camera','camera\\.autofocus'])assert.equal(manifest.match(new RegExp('android\\.hardware\\.'+name+'" android:required="false"','g')).length,1);
 }finally{fs.rmSync(h.root,{recursive:true,force:true});}
});
test('Android release stops if the generated project has no MainActivity.java',()=>{
 const h=fixture();try{
  fs.mkdirSync(path.join(h.root,'android/app/src/main/java/com/matiasmoranc/truco'),{recursive:true});
  assert.throws(()=>prepareAndroidRelease(h.root,h.env),/MainActivity/);
 }finally{fs.rmSync(h.root,{recursive:true,force:true});}
});
