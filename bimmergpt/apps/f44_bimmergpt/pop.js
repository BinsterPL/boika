'use strict';
const bass=require('./bass');
const low='1/2',high='1/3';
function valid(s){
 return !!(s&&s.values&&bass.clean(s)&&Number.isInteger(s.values[high])&&Math.abs(s.values[high])<=12);
}
function follows(list,b){
 if(!valid(b))return false;
 if(!list.length)return true;
 const a=list[list.length-1],key=list.length===1?low:high;
 return valid(a)&&a.values[key]!==0&&bass.same({values:Object.assign({},a.values,{[key]:0}),failed:0,skipped:0},b);
}
function pair(s){return s.values[low]+' / '+s.values[high];}
function validHistory(samples){
 return Array.isArray(samples)&&samples.length<=3&&samples.every((s,i)=>follows(samples.slice(0,i),s));
}
function summary(samples,answers){
 return samples.map((s,i)=>pair(s)+' '+(answers[i]===true?'trzaski':answers[i]===false?'czysto':'?')).join('; ');
}
function result(ans){
 if(!ans[0])return 'Brak trzaskow na starcie. Powtorz na innym fragmencie.';
 if(!ans[1]&&!ans[2])return 'Poprawa po wyzerowaniu basu. Powtorz probe.';
 if(ans[1]&&!ans[2])return 'Poprawa dopiero po wyzerowaniu obu suwakow.';
 if(ans[1]&&ans[2])return 'Trzaski pozostaly. Porownaj USB i CarPlay.';
 return 'Wynik zmienny. Powtorz przy tej samej glosnosci.';
}
// One transition at a time, between adjacent settings actually observed in the car.
async function switchOne(bus,read,samples,from,to){
 if(!validHistory(samples)||samples.length!==3||!Number.isInteger(from)||!Number.isInteger(to)||
    !samples[from]||!samples[to]||Math.abs(from-to)!==1)throw Error('Profil');
 const type=Math.min(from,to)===0?2:3;
 const control=await bus.proxy('org.genivi.am.commandinterface.CommandControl','1');
 const vehicle=await bus.proxy('de.bmw.infotainment.vehicle.Vehicle2','1');
 if(!bass.same(samples[from],await read()))throw Error('Zmiana ustawien');
 const speed=await vehicle.getValue('statusCarSpeed2',1500);
 if(!speed||speed.speedVehicleCentreOfGravity!==0)throw Error('Postoj');
 const value=samples[to].values['1/'+type];
 const reply=await bus.call(control,'setMainSinkSoundProperty',{sinkID:1,soundProperty:{type,value}},2000);
 if(!reply||[0,6,'E_OK'].indexOf(reply.amError)<0)throw Error('Odpowiedz');
 await new Promise(resolve=>setTimeout(resolve,300));
 if(!bass.same(samples[to],await read()))throw Error('Odczyt kontrolny');
}
function create(ctx,read,save){
 let samples=[],answers=[],action=0,position=2,armed=0,note='',time=0,locked=false;
 const file=ctx.dataDir&&require('path').join(ctx.dataDir,'pop-test.json');
 function persist(){
  if(!file)return;
  try{
   const fs=require('fs');
   if(samples.length&&answers.length<3){
    fs.writeFileSync(file+'.tmp',JSON.stringify({samples,answers,time}));
    fs.renameSync(file+'.tmp',file);
   }else if(fs.existsSync(file))fs.unlinkSync(file);
  }catch(e){ctx.log.warn(String(e));}
 }
 function expired(){return samples.length&&(Date.now()<time||Date.now()-time>1200000);}
 if(file)try{
  const prev=JSON.parse(require('fs').readFileSync(file,'utf8'));
  if(Array.isArray(prev.samples)&&prev.samples.length<=3&&prev.samples.every((v,i)=>follows(prev.samples.slice(0,i),v)||(i>0&&valid(v)&&v.values[i===1?low:high]===0&&bass.same(prev.samples[i-1],v)))&&Number.isFinite(prev.time)&&Array.isArray(prev.answers)&&
    prev.answers.every(v=>typeof v==='boolean')&&prev.answers.length<3&&
    [0,1].indexOf(prev.samples.length-prev.answers.length)>=0){
   samples=prev.samples;answers=prev.answers;time=prev.time;locked=!validHistory(samples);
   if(expired()){samples=[];answers=[];locked=false;}
  }
 }catch(e){}
 function reset(){
  samples=[];answers=[];position=2;action=0;armed=0;locked=false;persist();
  note='Test wyzerowany. Sprawdz suwaki w BMW.';
 }
 function options(){
  if(answers.length<3)return samples.length>answers.length?['Slysze trzaski','Brak trzaskow','Zacznij od nowa']:['Odczytaj HiFi','Zacznij od nowa'];
  return ['Pokaz raport QR'].concat(locked?[]:[position-1,position+1].filter(i=>samples[i]).map(i=>'Ustaw '+pair(samples[i]))).concat(['Zacznij od nowa']);
 }
 function view(){
  const n=answers.length;
  const title=n===3?'Wynik odsluchu':samples.length>n?'Odtworz te same 10 sekund':'Krok '+(n+1)+' / 3';
  const hint=n===3?result(answers):samples.length>n?'Dalej zmienia odpowiedz. Wybierz zatwierdza.':
   ['Zanotuj ustawienia. Ustaw niska glosnosc.','W BMW ustaw tylko bas na 0. Wroc do testu.','Zostaw bas na 0. Ustaw wysokie na 0 w BMW.'][n];
  return [title,hint,summary(samples,answers)||'Kolejnosc odczytow: 1/2 oraz 1/3',
   (armed>Date.now()?'Potwierdz ponownie: ':'Wybierz: ')+options()[action],
   note||'Dalej: zmien opcje. Menu: wyjdz bez zapisu do BMW.'];
 }
 async function select(){
  if(expired()){reset();note='Minelo 20 minut. Sprawdz suwaki recznie.';return;}
  const option=options()[action];note='';
  if(option==='Zacznij od nowa'){reset();return;}
  if(answers.length===3){
   if(action===0){
    try{
     const fresh=await read();
     if(!valid(fresh)){note='Niepelny odczyt. Powtorz skan.';return;}
     save(fresh,summary(samples,answers));return 'qr';
    }catch(e){note='Brak odczytu. Powtorz skan.';return;}
   }
   if(Date.now()>=armed){armed=Date.now()+10000;note='Scisz muzyke. Potwierdz w 10 s lub anuluj przez Dalej.';return;}
   armed=0;
   const dest=[position-1,position+1].filter(i=>samples[i])[action-1];
   try{
    await switchOne(ctx.signals,read,samples,position,dest);
    position=dest;save(samples[position],summary(samples,answers));note='Potwierdzony odczyt: '+pair(samples[position]);
   }catch(e){locked=true;note='Sprawdz recznie. Start: '+pair(samples[0]);ctx.log.warn(String(e));}
   action=0;return;
  }
  if(samples.length===answers.length){
   try{
    const b=await read();
    if(!follows(samples,b)){note='Odczyt nie pasuje. Sprawdz suwaki i zrodlo.';return;}
    if(!samples.length)time=Date.now();
    samples.push(b);
    if(!b.values[low]&&samples.length===1)note='Bas juz na 0. Brak pelnej kalibracji.';
   }catch(e){note='Brak odczytu. Sprobuj ponownie.';return;}
  }else{
   answers.push(action===0);
   if(answers.length<3&&samples[0].values[answers.length===1?low:high]===0){
    // No evidence for this control. Skip its redundant sample and disable writes.
    samples.push(samples[samples.length-1]);locked=true;
    note='Suwak juz na 0. Zapis zablokowany.';
   }
  }
  action=0;persist();save(samples[samples.length-1],summary(samples,answers));
 }
 return {view,select,next(){armed=0;note='';action=(action+1)%options().length;},leave(){armed=0;action=0;}};
}
module.exports={create,validHistory,switchOne,result};
