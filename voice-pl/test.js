'use strict';
const assert=require('assert').strict;
const {parse,execute}=require('./commands');
let count=0;
function check(value,expected){assert.deepStrictEqual(value,expected);count++;}
const temp=(delta,zone='DR')=>({type:'temp',zone,delta});
for(const [phrase,cmd] of [
 ['Gorąco mi!',temp(-1)],['jest mi za zimno',temp(1)],['Marznę',temp(1)],
 ['pół stopnia cieplej',temp(.5)],['u pasażera chłodniej o dwa stopnie',temp(-2,'PS')],
 ['podnieś temperaturę o trzy stopnie',temp(3)],['minus dwa',temp(-2)],
 ['chłodniej o półtora stopnia',temp(-1.5)],['proszę ogrzej kabinę w obu strefach',temp(1,'both')],
 ['kierowca dwadzieścia jeden pasażer dwadzieścia trzy',{type:'temp',zone:'both',values:[21,23]}],
 ['ustaw dwadzieścia jeden i pół w obu strefach',{type:'temp',zone:'both',absolute:21.5}],
 ['ustaw temperaturę na 22,5 u pasażera',{type:'temp',zone:'PS',absolute:22.5}],
 ['tryb komfort w obu strefach',{type:'temp',zone:'both',absolute:22}],
 ['delikatnie ciszej',{type:'volume',delta:-1}],['głośniej',{type:'volume',delta:3}],
 ['ścisz radio o pięć',{type:'volume',delta:-5}],['podgłośnij muzykę o dwa',{type:'volume',delta:2}],
 ['dużo głośniej',{type:'volume',delta:5}],['anuluj',{type:'cancel'}],
 ['jeszcze raz',null],['nie podgłośnij',null],['nie jest mi zimno',null],
 ['ustaw 28 i pół',null],['ustaw 17',null],['głośniej o sześć',null],['',null],
 ['kierowca 23 pasażer 40',null],['cofnij i podgłośnij',null],['gorąco mi albo zimno',null]
]){
 try{check(parse(phrase),cmd);}catch(e){console.error(phrase);throw e;}
}
for(const [suffix,zone] of [['','DR'],[' u pasażera','PS'],[' w obu strefach','both']]){
 for(let v=18;v<=28;v+=.5)check(parse('ustaw '+v+' stopni'+suffix),{type:'temp',absolute:v,zone});
}
console.log('Parser OK',count);
async function simulate(offset){
 let state=[21,22],volume=35,writes=0,ignore=false;
 const members=['operationTemperatureTargetDR','operationTemperatureTargetPS','other'].map(name=>({name,dataRef:'idle'}));
 const car={
  db:{interfaces:{c:{fields:{operationAirConditioningFront:{setter:{id:1},dataRef:'front'}}}},datatypes:{front:{members},idle:{items:{NO_CHANGE:0}}}},
  proxyIfaceMap:{climate:'c'},nativeTick:async f=>f(),isProxyAvailable:async()=>true,
  getLiveMainSinkInfo:async()=>({volume,muted:false}),
  callMethodIfAvailable:async(k,m,args,ms,guard)=>{guard();check(m,'setVolume');volume=args.volume;writes++;return {ok:true};},
  proxies:{climate:{
   getValue:async name=>{const z=name.includes('DR')?'DR':'PS';return {['temperatureTarget'+z+'IHKA']:(state[z==='DR'?0:1]-offset)*2};},
   setValue:async(name,packet)=>{check(name,'operationAirConditioningFront');check(packet.other,'NO_CHANGE');writes++;
    if(!ignore)state=['DR','PS'].map(z=>packet['operationTemperatureTarget'+z]/2+offset);}
  }}
 };
 const run=(s,last,guard=()=>{})=>execute(car,parse(s,last),last,guard);
 await run('zapamiętaj temperatury');await run('pokaż temperatury');await run('jaka jest głośność');await run('pomoc');check(writes,0);
 let last=await run('zimno mi');check(state,[22,22]);
 last=await run('jeszcze trochę',last);check(state,[23,22]);
 await run('cofnij',last);check(state,[22,22]);
 await run('kierowca 19 pasażer 24');check(state,[19,24]);
 await run('zamień temperatury');check(state,[24,19]);
 await run('wyrównaj temperatury');check(state,[24,24]);
 await run('przywróć moje temperatury');check(state,[21,22]);
 await run('ustaw jak u pasażera');check(state,[22,22]);
 await run('pół stopnia chłodniej u pasażera');check(state,[22,21.5]);
 last=await run('ścisz radio o pięć');check(volume,30);
 await run('zapisz profil trasa');
 check((await run('pokaż profil trasa')).values,[22,21.5]);
 last=await run('zimno mi i ścisz radio');check(state,[23,21.5]);check(volume,27);
 await run('cofnij',last);check(state,[22,21.5]);check(volume,30);
 last=await run('ciszej i ustaw dwadzieścia jeden i pół');
 check(state,[21.5,21.5]);check(volume,27);
 await run('włącz profil trasa');check(state,[22,21.5]);
 await assert.rejects(run('cofnij',last),/recznie/);check(volume,27);
 const volumeCall=car.callMethodIfAvailable;
 car.callMethodIfAvailable=async()=>({ok:false});
 const partial=await run('zimno mi i ciszej');
 check(partial.partial,true);check(partial.results.length,1);check(state,[23,21.5]);check(volume,27);
 car.callMethodIfAvailable=volumeCall;
 await run('cofnij',partial.results[0]);check(state,[22,21.5]);
 volume=59;const old=writes;
 await assert.rejects(run('zimno mi i głośniej'),/zakresem/);
 check(state,[22,21.5]);check(writes,old);
 last={type:'volume',before:[35],after:[30],delta:-5};
 await assert.rejects(run('cofnij',last),/recznie/);
 await assert.rejects(run('jeszcze raz',last),/recznie/);
 await assert.rejects(run('głośniej'),/zakresem/);
 await assert.rejects(run('zimno mi',null,()=>{throw Error('blocked');}),/blocked/);
 state=[28,20];await assert.rejects(run('cieplej'),/zakresem/);check(writes,old);
 ignore=true;await assert.rejects(run('chłodniej'),/panelu/);check(writes,old+1);
 console.log('Simulated Climate2 and volume OK, offset',offset);
}
simulate(0).then(()=>simulate(16)).catch(e=>{console.error(e);process.exitCode=1;});

