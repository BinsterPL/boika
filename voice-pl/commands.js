'use strict';
const resolveType=require('./bus').resolveTypeDef;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const digits=['','jeden','dwa','trzy','cztery','piec','szesc','siedem','osiem'];
function parse(input,last){
 const s=input.toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim()
   .replace(/^(?:prosze |bmw |bimer |hej bmw )+/,'').replace(/ prosze$/,'').replace(/\s+/g,' ');
 if(/^(anuluj|stop|nic|niewazne|nic nie zmieniaj)$/.test(s))return {type:'cancel'};
 if(/^(cofnij|cofnij zmiane|przywroc poprzednie ustawienie|wroc do poprzedniego ustawienia)$/.test(s))return {type:'undo'};
 if(/^(jeszcze|jeszcze troche|jeszcze raz|jeszcze jeden stopien)$/.test(s))return last&&last.delta?{type:last.type,delta:last.delta,zone:last.zone}:null;
 if(/^(ciszej|troche ciszej|przycisz|przycisz muzyke|za glosno|jest za glosno)$/.test(s))return {type:'volume',delta:-3};
 if(/^(glosniej|troche glosniej|podglosnij|podglosnij muzyke|za cicho)$/.test(s))return {type:'volume',delta:3};
 const z=s.match(/ (?:u pasazera|po stronie pasazera|dla pasazera|po obu stronach|w obu strefach|u kierowcy|dla kierowcy)$/);
 const zone=!z||z[0].includes('kierowcy')?'DR':z[0].includes('obu')?'both':'PS';
 const phrase=z?s.slice(0,-z[0].length):s;
 const temp={type:'temp',zone};
 const p=phrase.replace(/^(jest |jest mi |mi jest |troche |bardzo )+/,'').replace(/ (mi|tutaj|w aucie)$/,'');
 if(/^(goraco|za cieplo|za goraco|cieplo|chlodniej|zimniej|ochlodz|zrob chlodniej|zrob zimniej|obniz temperature|zmniejsz temperature|schlodz auto|za duszno)$/.test(p))return Object.assign(temp,{delta:-1});
 if(/^(zimno|za zimno|za chlodno|chlodno|cieplej|zrob cieplej|podnies temperature|zwieksz temperature|ogrzej auto|podgrzej)$/.test(p))return Object.assign(temp,{delta:1});
 const m=p.match(/^(?:(?:ustaw |ustaw temperature |klimatyzacja |temperatura |ustaw klimatyzacje )(?:na )?)?(1[89]|2[0-8]|osiemnascie|dziewietnascie|dwadziescia(?: (?:jeden|dwa|trzy|cztery|piec|szesc|siedem|osiem))?)( i pol)?(?: stopni| stopnie| stopien)?$/);
 if(!m)return null;
 const n=Number(m[1])||({osiemnascie:18,dziewietnascie:19}[m[1]]||20+digits.indexOf(m[1].split(' ')[1]||''));
 return Object.assign(temp,{absolute:n+(m[2]?0.5:0)});
}
function temperature(raw){
 if(!Number.isInteger(raw))throw Error('Brak odczytu temperatury');
 if(raw>=32&&raw<=60)return {c:raw/2,offset:0};
 if(raw>=1&&raw<=28)return {c:16+raw/2,offset:16};
 throw Error('Nieznana skala temperatury');
}
function buildFront(car,dr,ps){
 const name=car.proxyIfaceMap.climate;
 const fd=car.db.interfaces[name].fields.operationAirConditioningFront;
 if(!fd||!fd.setter)throw Error('Brak zapisu Climate2');
 const types=car.db.datatypes,t=resolveType(types,fd.dataRef,0);
 if(!t||!Array.isArray(t.members))throw Error('Nieznany format Climate2');
 const out={};
 for(const m of t.members){
  if(m.name==='operationTemperatureTargetDR'){out[m.name]=dr;continue;}
  if(m.name==='operationTemperatureTargetPS'){out[m.name]=ps;continue;}
  const def=resolveType(types,m.dataRef,0);
  const keys=Object.keys((def&&def.items)||{});
  const idle=keys.find(k=>/^(KEINE_AUSWAHL|KEINE_ANFORDERUNG|KEINE_AENDERUNG|NO_CHANGE|NO_ACTION|KEINE_AKTION|KEINE_BEDIENUNG|NICHT_BETAETIGT|UNVERAENDERT)$/.test(k));
  if(!idle)throw Error('Nieznane pole klimatyzacji');
  out[m.name]=idle;
 }
 if(out.operationTemperatureTargetDR!==dr||out.operationTemperatureTargetPS!==ps)throw Error('Brak obu stref');
 return out;
}
async function levels(car){
 const p=car.proxies.climate;
 if(!p||!(await car.isProxyAvailable('climate')))throw Error('Brak Climate2');
 const pair=[];
 for(const z of ['DR','PS']){
  const v=await car.nativeTick(()=>p.getValue('statusAirCondition'+z+'Status',1600));
  const raw=v['temperatureTarget'+z+'IHKA'];
  pair.push(temperature(raw));
 }
 if(pair[0].offset!==pair[1].offset)throw Error('Rozne skale temperatury');
 return pair;
}
function equal(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i]);}
async function execute(car,cmd,last,guard){
 const undo=cmd.type==='undo';
 if(undo&&!last)throw Error('Brak ostatniej zmiany');
 const kind=undo?last.type:cmd.type;
 if(!['volume','temp'].includes(kind))throw Error('Nieznana komenda');
 const vol=kind==='volume';
 async function read(){
  if(!vol)return (await levels(car)).map(v=>v.c);
  const info=await car.getLiveMainSinkInfo();
  if(!info||!Number.isInteger(info.volume)||info.muted||info.volume<0||info.volume>100)throw Error('Brak skali glosnosci');
  return [info.volume];
 }
 const before=await read();
 if(undo&&!equal(before,last.after))throw Error('Ustawienia zmienione recznie');
 const after=undo?last.before.slice():before.map((v,i)=>{
  if(!vol&&cmd.zone!=='both'&&cmd.zone!==['DR','PS'][i])return v;
  const n=cmd.absolute!==undefined?cmd.absolute:v+cmd.delta;
  if(!Number.isFinite(n)||(vol?(n<0||n>100||n>v&&n>60):(n<18||n>28)))throw Error('Poza zakresem');
  return n;
 });
 if(equal(before,after))throw Error('Juz ustawione');
 if(vol){
  if(after[0]>before[0]&&after[0]>60)throw Error('Limit glosnosci');
  guard();
  const r=await car.callMethodIfAvailable('audioCmd','setVolume',{sinkID:1,volume:after[0]},1500,guard);
  if(!r.ok)throw Error('Nie potwierdzono glosnosci');
 }else{
  const fresh=await levels(car);
  if(!equal(fresh.map(v=>v.c),before))throw Error('Ustawienia zmienione recznie');
  const raw=after.map((v,i)=>(v-fresh[i].offset)*2);
  const packet=buildFront(car,raw[0],raw[1]);
  await car.nativeTick(()=>{guard();return car.proxies.climate.setValue('operationAirConditioningFront',packet,2000);});
 }
 for(const delay of [350,650,900]){
  await wait(delay);guard();
  if(equal(await read(),after))return {before,after,type:kind,zone:cmd.zone,delta:undo?null:cmd.delta};
 }
 throw Error('Sprawdz ustawienie na panelu');
}
module.exports={parse,execute};
