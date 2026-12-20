const fs=require('fs'),vm=require('vm'),assert=require('assert');
const dir='apps/f44_bimmergpt/', app=JSON.parse(fs.readFileSync(dir+'app.json'));
const probe=require('./'+dir+'scan');
(async()=>{
 const bus={proxy:async()=>1,call:async(p,m,a)=>{
  if(m==='getListMainSinks')return {amError:0,listMainSinks:[{sinkID:1},{sinkID:2}]};
  if(m!=='getListMainSinkSoundProperties'||a.sinkID===2)throw Error('no data');
  return {amError:'E_OK',listSoundProperties:[{type:2,value:4}]};
 }};
 const b=await probe.scan(bus);assert.equal(b.failed,1);assert.equal(b.values['1/2'],4);
 assert(probe.pages({values:{'1/2':3}},b)[0][0].includes('3  >  4'));
 assert(probe.pages(b,b)[0][0].includes('Brak zmian'));
 await assert.rejects(probe.scan({proxy:async()=>null,call:async()=>({amError:1})}));
 console.log('OK: read-only audio, partial data, change, no change, failure');
})();
const script=fs.readFileSync('AudioLab.html','utf8').split('<script>')[1].split('</script>')[0];
new vm.Script(script);
const detect=vm.runInNewContext('('+script.slice(script.indexOf('function find('),script.indexOf('let playing;'))+')');
for(const rate of [44100,48000]){
 const data=new Float32Array(rate);
 const buf={numberOfChannels:1,sampleRate:rate,length:rate,getChannelData:()=>data};
 assert.equal(detect(buf).hits.length,0);
 data[rate/2]=0.5;
 assert.equal(detect(buf).hits[0],.5);
 data.fill(0);for(let i=0;i<rate;i++)data[i]=.25*Math.sin(i*2*Math.PI*440/rate);
 assert.equal(detect(buf).hits.length,0);
}
console.log('OK: silence, impulse at 0.5s, 440Hz, 44.1/48kHz');
const bass=require('./'+dir+'bass');
const snapshot=x=>({values:{'1/2':x,'1/3':2},failed:0,skipped:0});
const a=snapshot(4),b=snapshot(3);
const cal=bass.calibrate(a,b,a);
assert(cal);
for(const invalid of [a,snapshot(2),{...b,failed:1},{...b,skipped:1},{...b,values:{'1/2':3,'1/3':1}}])assert(!bass.calibrate(a,invalid,a));
const report=require('./'+dir+'report'),qr=require('./kit/runtime/qr');
assert(report.make(qr,a,'test').size>20);
async function run(){
 let speed=0,state=4,writes=[],fail=false;
 const bus={proxy:async()=>({getValue:async()=>({speedVehicleCentreOfGravity:speed})}),call:async(p,m,args)=>{
  if(m==='getListMainSinks')return {amError:0,listMainSinks:[{sinkID:1}]};
  if(m==='getListMainSinkSoundProperties')return {amError:0,listSoundProperties:[{type:2,value:state},{type:3,value:2}]};
  assert.equal(m,'setMainSinkSoundProperty');assert.equal(args.sinkID,1);assert.equal(args.soundProperty.type,2);
  writes.push(args.soundProperty.value);if(!fail)state=args.soundProperty.value;return {amError:0};
 }};
 const read=()=>probe.scan(bus);
 for(speed of [undefined,65535,1,100])await assert.rejects(bass.apply(bus,read,cal,false));
 speed=0;state=5;await assert.rejects(bass.apply(bus,read,cal,false));assert.equal(writes.length,0);
 state=4;
 let cb={},input,draw,rows=[],clock=10000;
 const cv={clear(){return this},text(v){rows.push(v)},fillRect(){}};
 const ctx={signals:bus,log:{warn:()=>{}},canvas:()=>cv,theme:()=>({}),ui:{onClick:(k,f)=>cb[k]=f,image(){}},loop:(s,n,f)=>draw=f,wheel:{onInput:f=>input=f}};
 let ready;
 vm.runInNewContext(fs.readFileSync(dir+'main.js','utf8'),{Date:{now:()=>clock},setTimeout,clearTimeout,require:k=>k==='./kit/mgu'?{run:o=>ready=o.start(ctx)}:k==='./kit/gauges'?{frame(){}}:k==='./kit/qr'?qr:require('./'+dir+k.slice(2))});
 await ready;
 const click=async(...steps)=>{for(const key of steps){clock+=500;await cb['BTN_'+key]();}};
 const has=s=>{rows=[];draw();assert(rows.join(' ').includes(s),rows.join(' '))};
 app.screens[0].buttons.forEach(b=>assert(cb[b[0]]));
 await click('SCAN');has('1/2');await click('AUDIO');has('Raport do ChatGPT');
 await click('WHEEL','NEXT','AUDIO','AUDIO');has('2 / 3');
 state=3;await click('AUDIO');has('3 / 3');state=4;await click('AUDIO');has('Test:');
 await click('AUDIO');assert.equal(writes.length,0);clock+=11000;await click('AUDIO');assert.equal(writes.length,0);
 await click('AUDIO');assert.equal(state,3);await click('AUDIO','AUDIO');assert.deepStrictEqual(writes,[3,4]);
 await click('WHEEL','NEXT','NEXT','AUDIO');input({steps:-2});has('OBROT -2');await click('NEXT');has('Brak zdarzen');
 await click('WHEEL','NEXT','AUDIO');for(let i=1;i<=6;i++){has(i+' / 6');await click('NEXT');}
 fail=true;await assert.rejects(bass.apply(bus,read,cal,false),/Zweryfikuj/);
 console.log('OK: QR, menu, roller, guide, calibration A/B/A, parked guard, expiry, apply, restore, verification failure');
 const server=require('./assistant')('test',async(u,o)=>{
  assert.equal(u,'https://api.openai.com/v1/responses');assert.equal(JSON.parse(o.body).store,false);
  return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:'OK'}]}]})};
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const origin='http://127.0.0.1:'+server.address().port;
  const ask=(o,input)=>fetch(origin+'/ask',{method:'POST',headers:{origin:o,'Content-Type':'application/json'},body:JSON.stringify({input})});
  assert((await (await fetch(origin)).text()).includes('Asystent głosowy'));
  assert.equal((await ask('https://example.com','test')).status,403);
  assert.equal((await ask(origin,'')).status,400);
  assert.equal(await (await ask(origin,'test')).text(),'OK');
  console.log('OK: local HTTP, origin check, mock API response');
 }finally{server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
async function comfortTest(){
 const comfort=require('./'+dir+'comfort');
 const none=comfort.create({});none.open();assert(none.view().lines[3].includes('niedostepny'));none.close();
 let receive,ends=0;
 const watch=[['Example.SteeringWheel','voiceButton','MIC']];
 const ctx={spec:{config:{comfort:{watch,catalog:true,controls:[['Example.Climate','setTemperature','method']]}}},signals:{watch:async(i,n,h)=>{receive=h.voiceButton;return {shutdown(){ends++}}}}};
 const ui=comfort.create(ctx);ui.open();await Promise.resolve();
 ui.next();receive(0);assert(ui.view().lines[3].includes('pierwszy'));receive(1);
 assert(ui.view().lines[3].includes('zmiana'));ui.next();ui.next();assert(ui.view().lines[3].includes('nieaktywny'));
 ui.close();assert.equal(ends,1);console.log('OK: missing catalog, optional notifications, passive method listing and unsubscribe');
}
comfortTest().catch(e=>{console.error(e);process.exitCode=1;});
async function testPop(){
 const pop=require('./'+dir+'pop');
 const start={'1/2':10,'1/3':10,'1/4':0,'1/5':0,'1/16':0,'1/17':-5,'1/18':5,'1/27':0,'1/28':0,'1/39':0,'1/42':1,'1/44':56};
 let state={...start},speed=0,writes=[],message='';
 const read=async()=>({values:{...state},failed:0,skipped:0});
 const bus={proxy:async()=>({getValue:async()=>({speedVehicleCentreOfGravity:speed})}),call:async(p,m,a)=>{
  assert.equal(m,'setMainSinkSoundProperty');const v=a.soundProperty;
  writes.push([v.type,v.value]);state['1/'+v.type]=v.value;return {amError:0};
 }};
 const build=()=>pop.create({signals:bus,log:{warn(){}}},read,(s,text)=>message=text);
 const ui=build(),select=()=>ui.select();
 const samples=[await read()];
 await select();await select();state['1/3']=0;await select();assert(ui.view()[4].includes('nie pasuje'));
 state['1/3']=10;state['1/2']=0;samples.push(await read());await select();ui.next();await select();
 state['1/3']=0;samples.push(await read());await select();ui.next();await select();
 assert(ui.view()[1].includes('po wyzerowaniu basu'));assert.equal(await select(),'qr');
 assert.equal(message,'10 / 10 trzaski; 0 / 10 czysto; 0 / 0 czysto');
 assert.deepStrictEqual(writes,[]);
 speed=1;await assert.rejects(pop.switchOne(bus,read,samples,2,1));speed=0;
 await assert.rejects(pop.switchOne(bus,read,samples,2,0));
 state['1/4']=1;await assert.rejects(pop.switchOne(bus,read,samples,2,1));state['1/4']=0;
 ui.next();await select();ui.leave();assert.deepStrictEqual(writes,[]);
 ui.next();await select();await select();ui.next();await select();await select();
 assert.deepStrictEqual(writes,[[3,10],[2,10]]);assert.deepStrictEqual(state,start);
 state['1/2']=0;state['1/3']=0;
 const zero=build();for(let i=0;i<4;i++)await zero.select();zero.next();assert(zero.view()[3].includes('Zacznij'));
 console.log('OK: QR sample, A/B/C, wrong slider, no writes by default, cancel, speed, stale state, restore, zero');
}
testPop().catch(e=>{console.error(e);process.exitCode=1;});