// Exercise the actual button handler with a fake clock and no hardware access.
const vm=require('vm'),fs=require('fs');
const source=fs.readFileSync(__dirname+'/voice.js','utf8');
const sandbox={status:s=>{sandbox.message=s;},now:10000,hits:0,car:{state:{}},ready:true,busy:false,cool:0,down:0};
sandbox.Date={now:()=>sandbox.now};
sandbox.blocked=()=>sandbox.car.state.callActive||sandbox.car.state.reverse;
sandbox.run=async()=>{sandbox.hits++;};
vm.runInNewContext(source.slice(source.indexOf('function button('),source.indexOf('async function main(')),sandbox);
function press(duration,v=1,release=0){
 sandbox.button(v);sandbox.now+=duration;sandbox.button(release);sandbox.now+=800;
}
press(120);assert.equal(sandbox.hits,1);
press(5);press(900);press(100,2);press(120,255);assert.equal(sandbox.hits,1);
sandbox.car.state.callActive=true;press(110);sandbox.car.state.callActive=false;
sandbox.car.state.reverse=true;press(100);sandbox.car.state.reverse=false;
sandbox.ready=false;press(115);sandbox.ready=true;assert.equal(sandbox.hits,1);
press(115,{key:'GEDRUECKT'},{key:'NICHT_GEDRUECKT'});assert.equal(sandbox.hits,2);
sandbox.busy=true;sandbox.child=null;sandbox.cancelled=false;press(160);
assert.equal(sandbox.cancelled,true);assert.equal(sandbox.hits,2);
sandbox.busy=false;sandbox.cancelled=false;
sandbox.button('PTT_KURZ_GEDRUECKT');sandbox.button('PTT_KURZ_GEDRUECKT');sandbox.button(0);
assert.equal(sandbox.hits,3);
sandbox.now+=800;press(240,{statusPTTButton1:{value:'1'},extra:3},'0');
assert.equal(sandbox.hits,4);
press(200,'PTT_TASTER_EIN','PTT_TASTER_AUS');assert.equal(sandbox.hits,5);
press(300,'NOT_PRESSED','IDLE');press(200,'LONG_PRESS','IDLE');
sandbox.now+=5000;sandbox.dialog('ACTIVE');assert.match(sandbox.message,/M10/);
assert.equal(sandbox.hits,5);
sandbox.car.state.callActive=true;sandbox.button('SHORT_PRESS');assert.match(sandbox.message,/M14/);
assert.equal(sandbox.hits,5);
console.log('Simulated steering button OK');

