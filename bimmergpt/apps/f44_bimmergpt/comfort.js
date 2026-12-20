'use strict';
// Observe changes only while the driver explicitly has this page open.
function create(ctx){
 const conf=(ctx.spec&&ctx.spec.config&&ctx.spec.config.comfort)||{watch:[],controls:[],catalog:false};
 let run=0,subs=[],changes=[],fail=0,page=0;
 function close(){
  run++;
  subs.forEach(s=>{if(s.shutdown)Promise.resolve(s.shutdown()).catch(()=>{});});
  subs=[];
 }
 function open(){
  close();page=0;fail=0;changes=[];
  const current=run,groups={};
  conf.watch.forEach(([iface,name,kind])=>{
   const handlers=groups[iface]||(groups[iface]={});
   let previous;
   handlers[name]=data=>{
    if(current!==run)return;
    const value=JSON.stringify(data,(k,v)=>typeof v==='string'?'?':v);
    if(!value||value===previous)return;
    const changed=previous!==undefined;
    previous=value;
    const label=kind+'  '+name.slice(0,40);
    changes=changes.filter(row=>row[0]!==label);
    changes.unshift([label,changed?'zmiana':'pierwszy odczyt',value.slice(0,65)]);
   };
  });
  Object.keys(groups).forEach(async iface=>{
   try{
    const sub=await ctx.signals.watch(iface,'1',groups[iface],ctx.log);
    if(current!==run){if(sub.shutdown)await sub.shutdown();return;}
    if(sub.error)fail++;
    subs.push(sub);
   }catch(e){if(current===run)fail++;}
  });
 }
 function pages(){
  const stats=conf.catalog?'MIC / TEMP: '+conf.watch.length+'    Sterowanie: '+conf.controls.length+'    Bledy: '+fail:'Katalog MGU niedostepny przy instalacji';
  return [
   ['Sterowanie fabryczne BMW','Krotko nacisnij mikrofon. Poczekaj na sygnal.','Po angielsku: I am cold  /  I am too warm',stats],
   ['Obserwacja na postoju','Nacisnij mikrofon lub zmien temperature o jeden krok.',changes.length?'Ostatnio: '+changes[0][0]:'Brak odczytow. To nie oznacza awarii.',changes.length?changes[0][1]+' '+changes[0][2].slice(0,42):stats]
  ].concat(conf.watch.concat(conf.controls).map(([iface,name,kind])=>{
   const row=changes.find(x=>x[0]===kind+'  '+name.slice(0,40));
   return ['Interfejs: '+kind,iface.slice(-66),name.slice(0,66),row?row[1]+' '+row[2].slice(0,45):kind==='method'||kind==='setter'?'Tylko wpis katalogu. Zapis nieaktywny.':'Brak danych z samochodu.'];
  }));
 }
 return {open,close,next(){page=(page+1)%pages().length;},view(){
  const list=pages();return {num:(page+1)+' / '+list.length,lines:list[page]};
 }};
}
module.exports={create};
