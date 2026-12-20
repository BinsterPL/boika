const fs=require('fs'),vm=require('vm'),assert=require('assert');
const dir='apps/f44_bimmergpt/', app=JSON.parse(fs.readFileSync(dir+'app.json'));
for(const connected of [false,true]){
 let cb={}, input,draw,rows=[];
 const cv={clear(){return this},text(v){rows.push(v)}};
 const ctx={canvas:()=>cv,theme:()=>({}),ui:{onClick:(k,f)=>cb[k]=f,image(){}},loop:(s,n,f)=>draw=f};
 if(connected)ctx.wheel={onInput:f=>input=f};
 let ready;
 vm.runInNewContext(fs.readFileSync(dir+'main.js','utf8'),{require:k=>k==='./scan'?require('./'+dir+'scan'):k==='./kit/mgu'?{run:o=>ready=o.start(ctx)}:{frame(){}}});
 function has(t){rows=[];draw();assert(rows.join(' ').includes(t),rows.join(' '))}
 app.screens[0].buttons.forEach(b=>assert(cb[b[0]]));
 has(connected?'Brak zdarzen':'Brak interfejsu');
 if(input){input({steps:-2});has('OBROT -2');input({press:true});has('KLIK');cb.BTN_WHEEL();has('Brak zdarzen')}
 cb.BTN_AUDIO();for(let i=1;i<=6;i++){has(i+' / 6');cb.BTN_NEXT()}has('1 / 6');cb.BTN_WHEEL();has('mikrofonu');
}
console.log('OK: wheel present/absent, callbacks, reset, guide');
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