// Startup must survive late providers, optional generator errors and alternate key spelling.
async function startupChecks(){
 const {availability}=require('./voice');
 const keys=['steering','audioCmd','mediaOverlay','climate'];
 const online=new Set();
 const delayed={isProxyAvailable:async key=>online.has(key)};
 for(const key of keys){
  assert.equal(await availability(delayed),key==='climate'?'audio':key);
  online.add(key);
 }
 assert.equal(await availability(delayed),'full');
 online.delete('mediaOverlay');
 assert.equal(await availability(delayed),'mediaOverlay');
 const steering='de.bmw.infotainment.controlelements.SteeringWheelPushButton';
 const phone='de.bmw.infotainment.connectivity.telephony.VoiceCall';
 const db={interfaces:{[phone]:{fields:{state:{notifier:{id:1}}}},
  [steering]:{fields:{statusPTTButton1:{notifier:{id:2}}}}}};
 const fakeGen={generate(db,manifest){
  const iface=Object.keys(manifest.proxies)[0];
  if(iface===phone)throw Error('optional');
  return {[iface.replace(/\./g,'_')]:{instances:{'1':{}}}};
 }};
 let receive;
 const sdk={buildProxy:async()=>({init:async()=>{},subscribeToAvailability:fn=>fn(true),subscribe:o=>{receive=o.onReceive;}})};
 const ctx={module:{},process:{env:{}},setImmediate,gen:fakeGen,require:name=>{
  if(name==='fs')return {readFileSync:()=>JSON.stringify(db)};
  if(name==='/usr/lib/someip.node')return sdk;
  return require(name);
 }};
 vm.runInNewContext(fs.readFileSync(__dirname+'/bus.js','utf8')+'\nloadIFConfigGenerator=()=>gen;',ctx);
 let value;
 const bus=new ctx.module.exports.CarController({button:v=>{value=v;}});
 assert.equal(await bus.initHardwareBus(),true);
 assert.equal(await bus.isProxyAvailable('steering'),true);
 assert.equal(bus.failure.voiceCall,'generator');
 receive(1);assert.equal(value,1);
 console.log('Startup, delayed services and PTT subscription OK');
}
startupChecks().catch(e=>{console.error(e);process.exitCode=1;});

