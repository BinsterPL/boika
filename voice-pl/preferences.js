'use strict';
const fs=require('fs');
function open(file){
 const state={rate:158,talk:true,profiles:{}};
 const slots=['moje','miasto','trasa','noc'];
 function valid(v){return Array.isArray(v)&&v.length===2&&v.every(n=>typeof n==='number'&&n>=18&&n<=28&&Number.isInteger(2*n));}
 if(file){
  try{
   const saved=JSON.parse(fs.readFileSync(file,'utf8'));
   if([135,158,183].includes(saved.rate))state.rate=saved.rate;
   if(typeof saved.talk==='boolean')state.talk=saved.talk;
   for(const k of slots)if(saved.profiles&&valid(saved.profiles[k]))state.profiles[k]=saved.profiles[k];
  }catch(e){}
 }
 function save(next){
  if(file){
   try{
    fs.writeFileSync(file+'.new',JSON.stringify(next),{mode:0o600});
    fs.renameSync(file+'.new',file);
   }catch(e){throw Error('Blad zapisu ustawien');}
  }
  Object.assign(state,next);
 }
 return {
  get rate(){return state.rate;},get talk(){return state.talk;},
  read(k){return slots.includes(k)&&state.profiles[k]?state.profiles[k].slice():null;},
  set(k,v){
   if(!slots.includes(k)||!valid(v))throw Error('Poza zakresem');
   save(Object.assign({},state,{profiles:Object.assign({},state.profiles,{[k]:v.slice()})}));
  },
  change(cmd){
   const next=Object.assign({},state);
   if([135,158,183].includes(cmd.rate))next.rate=cmd.rate;
   if(typeof cmd.talk==='boolean')next.talk=cmd.talk;
   save(next);
   const phrase=cmd.rate?({135:'Mówię wolniej.',158:'Standardowe tempo mowy.',183:'Mówię szybciej.'})[cmd.rate]:
    cmd.talk?'Włączam odpowiedzi głosowe.':'Odpowiedzi głosowe wyłączone.';
   return {message:phrase,spoken:phrase};
  }
 };
}
module.exports={open};
