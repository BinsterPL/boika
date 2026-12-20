'use strict';
const iface='org.genivi.am.commandinterface.CommandControl';
async function scan(bus) {
 const p=await bus.proxy(iface,'1');
 async function read(method,args,key){
  const r=await bus.call(p,method,args,1800);
  if(!r||[0,6,'E_OK'].indexOf(r.amError)<0||!Array.isArray(r[key]))throw Error('Brak listy audio');
  return r[key];
 }
 const ids=(await read('getListMainSinks',{},'listMainSinks')).map(s=>s.sinkID)
  .filter(id=>Number.isInteger(id)&&id>0&&id<65536);
 let values={},failed=0;
 for(const id of ids.slice(0,8)){
  try{
   const a=await read('getListMainSinkSoundProperties',{sinkID:id},'listSoundProperties');
   for(const v of a)if(Number.isInteger(v.type)&&Number.isFinite(v.value))values[id+'/'+v.type]=v.value;
  }catch(e){failed++;}
 }
 return {values,failed,skipped:Math.max(0,ids.length-8)};
}
function pages(a,b){
 const lines=[], result=[], keys=Object.keys(b.values);
 for(const k of keys){
  const was=a&&a.values[k],now=b.values[k];
  if(!a||was!==now) lines.push(k+'     '+(a?(was===undefined?'?':was)+'  >  ':'')+now);
 }
 if(a)for(const k of Object.keys(a.values))if(!Object.prototype.hasOwnProperty.call(b.values,k))lines.push(k+'     '+a.values[k]+'  >  ?');
 if(!lines.length)lines.push(!keys.length?'Brak liczbowych parametrow':'Brak zmian w odczycie');
 while(lines.length) result.push(lines.splice(0,4));
 return result;
}
module.exports={scan,pages};