// No microphone or native BMW calls: simulate a late audio route and missing start cue.
async function sessionTest(){
 const events=[];
 let routes=0;
 const ctx={stage:()=>({ready:async()=>events.push('prepared'),go:()=>events.push('unexpected capture'),kill:()=>{}}),mic:{},__dirname,wav:'',setTimeout,Date,show:()=>{},respond:async()=>{},replies:{failure:s=>s},message:'',stream:{amRoute:{}},blocked:()=>false,guard:()=>{},
  status:s=>events.push(s),clearVoice:()=>{},cue:async name=>{events.push(name);return false;},
  python:()=>{events.push('unexpected capture');},car:{
   music:{begin:async()=>events.push('quiet'),finish:async()=>{events.push('restore');return true;}},
   closeSpeechDialog:async()=>events.push('closeDialog'),
   callMethodIfAvailable:async(key,method)=>events.push(method),
   connectAudioRoute:async()=>++routes===1?null:{created:true,connId:7},
   disconnectAudioRoute:async id=>events.push(id)
  }};
 vm.runInNewContext(source.slice(source.indexOf('async function listen('),source.indexOf('function button(')),ctx);
 await ctx.run();
 assert.equal(routes,2);
 assert(events.includes('closeDialog')&&events.includes('abortPrompt')&&events.includes('abortRecognition')&&events.includes('abort'));
 assert(events.includes(7)&&events.includes('M22 Brak sygnalu startu'));
 assert(events.indexOf('prepared')>=0&&events.indexOf('prepared')<events.indexOf('start'));
 assert(!events.includes('unexpected capture'));
 assert(events.indexOf('quiet')>=0&&events.indexOf('quiet')<events.indexOf('start'));
 assert.equal(events[events.length-1],'restore');
 console.log('OEM prompt, audio retry and no capture without cue OK');
}
sessionTest().catch(e=>{console.error(e);process.exitCode=1;});

async function panelChecks(){
 const {answer}=require('./voice');
 const line=answer({type:'temp',before:[21.5,20],after:[22.5,20]});
 assert.equal(line,'Cieplej u kierowcy z 21,5 do 22,5 °C');
 const popup=new (require('./overlay').IpaOverlay)();
 const sent=[];
 popup._write=b=>sent.push(b);
 popup.ready=popup.placed=true;
 popup.present('listen','','Słucham…');
 popup.present('result','zimno mi',line);
 assert(sent.some(b=>b.readUInt32LE(0)===4));
 assert.equal(sent.filter(b=>b.readUInt32LE(0)===7).length,2);
 assert.equal(popup.visible,true);
 popup.hide();
 assert.equal(popup.headline,'');assert.equal(popup.visible,false);
 const lastFrame=sent.pop();
 assert.equal(lastFrame.readUInt32LE(0),3);assert.equal(lastFrame.readUInt32LE(8),0);
 const bus=new (require('./bus').CarController)({});
 bus.proxyIfaceMap.speechDialog='dialog';
 const methods={abortDialog:{inputs:[{name:'id'}]},cancelDialog:{inputs:[]}};
 bus.db={interfaces:{dialog:{methods}}};
 let invoked;
 bus.callMethodIfAvailable=async(k,m)=>{invoked=m;return {ok:true};};
 assert(await bus.closeSpeechDialog(()=>{}));assert.equal(invoked,'cancelDialog');
 delete methods.cancelDialog;
 assert.equal(await bus.closeSpeechDialog(()=>{}),false);
 const sound={Buffer,Math,dir:'',fs:{writeFileSync:(p,b)=>sound.wav=b,chmodSync:()=>{}}};
 vm.runInNewContext(source.slice(source.indexOf('function tone('),source.indexOf('function blocked(')),sound);
 sound.tone('start',780,2);
 let peak=0;
 for(let i=44;i<sound.wav.length;i+=4)peak=Math.max(peak,Math.abs(sound.wav.readInt16LE(i)));
 assert(peak>8900&&peak<=9000);
 assert.equal(sound.wav.length,44+48000*0.28*4|0);
 console.log('Polish overlay, dialog method selection and WAV peak OK',peak);
}
panelChecks().catch(e=>{console.error(e);process.exitCode=1;});

