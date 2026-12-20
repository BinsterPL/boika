'use strict';
// Export only selected API identifiers and access flags, never values or recordings.
function describe(db){
 const out={available:false,items:[]};
 if(!db||!db.interfaces||typeof db.interfaces!=='object')return out;
 out.available=true;
 const groups=[[],[],[],[]];
 const safe=s=>typeof s==='string'&&/^[A-Za-z0-9_.]{1,140}$/.test(s);
 Object.keys(db.interfaces).forEach(iface=>{
  if(!safe(iface))return;
  const item=db.interfaces[iface];
  if(!item||typeof item!=='object')return;
  const climate=/climat|aircond|hvac|ihka|heatingcooling/i.test(iface);
  const voice=/speech|voice|microphone|speechrecognition|sprach|pushtotalk/i.test(iface);
  const wheel=/steeringwheel|multifunctionwheel|frontccu|controlelements/i.test(iface);
  for(const key of ['fields','methods','events']){
   const entries=item[key]||{};
   const list=Array.isArray(entries)?entries.map(v=>[v&&v.name,v]):Object.keys(entries).map(k=>[k,entries[k]]);
   list.forEach(([n,d])=>{
    if(!safe(n))return;
    let group;
    if((wheel||voice)&&/voice|speech|pushtotalk|ptt|microphone|sprach|talkbutton|speakbutton/i.test(n))group=0;
    else if(climate&&/temp|sollwert|warmer|cooler/i.test(n)&&!/battery|evaporator|outside|exterior|engine|coolant|seat|rear|ambient/i.test(n))
     group=key==='methods'||(d&&d.setter)||/desired|target|setpoint|request|soll/i.test(n)?1:2;
    else if(voice&&/recogn|listen|capture|record|activate|session|button|trigger|command/i.test(n))group=3;
    else return;
    const flags=key==='methods'?'M':key==='events'?'E':
      'F'+(d&&d.getter?'r':'')+(d&&d.notifier?'s':'')+(d&&d.setter?'w':'');
    groups[group].push([iface,n,flags]);
   });
  }
 });
 for(let i=0;i<32;i++)groups.forEach(g=>{if(g[i])out.items.push(g[i]);});
 out.items=out.items.slice(0,32);
 return out;
}
function collect(conf){
 let found;
 if(conf.meta&&conf.meta.available)found=conf.meta;
 else{
  try{found=describe(JSON.parse(require('fs').readFileSync('/etc/oap/someip/someip-interfaces.json','utf8')));}
  catch(e){found={available:false,items:[]};}
 }
 const rows=found.items.slice();
 for(const entry of (conf.watch||[]).concat(conf.controls||[])){
  if(!rows.some(r=>r[0]===entry[0]&&r[1]===entry[1]))rows.push(entry);
 }
 return {available:!!(found.available||conf.catalog),items:rows};
}
function pages(info){
 if(!info.items.length)return [];
 const blocks=[];let body='',last='';
 for(const [iface,name,flag] of info.items){
  if(![iface,name,flag].every(s=>typeof s==='string'&&/^[A-Za-z0-9_.]{1,140}$/.test(s)))continue;
  const line=flag+' '+name+'\n';
  let add=(last===iface?'':'@'+iface+'\n')+line;
  if(body&&body.length+add.length>385){blocks.push(body);body='';add='@'+iface+'\n'+line;}
  body+=add;last=iface;
 }
 if(body)blocks.push(body);
 return blocks.map((s,i)=>'F44 API '+(i+1)+'/'+blocks.length+'\n'+s);
}
function encode(qr,raw){
 const bytes=Buffer.from(raw,'utf8');
 for(let version=4;version<=20;version++)if(qr.capacity(version,'M')>=bytes.length)return qr.encode(bytes,{version,ecl:'M'});
 return null;
}
module.exports={describe,collect,pages,encode};
