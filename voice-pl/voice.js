'use strict';
const fs=require('fs'),cp=require('child_process');
const mic=require('./mic'),prepare=require('./models'),commands=require('./commands');
const dir='/run/bimmer-voice-pl/',wav=dir+'voice.wav';
const car=new (require('./bus').CarController)({button,dialog});
let ready=false,busy=false,down=0,cool=0,last=null,stream,child,expires=0;
let message='Uruchamiam',cancelled=false;
const panel=new (require('./overlay').IpaOverlay)();
function show(phase,heard,reply){
 try{
  if(blocked()||cancelled){panel.hide();return;}
  panel.present(phase,String(heard||'').replace(/[^a-zA-Z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ .,!?-]/g,'').slice(0,100),reply);
 }catch(e){try{panel.hide();}catch(ignore){}}
}
function answer(r){
 const fmt=v=>String(v).replace('.',',');
 if(r.type==='volume')return 'Głośność: '+r.before[0]+' do '+r.after[0];
 const changed=r.after.map((v,i)=>v!==r.before[i]);
 if(changed[0]&&changed[1])return 'Kierowca '+fmt(r.after[0])+' °C    Pasażer '+fmt(r.after[1])+' °C';
 const i=changed[0]?0:1;
 return (r.after[i]>r.before[i]?'Cieplej':'Chłodniej')+(i?' u pasażera':' u kierowcy')+
  ' z '+fmt(r.before[i])+' do '+fmt(r.after[i])+' °C';
}
const stage=require('./staged');
const replies=require('./replies');
car.music=new (require('./duck').Music)(car);
car.settings=require('./preferences').open('/var/opt/bimmer-voice-pl/state/preferences.json');
let previousReply=null;
let speechReady=false,voiceStatus='pobieranie';
async function setupVoice(){
 for(;;){
  try{
   await prepare.voice(mic.MGU_PYTHON);
   speechReady=true;voiceStatus='gotowy';return;
  }catch(e){voiceStatus='brak glosu';}
  await new Promise(resolve=>setTimeout(resolve,180000));
 }
}
async function respond(text,error){
 if(blocked()||cancelled)return;
 const path=dir+'reply.wav';
 if(speechReady&&car.settings.talk){
  try{
   const ms=Number(await python(['speak.py','say',text,String(car.settings.rate)],4500,'Blad glosu'));
   guard();
   if(ms>0&&ms<=8000&&await car.playOverlayWav(path,ms,{tailMs:130,guard}))return;
  }catch(e){if(!blocked()&&!cancelled)voiceStatus='blad glosu';}
  finally{try{fs.unlinkSync(path);}catch(e){}}
 }
 if(!blocked()&&!cancelled)await cue(error?'error':'ok').catch(()=>{});
}
function status(s){
 message=s;
 const path=dir+'status.json';
 const label=message.startsWith('0.3.2 Gotowy')?'0.3.2 Gotowy / PL: '+voiceStatus+(panel.ready?'':' / brak okna'):message;
 fs.writeFileSync(path+'.new',JSON.stringify({time:Date.now(),message:label}));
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
  const pitch=name==='start'&&i>=6720?1120:hz;
  const gain=name==='start'?9000:5200;
  const sample=t<5700?Math.round(gain*Math.min(1,t/600,(5700-t)/900)*Math.sin(2*Math.PI*pitch*t/48000)):0;
  b.writeInt16LE(sample,44+i*4);b.writeInt16LE(sample,46+i*4);
 }
 const path=dir+name+'.wav';fs.writeFileSync(path,b);fs.chmodSync(path,0o644);
}
function blocked(){return car.state.callActive||car.state.reverse;}
function guard(){
 if(cancelled||blocked()||Date.now()>expires)throw Error('Przerwano');
}
function cue(name){return car.playOverlayWav(dir+name+'.wav',name==='error'?140:280,{tailMs:60});}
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
 status('MIC wykryty. Lacze mikrofon');
 let route=await car.connectAudioRoute(stream.amRoute);
 if(!route){
  await new Promise(resolve=>setTimeout(resolve,300));guard();
  route=await car.connectAudioRoute(stream.amRoute);
 }
 if(!route)throw Error('M21 Brak toru mikrofonu');
 let capture,decoder;
 try{
  try{
   guard();
   capture=stage(mic.MGU_PYTHON,[__dirname+'/capture.py',stream.hw,wav,'6',String(stream.rate),String(stream.hwChannels),'--staged'],'M23 Brak nagrania z mikrofonu');
   child=capture;
   await capture.ready();
   guard();
   if(!await cue('start'))throw Error('M22 Brak sygnalu startu');
   guard();
   const recording=capture.go(9000);
   try{
    // Begin model loading while ALSA records. Decode only after atomic WAV write.
    decoder=stage(mic.MGU_PYTHON,[__dirname+'/speech.py','recognize','--staged'],'M24 Blad rozpoznawania mowy');
    status('Slucham...');show('listen','','Słucham…');
   }finally{await recording;}
  }finally{
   if(capture)capture.kill();
   child=decoder;
   if(route.created)await car.disconnectAudioRoute(route.connId);
  }
  guard();
  status('Rozpoznaje polecenie');show('think','','Rozpoznaję polecenie…');
  return await decoder.go(14000,'M28 Przekroczony czas rozpoznawania');
 }finally{
  if(decoder)decoder.kill();
  child=null;
 }
}
async function run(){
 let heard='',pendingResult=null,completed=false;
 busy=true;cancelled=false;expires=Date.now()+36000;
 try{
  clearVoice();status('MIC wykryty. Poczekaj na sygnal');show('start','','Poczekaj na sygnał');
  // Only after a confirmed short press. The factory prompt can start later.
  const started=Date.now();
  for(const delay of [0,220]){
   const remaining=started+delay-Date.now();
   if(remaining>0)await new Promise(r=>setTimeout(r,remaining));
   if(Date.now()-started>650)break;
   await car.closeSpeechDialog(()=>{guard();if(Date.now()-started>650)throw Error('Koniec okna');}).catch(()=>{});
   for(const [key,method] of [['speechPrompter','abortPrompt'],['voicePrompt','abort'],['speechRecognizer','abortRecognition']]){
    guard();
    if(Date.now()-started>650)break;
    await car.callMethodIfAvailable(key,method,{},250,guard);
   }
  }
  await car.music.begin(guard);
  guard();
  const result=JSON.parse(await listen());clearVoice();guard();
  const input=result.text;heard=input;
  if(!input)throw Error('M25 Nie uslyszalem slow');
 
  const age=last?Date.now()-last.time:Infinity;
  show('think',heard,'Sprawdzam polecenie…');
  const cmd=commands.parse(input,age>=0&&age<30000?last:null);
  if(!result.ok){
   const other=result.alternative&&commands.parse(result.alternative,age>=0&&age<30000?last:null);
   if(!cmd||!other||JSON.stringify(cmd)!==JSON.stringify(other))throw Error('M26 Niepewny odczyt. Powtorz');
  }
  if(!cmd)throw Error('M27 Nie znam tej komendy');
  if(cmd.type==='replay'){
   const recent=previousReply&&Date.now()-previousReply.time>=0&&Date.now()-previousReply.time<120000;
   const reply=recent?previousReply:{display:'Brak poprzedniej odpowiedzi',speech:'Nie mam ostatniej odpowiedzi.'};
   status(reply.display);show('result',heard,reply.display);await respond(reply.speech);return;
  }
  if(cmd.type==='cancel'){status('Anulowano');show('result',heard,'Anulowano');await respond(replies.spoken(cmd));return;}
  status('Czekam na potwierdzenie BMW');show('wait',heard,'Czekam na odpowiedź auta…');
  const r=await commands.execute(car,cmd,age>=0&&age<120000?last:null,guard);
  guard();
  if(r.partial&&r.results[0].pending){
   car.music.session.pending=null;
   throw Error('Sprawdz ustawienie na panelu');
  }
  if(r.partial){
   last=Object.assign({time:Date.now()},r.results[0]);
   const part=r.results[0].type==='temp'?'Temperatura':'Głośność';
   const text=part+' potwierdzona. Sprawdź drugą zmianę.';
   status(r.message);show('error',heard,text);await respond(text,true);return;
  }
  if(car.music.session&&car.music.session.pending!==null){
   pendingResult={cmd,r};
   const plan='Po odpowiedzi ustawię głośność na '+car.music.session.pending+'.';
   const temp=r.results&&r.results.find(x=>x.type==='temp');
   show('wait',heard,plan);status('Czekam na koniec odpowiedzi');
   await respond(temp?replies.pair(temp.after)+' '+plan:plan);
   completed=true;
   return;
  }
  let display=r.message;
  if(!display){
   if(r.type==='both'){
    const a=r.results.find(x=>x.type==='temp').after;
    const v=r.results.find(x=>x.type==='volume').after[0];
    display=a.join(' / ')+' °C   •   Głośność '+v;
   }else display=answer(r);
   last=cmd.type==='undo'?null:Object.assign({time:Date.now()},r);
  }
  const speech=replies.spoken(cmd,r);
  previousReply={display,speech,time:Date.now()};
  status(display.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').replace(/°/g,''));
  show('result',heard,display);await respond(speech);
 }catch(e){
  status(cancelled||blocked()?'Przerwano. Sprawdz panel':/^[a-zA-Z0-9 .]+$/.test(e.message)?e.message.slice(0,48):'Brak potwierdzenia. Sprawdz panel');
  show('error',heard,message);
  if(!blocked()&&!cancelled)await respond(replies.failure(message),true);
 }finally{
  try{
   const restored=await car.music.finish(()=>cancelled||!completed||blocked()||Date.now()>expires);
   if(pendingResult&&completed&&restored&&!cancelled&&!blocked()&&Date.now()<=expires){
    const {cmd,r}=pendingResult;
    const speech=replies.spoken(cmd,r);
    const display=r.type==='both'?speech:answer(r);
    last=cmd.type==='undo'?null:Object.assign({time:Date.now()},r);
    previousReply={display,speech,time:Date.now()};
    status(display);show('result',heard,display);
   }else if(!restored||pendingResult){
    status('Sprawdz glosnosc i ustawienia na panelu');
    if(!blocked()&&!cancelled)show('error',heard,'Sprawdź głośność i ustawienia na panelu');
   }
  }finally{clearVoice();busy=false;cool=Date.now()+650;}
 }

}
function button(v){
 for(let i=0;i<3&&v&&typeof v==='object';i++){
  const keys=Object.keys(v);
  const key=['statusPTTButton1','value','state','status'].find(k=>keys.includes(k));
  v=key?v[key]:keys.length===1?v[keys[0]]:undefined;
 }
 const s=String(v).trim().toUpperCase(),now=Date.now();
 if(!ready||now<cool){down=0;return;}
 if(/INVALID|UNGUELTIG|UNBEFUELLT|RESERVIERT|^(3|15|255)$/.test(s)){down=0;return;}
 const release=/^(0|FALSE|2|OFF)$|NICHT|BERUEHRT|RELEASE|LOSGELASSEN|IDLE|INACTIVE|NOT_PRESSED|KEINE|_AUS$/.test(s);
 const long=/LANG|LONG/.test(s);
 const click=!release&&!long&&/KURZ|SHORT_PRESS|SHORT_CLICK|^SHORT$/.test(s);
 const press=!release&&!long&&/^(1|TRUE|ON|DOWN)$|GEDRUECKT|BETAETIGT|PRESSED|(^|_)(EIN|ACTIVE)$/.test(s);
 if(long){down=0;return;}
 if(!release&&!click&&!press){
  if(!busy&&!down)status('M13 Nieznany sygnal MIC '+s.replace(/[^A-Z0-9_]/g,'').slice(-23));
  return;
 }
 if(blocked()){
  down=0;
  if(!release&&!busy)status(car.state.callActive?'M14 MIC zablokowany - rozmowa':'M15 MIC zablokowany - wsteczny');
  return;
 }
 if(press&&!click){
  if(!down||now-down>3000){
   down=now;
   if(!busy)status('M11 MIC wykryty. Pusc przycisk');
  }
  return;
 }
 if(!click&&!down)return;
 const ms=now-down;down=0;
 if(!click&&(ms<30||ms>700)){
  if(!busy)status('M12 Nacisnij MIC na 0.2 do 0.5 s');
  return;
 }
 cool=now+450;
 lastTap=now;
 if(busy){cancelled=true;if(child)child.kill('SIGKILL');return;}
 run().catch(()=>process.exit(1));
}
let lastTap=0;
function dialog(v){
 // A BMW speech dialog may also be started by another source. Never record on it.
 if(!ready||busy||down||blocked()||Date.now()-lastTap<4500)return;
 if(/^(ACTIVE|LISTENING|RECOGNIZING|STARTED|RUNNING|DIALOG_ACTIVE)$/.test(String(v).toUpperCase()))
  status('M10 Dialog BMW. Brak klikniecia MIC');
}
async function main(){
 try{panel.start();}catch(e){}
 setInterval(()=>{if(blocked()&&panel.phase!=='hidden')panel.hide();},150);
 clearVoice();tone('start',780,2);tone('ok',960,2);tone('error',330,1);
 setInterval(()=>status(message),8000);
 setInterval(()=>{
  if(!busy&&down&&Date.now()-down>1600&&message.indexOf('M11')===0)
   status('M16 MIC bez sygnalu puszczenia');
 },400);
 setInterval(()=>{if(busy&&blocked()&&!cancelled){cancelled=true;if(child)child.kill('SIGKILL');}},150);
 for(;;){
  try{
   const stack=mic.probeSmartxStack();
   if(!stack.hasSmartxHelper||!stack.hasAlsaCapture)throw Error('Brak SmartX lub MGU Python');
   stream=stack.captureStreams[0];
   await prepare(mic.MGU_PYTHON,status);break;
  }catch(e){status(e.message.slice(0,55));await new Promise(r=>setTimeout(r,120000));}
 }
 setupVoice().catch(()=>{voiceStatus='blad glosu';});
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
    status(state==='full'?'0.3.2 Gotowy. Nacisnij MIC na 0.3 s':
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
module.exports={availability,answer};