for(const [phrase,equivalent] of [
 ['daj głośniej','głośniej'],['zrób muzykę ciszej','ciszej'],['radio głośniej','głośniej'],
 ['podgłoś radio','głośniej'],['ścisz mi muzykę','ciszej'],['ile mamy stopni','pokaż temperatury'],
 ['ustaw mi temperaturę na dwadzieścia trzy stopnie','ustaw 23'],
 ['ustaw temperaturę u pasażera na dwadzieścia dwa','ustaw 22 u pasażera'],
 ['obniż temperaturę do dwudziestu stopni','ustaw 20']
]){
 assert(parse(equivalent));assert.deepStrictEqual(parse(phrase),parse(equivalent),phrase);
}
assert.equal(parse('nie daj głośniej'),null);
console.log('Additional Polish phrases OK');
const replies=require('./replies');
for(const [phrase,expected] of [
 ['Jest tutaj zbyt zimno',temp(1)],['Zrób mi trochę chłodniej',temp(-1)],
 ['Czy możesz ustawić temperaturę na dwadzieścia dwa stopnie',{type:'temp',zone:'DR',absolute:22}],
 ['U pasażera ustaw na dwadzieścia trzy',{type:'temp',zone:'PS',absolute:23}],
 ['Przycisz trochę radio',{type:'volume',delta:-3}],['Nie rób cieplej',null]
])assert.deepStrictEqual(parse(phrase),expected,phrase);
assert.equal(replies.spoken(parse('zimno mi'),{type:'temp',before:[21,20],after:[22,20]}),'Podniosłam temperaturę kierowcy. Teraz 22 stopnie.');
assert.equal(replies.degree(21.5),'21 i pół stopnia');
assert.equal(replies.degree(25),'25 stopni');
assert.equal(replies.spoken(parse('jaka jest głośność'),{values:[19]}),'Głośność na poziomie 19.');
assert.match(replies.failure('M26'),/Powtórz/);
console.log('Spoken replies and natural phrasing OK');
const prefs=require('./preferences');
const tmp=fs.mkdtempSync(__dirname+'/prefs-');
try{
 const file=tmp+'/state.json';
 const first=prefs.open(file);
 first.set('miasto',[20.5,22]);
 first.change(parse('mów wolniej'));
 first.change(parse('wycisz asystenta'));
 const second=prefs.open(file);
 assert.deepStrictEqual(second.read('miasto'),[20.5,22]);
 assert.equal(second.talk,false);assert.equal(second.rate,135);
 assert.throws(()=>second.set('trasa',[21,31]));
 fs.writeFileSync(file,'{"profiles":{"trasa":[100,0]},"rate":999}');
 assert.equal(prefs.open(file).read('trasa'),null);
 assert.equal(prefs.open(file).rate,158);
}finally{fs.unlinkSync(tmp+'/state.json');fs.rmdirSync(tmp);}
for(const phrase of ['zimno mi i nie ścisz radia','ciszej i głośniej','cofnij i zimno mi','wyłącz odpowiedzi głosowe i ciszej','gorąco mi i otwórz drzwi'])assert.equal(parse(phrase),null,phrase);
assert.equal(parse('powtórz odpowiedź').type,'replay');
console.log('Preferences restart, range checks and negative commands OK');

