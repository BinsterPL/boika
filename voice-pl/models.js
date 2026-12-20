'use strict';
const fs=require('fs'),cp=require('child_process'),crypto=require('crypto');
const root='/var/opt/bimmer-voice-pl/state';
const sha={tts:'08721baf27d13d461f6be6eed9a65277e70d68234ff484fd8b9897b222cdcb6d',lib:'25e025093c4399d7278f543568ed8cc5460ac3a4bf48c23673ace1e25d26619f',
 pl:'c4cd16498ea544f446f9e9a55cbd602b71cfe5a2b6f2b0834d81e1b6fce15f0d'};
const network=require('./network'),options=network.options();
function download(key){
 return new Promise((resolve,reject)=>{
  const uid=network.pickUid(options);
  if(!uid)throw Error('Brak MGU Uplink UID');
  const dest=root+'/'+key+'.zip',tmp=dest+'.part';
  const w=fs.createWriteStream(tmp,{mode:0o600});
  const proc=cp.spawn(process.execPath,[__dirname+'/fetch.js',key],{uid,gid:uid,stdio:['ignore','pipe','ignore']});
  let bytes=0,ended=false,exit=null,failed=false;
  const timer=setTimeout(()=>proc.kill('SIGKILL'),300000),h=crypto.createHash('sha256');
  function fail(){
   if(failed)return;failed=true;clearTimeout(timer);proc.kill();w.destroy();
   try{fs.unlinkSync(tmp);}catch(e){} reject(Error('Pobieranie lub suma SHA-256: '+key));
  }
  function finish(){
   if(failed||!ended||exit===null)return;
   clearTimeout(timer);
   if(exit!==0||h.digest('hex')!==sha[key])return fail();
   try{fs.renameSync(tmp,dest);resolve();}catch(e){fail();}
  }
  proc.on('error',fail);w.on('error',fail);proc.stdout.on('error',fail);
  proc.stdout.on('data',b=>{bytes+=b.length;if(bytes>70000000)fail();else h.update(b);});
  proc.stdout.pipe(w);w.on('finish',()=>{ended=true;finish();});
  proc.on('close',code=>{exit=code===null?-1:code;finish();});
 });
}
async function prepare(py,status){
 if(process.arch!=='x64')throw Error('Wymagany Linux x86_64');
 if(!fs.existsSync(root))fs.mkdirSync(root,0o700);
 if(fs.existsSync(root+'/pl-022/ready'))return;
 // Uplink rescans the deploy tool's UID registrations every five seconds.
 if(!fs.existsSync(root+'/lib.zip')||!fs.existsSync(root+'/pl.zip')){
  if(!network.pickUid(options))throw Error('Brak MGU Uplink UID');
  status('Czekam na Internet uplink');
  await new Promise(resolve=>setTimeout(resolve,6000));
 }
 for(const k of ['lib','pl']){
  if(fs.existsSync(root+'/'+k+'.zip'))continue;
  status(k==='lib'?'Pobieram silnik mowy':'Pobieram jezyk polski');
  await download(k);
 }
 status('Instaluje model PL');
 await new Promise((resolve,reject)=>cp.execFile(py,[__dirname+'/speech.py','install'],{timeout:110000},e=>e?reject(Error('Blad instalacji modelu')):resolve()));
}
module.exports=prepare;

prepare.voice=async function(py){
 if(fs.existsSync(root+'/tts-024/ready'))return;
 if(!fs.existsSync(root+'/tts.zip')){
  if(!network.pickUid(options))throw Error('UID');
  await new Promise(resolve=>setTimeout(resolve,6000));
  await download('tts');
 }
 await new Promise((resolve,reject)=>cp.execFile(py,[__dirname+'/speak.py','install'],
  {timeout:90000,env:Object.assign({},process.env,{PYTHONUTF8:'1'})},e=>e?reject(e):resolve()));
};
