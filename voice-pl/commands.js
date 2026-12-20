'use strict';
const resolveType=require('./bus').resolveTypeDef;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const units=['','jeden','dwa','trzy','cztery','piec','szesc','siedem','osiem','dziewiec'];
const numbers=new Map();
for(let i=18;i<=28;i++){
 const name=i===18?'osiemnascie':i===19?'dziewietnascie':('dwadziescia '+units[i-20]).trim();
 for(const base of [name,String(i)]){
  numbers.set(base,i);
  if(i<28)for(const suffix of [' i pol',' przecinek piec','.5'])numbers.set(base+suffix,i+.5);
 }
}
function target(s){
 const genitive=['osiemnastu','dziewietnastu','dwudziestu','dwudziestu jeden','dwudziestu dwoch','dwudziestu trzech','dwudziestu czterech','dwudziestu pieciu','dwudziestu szesciu','dwudziestu siedmiu','dwudziestu osmiu'];
 const index=genitive.indexOf(s.replace(/ stopni(?: celsjusza)?$/,''));
 if(index>=0)return index+18;
 return numbers.get(s.replace(/ (?:stopni|stopnie|stopien|stopnia)(?: celsjusza)?$/,''));
}
const zones=[
 ['PS','u pasazera|dla pasazera|po stronie pasazera|pasazerowi|pasazer'],
 ['DR','u kierowcy|dla kierowcy|po stronie kierowcy|kierowcy|kierowca|u mnie|dla mnie|po mojej stronie'],
 ['both','w obu strefach|na obie strefy|obie strefy|po obu stronach|dla obu stron|w calym aucie|w calym samochodzie|dla wszystkich|dla nas obojga']
].map(([key,text])=>[key,new RegExp('^(?:'+text+') (.+)$'),new RegExp('^(.+) (?:'+text+')$')]);
function parse(input,last){
 const direct=single(input,last);
 if(direct)return direct;
 // Try each separator so "dwadzieścia jeden i pół" remains a single number.
 const sep=/\s+(?:i|oraz|a potem|i potem|a do tego)\s+/gi;
 let m;
 while((m=sep.exec(input))){
  const a=single(input.slice(0,m.index),null);
  const b=single(input.slice(sep.lastIndex),null);
  const allowed=c=>c&&!c.query&&!c.save&&!c.repeat&&['temp','volume'].includes(c.type);
  if(allowed(a)&&allowed(b)&&a.type!==b.type)return {type:'both',steps:[a,b]};
 }
 return null;
}
function single(input,last){
 let s=input.toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/(\d),(\d)/g,'$1.$2').replace(/[,!?]/g,' ').replace(/\s+/g,' ').trim().replace(/\.$/,'')
  .replace(/^(?:prosze cie |prosze o |poprosze o |prosze |bmw |bimer |hej bmw |czy mozesz |mozesz |poprosze )+/,'').replace(/ (?:prosze|poprosze)$/,'');
 s=s.replace(/^ustawic /,'ustaw ').replace(/^(?:czy moge prosic o |chcialbym |chcialabym |poprosze o |prosze o )/,'')
  .replace(/^(?:jest mi |mi jest |jest tu |jest tutaj |jest w aucie )?(?:zbyt |za |bardzo |troche |strasznie )*(zimno|goraco|cieplo|chlodno)(?: mi)?$/,'$1')
  .replace(/^(?:podkrec|daj|zrob|ustaw) (?:mi )?(?:troche )?(cieplej|chlodniej|zimniej)( |$)/,'$1$2')
  .replace(/^(?:ustaw |zmien )?(?:klimatyzacje|temperature|klime) (?:prosze |mi )?(?:na |do )?(?=[0-9]|osiemnas|dziewietnas|dwadzies|dwudziest)/,'ustaw ')
  .replace(/^(?:ustaw )?(?:po stronie |dla |u )(pasazera|kierowcy) (?:ustaw |daj )?(?:na )?(.+)$/,'u $1 $2')
  .replace(/^(?:zrob|daj) (?:mi )?(?:troche )?(?:glosniej|glosniej muzyke)$/,'glosniej')
  .replace(/^(?:przycisz|scisz) (?:troche )?(?:ta |te )?(?:muzyke|radio)$/,'ciszej')
  .replace(/^(?:zrob|daj|ustaw) (?:muzyke|radio) (ciszej|glosniej)$/,'$1')
  .replace(/^(?:muzyka|radio) (ciszej|glosniej)$/,'$1')
  .replace(/^(?:daj|ustaw|zrob) (?:troche )?(ciszej|glosniej)$/,'$1')
  .replace(/^(podglos|poglos|podglosnic|poglosnic|podglosnij mi|pod glosnij)( |$)/,'podglosnij$2')
  .replace(/^(scisz mi|przycisz mi|sciszyc|przyciszyc)( |$)/,'scisz$2')
  .replace(/^(?:ustaw|zmien) mi /,'ustaw ')
  .replace(/^(?:ustaw |zmien )?(?:temperature|klimatyzacje|klime) (?:na )?(u pasazera|u kierowcy|w obu strefach) (?:na )?(.+)$/,'$1 ustaw $2')
  .replace(/^(?:zwieksz|podnies) temperature do /,'ustaw ')
  .replace(/^(?:zmniejsz|obniz) temperature do /,'ustaw ')
  .replace(/^(?:ustaw |zmien )?temperature na /,'ustaw ')
  .replace(/^(?:ile jest stopni|ile mamy stopni|jaka temperatura|pokaz ustawione temperatury)$/,'pokaz temperatury');
 if(/^(powtorz odpowiedz|co powiedzialas|powtorz ostatnia odpowiedz)$/.test(s))return {type:'replay'};
 if(/^(mow wolniej|wolniej mow|zwolnij tempo mowy)$/.test(s))return {type:'settings',rate:135};
 if(/^(mow szybciej|szybciej mow|przyspiesz tempo mowy)$/.test(s))return {type:'settings',rate:183};
 if(/^(mow normalnie|normalne tempo mowy)$/.test(s))return {type:'settings',rate:158};
 if(/^(wylacz odpowiedzi glosowe|wycisz asystenta|tylko sygnaly)$/.test(s))return {type:'settings',talk:false};
 if(/^(wlacz odpowiedzi glosowe|wlacz glos asystenta|odcisz asystenta)$/.test(s))return {type:'settings',talk:true};
 const profile=s.match(/^(zapisz|zapamietaj|wlacz|przywroc|ustaw|pokaz) profil (miasto|trasa|noc)$/);
 if(profile){
  const slot=profile[2];
  if(profile[1]==='pokaz')return {type:'profile',slot};
  return Object.assign({type:'temp',zone:'both',slot},/^(zapisz|zapamietaj)$/.test(profile[1])?{save:true}:{recall:true});
 }
 if(/^(anuluj|stop|nic|niewazne|nic nie zmieniaj|zostaw jak jest|odwolaj|zrezygnuj|przerwij|jednak nie|nie zmieniaj)$/.test(s))return {type:'cancel'};
 if(/^(cofnij|cofnij zmiane|cofnij ostatnia zmiane|przywroc poprzednie ustawienie|wroc do poprzedniego ustawienia|wroc do poprzednich ustawien|przywroc jak bylo|wroc jak bylo)$/.test(s))return {type:'undo'};
 if(/^(jeszcze|jeszcze troche|jeszcze raz|powtorz zmiane|tak samo jeszcze raz|jeszcze jeden stopien)$/.test(s)){
  if(!last||!last.delta)return null;
  if(s==='jeszcze jeden stopien'&&last.type!=='temp')return null;
  return {type:last.type,delta:s==='jeszcze jeden stopien'?Math.sign(last.delta):last.delta,zone:last.zone,repeat:true};
 }
 if(/^(pomoc|co potrafisz|jakie znasz komendy|pokaz komendy|lista komend|co moge powiedziec)$/.test(s))return {type:'help'};
 if(/^(jaka jest glosnosc|jaki jest poziom glosnosci|pokaz glosnosc|podaj glosnosc|sprawdz glosnosc|jak glosno gra muzyka)$/.test(s))return {type:'volume',query:true};
 const audio=s.match(/^(?:(troche|delikatnie|duzo|znacznie) )?(ciszej|glosniej|przycisz|scisz|podglosnij|poglosnij|zwieksz glosnosc|zmniejsz glosnosc|zrob ciszej|zrob glosniej|jest za glosno|za glosno|za cicho|jest za cicho|muzyka jest za glosna|muzyka jest za cicha)(?: muzyke| radio| dzwiek| glos| muzyka)?(?: o (jeden|dwa|trzy|cztery|piec|[1-5])(?: poziom| poziomy| poziomow| punkty| punktow| punkt)?)?$/);
 if(audio){
  if(audio[1]&&audio[3])return null;
  const step=audio[3]?Number(audio[3])||units.indexOf(audio[3]):!audio[1]?3:/duzo|znacznie/.test(audio[1])?5:1;
  return {type:'volume',delta:/glosniej|podglosnij|poglosnij|zwieksz|cicho|cicha/.test(audio[2])?step:-step};
 }
 const both={type:'temp',zone:'both'};
 if(/^(zrownaj temperatury|wyrownaj temperatury|skopiuj temperature kierowcy|ustaw jak u kierowcy|ustaw u pasazera tak jak u kierowcy|tak samo jak u kierowcy)$/.test(s))return Object.assign(both,{copy:0});
 if(/^(skopiuj temperature pasazera|ustaw jak u pasazera|ustaw u kierowcy tak jak u pasazera|tak samo jak u pasazera)$/.test(s))return Object.assign(both,{copy:1});
 if(/^(zamien temperatury|zamien temperatury miejscami|zamien strefy|zamien ustawienia temperatury)$/.test(s))return Object.assign(both,{swap:true});
 if(/^(zapamietaj temperatury|zapamietaj temperature|zapisz moje temperatury|zapisz ulubione temperatury)$/.test(s))return Object.assign(both,{save:true});
 if(/^(przywroc moje temperatury|ustaw ulubione temperatury|przywroc zapamietane temperatury|ustaw moje temperatury)$/.test(s))return Object.assign(both,{recall:true});
 const pair=s.match(/^(?:ustaw )?(?:kierowca|u kierowcy|dla kierowcy) (.+?) (?:i |a )?(?:pasazer|u pasazera|dla pasazera) (.+)$/);
 if(pair){
  const values=pair.slice(1).map(target);
  return values.every(Number.isFinite)?Object.assign(both,{values}):null;
 }
 let p=s,zone='DR';
 for(const [key,prefix,suffix] of zones){
  const match=s.match(prefix)||s.match(suffix);
  if(match){zone=key;p=match[1];break;}
 }
 const temp={type:'temp',zone};
 if(/^(jaka jest temperatura|ile jest ustawione|ile mam ustawione|jaka temperatura jest ustawiona|pokaz temperatury|pokaz temperature|podaj temperature|sprawdz temperature|pokaz ustawienia klimatyzacji|ile stopni jest ustawione)$/.test(p))return Object.assign(temp,{query:true});
 const preset=p.match(/^(?:ustaw |wlacz )?(?:profil|tryb) (komfort|chlodny|cieply)$/);
 if(preset)return Object.assign(temp,{absolute:({komfort:22,chlodny:20,cieply:24})[preset[1]]});
 p=p.replace(/^(?:jest mi |mi jest |jest |mi |mam |bardzo |troche |strasznie |tu |tutaj )+/,'').replace(/(?: mi| tutaj| w aucie| w samochodzie| w kabinie)+$/,'');
 const n=target(p.replace(/^(?:ustaw temperature|ustaw na temperature|zmien temperature|ustaw klimatyzacje|ustaw klime|klimatyzacja|temperatura|ustaw|chce miec|daj|chce) (?:na )?/,''));
 if(n!==undefined)return Object.assign(temp,{absolute:n});
 p=p.replace(/^(?:o )?(poltora|pol|jeden|dwa|trzy|0\.5|1\.5|[123])(?: stopien| stopnie| stopnia| stopni)? (cieplej|chlodniej|zimniej)$/,'$2 o $1');
 const step=p.match(/(?:^| )(?:o )?(poltora|pol|jeden|dwa|trzy|0\.5|1\.5|[123])(?: stopien| stopnie| stopnia| stopni)?$/);
 let amount=1;
 if(step){
  amount=Number(step[1])||({pol:0.5,poltora:1.5,jeden:1,dwa:2,trzy:3})[step[1]];
  p=p.slice(0,step.index);
 }
 if(!step&&/^(plus|minus|obniz|podnies)$/.test(p))return null;
 if(/^(goraco|za cieplo|za goraco|cieplo|chlodniej|zimniej|ochlodz|zrob chlodniej|zrob zimniej|obniz temperature|zmniejsz temperature|schlodz auto|za duszno|duszno|parno|schlodz wnetrze|schlodz samochod|ochlodz kabine|daj chlodniej|daj zimniej|chce chlodniej|zejdz z temperatura|temperatura w dol|minus|obniz|zmniejsz ogrzewanie)$/.test(p))return Object.assign(temp,{delta:-amount});
 if(/^(zimno|za zimno|grzej|za chlodno|chlodno|cieplej|zrob cieplej|podnies temperature|zwieksz temperature|ogrzej auto|podgrzej|marzne|zmarzlem|zmarzlam|ogrzewaj|ogrzej wnetrze|ogrzej kabine|ogrzej samochod|daj cieplej|chce cieplej|podkrec ogrzewanie|temperatura w gore|plus|podnies)$/.test(p))return Object.assign(temp,{delta:amount});
 return null;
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
async function execute(car,cmd,last,guard,planOnly){
 guard();
 const prefs=car.settings||(car.settings=require('./preferences').open());
 if(cmd.type==='settings')return prefs.change(cmd);
 if(cmd.type==='profile'){
  const values=prefs.read(cmd.slot);
  if(!values)throw Error('Najpierw zapamietaj temperatury');
  return {values,message:'Profil '+cmd.slot+'  '+values.join(' / ')+' C',spoken:'Profil '+cmd.slot+'. '+require('./replies').pair(values)};
 }
 if(cmd.type==='both'||(cmd.type==='undo'&&last&&last.type==='both')){
  const backwards=cmd.type==='undo';
  const actions=backwards?last.results.slice().reverse().map(r=>[{type:'undo'},r]):cmd.steps.map(c=>[c,null]);
  // Prepare both before the first write. Each commit rechecks live state.
  const plans=[];
  for(const [action,prior] of actions)plans.push(await execute(car,action,prior,guard,true));
  const results=[];
  for(const plan of plans){
   try{guard();results.push(await plan());}
   catch(e){
    if(!results.length)throw e;
    return {partial:true,results,message:'Druga zmiana niepotwierdzona. Sprawdz panel'};
   }
  }
  return {type:'both',results};
 }

 if(cmd.type==='help')return {message:'Zimno mi / Ciszej / Pokaz temperatury / Cofnij'};
 const undo=cmd.type==='undo';
 if(undo&&!last)throw Error('Brak ostatniej zmiany');
 const kind=undo?last.type:cmd.type;
 if(!['volume','temp'].includes(kind))throw Error('Nieznana komenda');
 const vol=kind==='volume';
 async function read(){
  if(!vol)return (await levels(car)).map(v=>v.c);
  const rawInfo=await car.getLiveMainSinkInfo();
  const info=car.music?await car.music.original(rawInfo):rawInfo;
  if(!info||!Number.isInteger(info.volume)||info.muted||info.volume<0||info.volume>100)throw Error('Brak skali glosnosci');
  return [info.volume];
 }
 const before=await read();
 guard();
 if(cmd.query)return {values:before,message:vol?'Glosnosc '+before[0]:'Nastawy: kierowca '+before[0]+' C / pasazer '+before[1]+' C'};
 if(cmd.save){
  if(before.some(v=>v<18||v>28))throw Error('Poza zakresem 18 do 28 C');
  prefs.set(cmd.slot||'moje',before);
  return {message:'Zapisano '+(cmd.slot||'moje')+'  '+before.join(' / ')+' C'};
 }
 const favorite=prefs.read(cmd.slot||'moje');
 if(cmd.recall&&!favorite)throw Error('Najpierw zapamietaj temperatury');
 if(cmd.repeat&&(!last||!equal(before,last.after)))throw Error('Ustawienia zmienione recznie');
 const pair=cmd.recall?favorite:cmd.swap?before.slice().reverse():
  cmd.copy!==undefined?[before[cmd.copy],before[cmd.copy]]:cmd.values;
 if(undo&&!equal(before,last.after))throw Error('Ustawienia zmienione recznie');
 const after=undo?last.before.slice():before.map((v,i)=>{
  if(!vol&&cmd.zone!=='both'&&cmd.zone!==['DR','PS'][i])return v;
  const n=pair?pair[i]:cmd.absolute!==undefined?cmd.absolute:v+cmd.delta;
  if(!Number.isFinite(n)||(vol?(n<0||n>100||n>v&&n>60):(n<18||n>28)))throw Error('Poza zakresem');
  return n;
 });
 if(equal(before,after))throw Error('Juz ustawione');
 if(vol&&after[0]>before[0]&&after[0]>60)throw Error('Limit glosnosci');
 if(!vol&&planOnly)buildFront(car,0,0);
 if(planOnly)return commit;
 return commit();
 async function commit(){
 if(vol){
  guard();
  if(!equal(before,await read()))throw Error('Glosnosc zmieniona recznie');
  guard();
  if(car.music&&car.music.session){
   // The music stays low until speech finishes. No success is announced here.
   car.music.session.pending=after[0];
   return {type:kind,before,after,delta:undo?null:cmd.delta,pending:true};
  }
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
}
module.exports={parse,execute};