async function musicTests(){
 const {Music,playing}=require('./duck');
 assert(playing({state:'PLAYING'}));assert(playing('PLAYER_STATE_PLAY'));
 for(const v of ['PAUSED','STOPPED','NOT_PLAYING','PLAYBACK_PAUSED',0,null])assert(!playing(v));
 let volume=35,muted=false,active='music_CarPlayMedia',writes=[];
 const car={state:{},activeMusic:()=>active,musicEpoch:1,proxies:{music_CarPlayMedia:{getValue:async()=>({state:'PLAYING'})}},
  nativeTick:fn=>fn(),isProxyAvailable:async()=>true,
  getLiveMainSinkInfo:async()=>({volume,muted,knownMute:true}),
  callMethodIfAvailable:async(k,m,p,t,check)=>{check();volume=p.volume;writes.push(volume);return {ok:true};}};
 const music=car.music=new Music(car);
 const begin=()=>music.begin(()=>{}),end=()=>music.finish(()=>false);
 const run=(s,last)=>execute(car,parse(s,last),last,()=>{});
 await begin();assert.equal(volume,11);
 assert.equal((await run('jaka jest głośność')).values[0],35);
 assert(await end());assert.deepStrictEqual(writes,[11,35]);
 await begin();
 const less=await run('ciszej');assert.equal(volume,11);assert(less.pending);
 assert(await end());assert.equal(volume,32);
 await begin();await run('cofnij',less);assert(await end());assert.equal(volume,35);
 await begin();await run('głośniej');await music.finish(()=>true);assert.equal(volume,35);
 await begin();volume=18;assert.equal(await end(),false);assert.equal(volume,18);
 await begin();car.musicEpoch++;assert.equal(await end(),false);assert.equal(volume,6);
 volume=35;await begin();muted=true;assert.equal(await end(),false);assert.equal(volume,11);
 writes=[];volume=35;await begin();await end();muted=false;
 car.state.reverse=true;await begin();car.state.reverse=false;
 car.state.callActive=true;await begin();car.state.callActive=false;
 volume=8;await begin();volume=35;active=null;await begin();
 assert.deepStrictEqual(writes,[]);
 console.log('Music attenuation, restoration, volume commands, knob, mute, pause, source and call guards OK');
}
musicTests().catch(e=>{console.error(e);process.exitCode=1;});

async function micSession(ok){
 const events=[],screens=[];
 const ctx={Date,setTimeout,stream:{hw:'fake'},mic:{},__dirname,wav:'',last:null,
  stage:(_,args)=>({ready:async()=>events.push('ready'),kill(){},go:async()=>{
   events.push(args[0].split('/').pop());return JSON.stringify({text:'zimno mi',ok});
  }}),car:{music:{begin:async()=>{},finish:async()=>true},connectAudioRoute:async()=>({}),
   closeSpeechDialog:async()=>{},callMethodIfAvailable:async()=>{}},
  clearVoice(){},guard(){},blocked:()=>false,show:(...args)=>screens.push(args),
  cue:async()=>{events.push('cue');return true;},respond:async()=>{},replies,
  status:s=>ctx.message=s,answer:require('./voice').answer,
  commands:{parse,execute:async(car,cmd)=>{
   assert.deepStrictEqual(cmd,temp(1));events.push('write');
   return {type:'temp',before:[20.5,20.5],after:[21.5,20.5]};
  }}};
 vm.runInNewContext(source.slice(source.indexOf('async function listen('),source.indexOf('function button(')),ctx);
 await ctx.run();
 assert.deepEqual(events,['ready','cue','capture.py','speech.py'].concat(ok?['write']:[]));
 const [phase,heard,msg]=screens.pop();
 assert.equal(heard,'zimno mi');
 assert.equal(phase,ok?'result':'error');
 assert.match(msg,ok?/21,5/:/^M26/);
}
async function stages(){
 const stage=require('./staged');
 const proc=stage(process.execPath,['-e',"console.log('ready');process.stdin.once('data',v=>console.log(v.toString().trim()))"],'failed');
 await proc.ready();assert.equal(await proc.go(2000),'go');proc.kill();
 const slow=stage(process.execPath,['-e','setTimeout(()=>{},5000)'],'failed');
 try{await assert.rejects(slow.go(60,'M28'),/M28/);}finally{slow.kill();}
 await micSession(false);await micSession(true);
 console.log('MIC ordering, decoder timeout, M26 no write and confirmed 20.5 to 21.5 OK');
}
stages().catch(e=>{console.error(e);process.exitCode=1;});
