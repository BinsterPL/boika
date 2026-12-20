'use strict';
const fs=require('fs'),cp=require('child_process');
const mic=require('./mic'),prepare=require('./models'),commands=require('./commands');
const dir='/run/bimmer-voice-pl/',wav=dir+'voice.wav';
const car=new (require('./bus').CarController)({button});
let ready=false,busy=false,down=0,cool=0,last=null,stream,child,expires=0;
let message='Uruchamiam',cancelled=false;
function status(s){
 message=s;
 const path=dir+'status.json';
 fs.writeFileSync(path+'.new',JSON.stringify({time:Date.now(),message}));
 fs.chmodSync(path+'.new',0o644);fs.renameSync(path+'.new',path);
}
function clearVoice(){
 for(const f of fs.readdirSync(dir))if(/^voice\.wav(\.tmp\.\d+)?$/.test(f))fs.unlinkSync(dir+f);
}
function tone(name,hz,count){
 const frames=count*6720,b=Buffer.alloc(44+frames*4);
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
 b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);
 b.writeUInt32LE(48000,24);b.writeUInt32LE(192000,28);
 b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*4,40);
 for(let i=0;i<frames;i++){
  const t=i%6720;
  const sample=t<4800?Math.round(3200*Math.sin(Math.PI*t/4800)*Math.sin(2*Math.PI*hz*t/48000)):0;
  b.writeInt16LE(sample,44+i*4);b.writeInt16LE(sample,46+i*4);
 }
 const path=dir+name+'.wav';fs.writeFileSync(path,b);fs.chmodSync(path,0o644);
}
function blocked(){return car.state.callActive||car.state.reverse;}
function guard(){
 if(cancelled||blocked()||Date.now()>expires)throw Error('Przerwano');
}
function cue(name){return car.playOverlayWav(dir+name+'.wav',name==='ok'?280:140,{tailMs:60});}
function python(args,timeout,reason){
 guard();
 return new Promise((resolve,reject)=>{
  child=cp.execFile(mic.MGU_PYTHON,[__dirname+'/'+args[0]].concat(args.slice(1)),
   {timeout,killSignal:'SIGKILL',env:Object.assign({},process.env,{PYTHONUTF8:'1',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1'})},
   (e,out)=>{child=null;if(e)reject(Error(reason));else resolve(out.trim());});
 });
}
async function listen(){
 guard();
 const route=await car.connectAudioRoute(stream.amRoute);
 if(!route)throw Error('Brak toru mikrofonu');
 try{
  guard();
  if(!await cue('start'))throw Error('Brak sygnalu startu');
  guard();status('Slucham...');
  await python(['capture.py',stream.hw,wav,'5',String(stream.rate),String(stream.hwChannels)],8000,'Brak nagrania z mikrofonu');
 }finally{
  if(route.created)await car.disconnectAudioRoute(route.connId);
 }
 status('Rozpoznaje polecenie');
 return python(['speech.py','recognize'],14000,'Blad rozpoznawania mowy');
}
async function run(){
 busy=true;cancelled=false;expires=Date.now()+29000;
 try{
  clearVoice();status('Poczekaj na sygnal');
  for(const [key,method] of [['speechRecognizer','abortRecognition'],['speechPrompter','abortPrompt']]){
   guard();await car.callMethodIfAvailable(key,method,{},600,guard);
  }
  const input=await listen();clearVoice();guard();
  const age=last?Date.now()-last.time:Infinity;
  const cmd=commands.parse(input,age>=0&&age<30000?last:null);
  if(!cmd)throw Error('Nie rozumiem. Powtorz po sygnale');
  if(cmd.type==='cancel'){status('Anulowano');return;}
  status('Czekam na potwierdzenie BMW');
  const r=await commands.execute(car,cmd,age>=0&&age<120000?last:null,guard);
  guard();
  if(r.message){status(r.message);if(!blocked())await cue('ok');return;}
  last=cmd.type==='undo'?null:Object.assign({time:Date.now()},r);
  status(r.type==='temp'?'Kierowca '+r.after[0]+' C  /  Pasazer '+r.after[1]+' C':'Glosnosc '+r.after[0]);
  if(!blocked())await cue('ok');
 }catch(e){
  status(cancelled||blocked()?'Przerwano. Sprawdz panel':/^[a-zA-Z0-9 .]+$/.test(e.message)?e.message.slice(0,48):'Brak potwierdzenia. Sprawdz panel');
  if(!blocked()&&!cancelled)await cue('error');
 }finally{clearVoice();busy=false;cool=Date.now()+650;}
}
function button(v){
 if(v&&typeof v==='object')v=v[Object.keys(v)[0]];
 const s=String(v).toUpperCase(),now=Date.now();
 if(!ready||blocked()||now<cool||/INVALID|UNGUELTIG|RESERVIERT|LANG|LONG/.test(s)){down=0;return;}
 const release=v===false||v===0||v===2||/NICHT|BERUEHRT|RELEASE|LOSGELASSEN|IDLE|INACTIVE/.test(s);
 if(!release&&(v===true||v===1||/GEDRUECKT|BETAETIGT|PRESSED|KURZ/.test(s))){if(!down)down=now;return;}
 const ms=now-down;down=0;
 if(!release||ms<30||ms>700)return;
 if(busy){cancelled=true;if(child)child.kill('SIGKILL');return;}
 run().catch(()=>process.exit(1));
}
async function main(){
 clearVoice();tone('start',740,1);tone('ok',960,2);tone('error',330,1);
 setInterval(()=>status(message),8000);
 setInterval(()=>{if(busy&&blocked()&&!cancelled){cancelled=true;if(child)child.kill('SIGKILL');}},150);
 for(;;){
  try{
   const stack=mic.probeSmartxStack();
   if(!stack.hasSmartxHelper||!stack.hasAlsaCapture)throw Error('Brak SmartX lub MGU Python');
   stream=stack.captureStreams[0];
   await prepare(mic.MGU_PYTHON,status);break;
  }catch(e){status(e.message.slice(0,55));await new Promise(r=>setTimeout(r,120000));}
 }
 status('Lacze z iDrive');
 const subscribed=await car.initHardwareBus();
 const names={steering:'V10 Przycisk MIC',audioCmd:'V11 Audio',mediaOverlay:'V12 Sygnal startu'};
 for(const key of Object.keys(names)){
  if(!car.proxies[key]||(key==='steering'&&!subscribed)){
   throw Error(names[key]+' - '+(car.failure[key]||'brak'));
  }
 }
 // Providers often register later than their local proxies. Keep the same subscriptions.
 let previous='';
 for(;;){
  if(!busy){
   const state=await availability(car);
   if(!busy&&previous!==state){
    previous=state;down=0;ready=state==='full'||state==='audio';
    status(state==='full'?'Gotowy. Nacisnij krotko mikrofon':
      state==='audio'?'Gotowy - tylko audio. Brak Climate2':names[state]+' - czekam na iDrive');
   }
  }
  await new Promise(resolve=>setTimeout(resolve,ready?8000:2500));
 }
}
async function availability(bus){
 for(const key of ['steering','audioCmd','mediaOverlay']){
  if(!await bus.isProxyAvailable(key))return key;
 }
 return await bus.isProxyAvailable('climate')?'full':'audio';
}
if(require.main===module)main().catch(e=>{
 ready=false;
 status(/^V[0-9]{2} /.test(e.message)?e.message:'V99 Blad startu uslugi');
});
module.exports={availability};
