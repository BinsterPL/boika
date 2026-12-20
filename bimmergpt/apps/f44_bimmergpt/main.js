'use strict';
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const probe=require('./scan');
const guide = [
 ['Wybierz 10 sekund utworu','Na postoju ustaw niska glosnosc. Zanotuj ustawienia.','Powtorz fragment dwa razy. Uzyj Dalej po kazdym kroku.'],
 ['Sprawdz nagranie','Posluchaj tego samego fragmentu na sluchawkach.','Trzask w tym samym miejscu? Sprawdz inna wersje utworu.'],
 ['Porownaj zrodla','Odtworz ten sam plik przez CarPlay i USB, jesli dostepne.','Problem tylko w CarPlay? Sprawdz korektor w telefonie.'],
 ['Odizoluj kanal','Zmien balans, a potem przod i tyl w menu audio BMW.','Zanotuj, gdzie trzask jest najsilniejszy. Wroc do centrum.'],
 ['Porownaj bas','Jesli bas byl podbity, ustaw go na zero i powtorz probe.','Nagraj oba warianty drugim telefonem w tej samej pozycji.'],
 ['Zakoncz test','Przywroc ustawienia. Otworz AudioLab.html na komputerze.','Porownaj nagrania A i B. Dalej wraca do poczatku.']
];
mgu.run({async start(ctx) {
 let mode=0, baseline=null, frames=[], page=0, heading="", busy=false, note="", step=0, events=[], total=0, listening=false;
 const file=ctx.dataDir && require('path').join(ctx.dataDir,'audio-last.json');
 if(file)try{
  const prev=JSON.parse(require('fs').readFileSync(file,'utf8'));
  const age=Date.now()-prev.time;
  if(age>=0&&age<1800000&&prev.values&&typeof prev.values==='object')baseline=prev;
 }catch(e){}
 if(ctx.wheel && typeof ctx.wheel.onInput==='function') {
  try {
   ctx.wheel.onInput(function(e) {
    if(!e || !(e.menu || e.steps || e.press)) return;
    total++;
    events.unshift('#'+total+'   '+[e.menu?'MENU':'',e.press?'KLIK':'',e.steps?'OBROT '+e.steps:''].filter(Boolean).join('   '));
    events.length=Math.min(3,events.length);
   }); listening=true;
  } catch(err) {ctx.log.warn(String(err));}
 }
 ctx.ui.onClick('BTN_WHEEL',()=>{if(mode===0){events=[];total=0;} mode=0;});
 ctx.ui.onClick('BTN_AUDIO',()=>{mode=1;step=0;});
 ctx.ui.onClick('BTN_NEXT',()=>{if(mode===2){page=(page+1)%Math.max(1,frames.length);}else{if(mode===1) step=(step+1)%guide.length;mode=1;}});
 ctx.ui.onClick('BTN_SCAN',async ()=>{
  mode=2;
  if(busy)return;
  busy=true; page=0; frames=[]; heading='Odczyt audio...';note='Bez zapisu do samochodu';
  let timer;
  try{
   const b=await Promise.race([probe.scan(ctx.signals),new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),20000);})]);
   frames=probe.pages(baseline,b);
   heading=(baseline?'Zmiany od ostatniego skanu':'Wyjscie / typ     wartosc')+'    |    Bledy: '+b.failed+'    Pominieto: '+b.skipped;
   note='Dalej: kolejna strona. Zmien bas o 1 w BMW i powtorz skan.';
   if(Object.keys(b.values).length){
    baseline=b;
    if(file)try{
     const fs=require('fs');
     fs.writeFileSync(file+'.tmp',JSON.stringify({time:Date.now(),values:b.values}));
     fs.renameSync(file+'.tmp',file);
    }catch(err){note='Odczyt w pamieci do zamkniecia aplikacji.';}
   }
   else note='Nie ustalono ustawien HiFi. Sprawdz dostepnosc danych.';
  }catch(e){heading='Odczyt niedostepny';note='Sprawdz log MGU Store. To nie jest diagnoza awarii.';ctx.log.warn(String(e));}
  finally{clearTimeout(timer);busy=false;}
 });
 ctx.loop('MAIN',2,()=>{
  const t=ctx.theme(), c=ctx.canvas(1600,520).clear(t.bg);
  G.frame(c,t,['Kierownica','Poradnik','HiFi'],mode,[]);
  function label(msg,y,size,dim){c.text(msg,66,y,size,dim?t.dim:(t.text || t.dim),{font:dim?'label':'bold'});}
  label('F44   /   BIMMERGPT LAB     +     TYLKO NA POSTOJU',105,25,true);
  if(mode===2){
   label(heading,173,32);
   (frames[page]||[]).forEach((line,i)=>label(line,234+i*49,30));
   label((frames.length?(page+1)+'/'+frames.length+'   ':'')+note,463,26,true);
  } else if(mode===1){
   const a=guide[step];label((step+1)+' / 6     '+a[0],200,40);
   label(a[1],300,30);label(a[2],375,30,true);
  } else {
   label(!listening?'Brak interfejsu rolki':total?'Odebrane zdarzenia: '+total:'Porusz prawa rolka na kierownicy',182,38);
   (events.length?events:['Brak zdarzen. To nie oznacza awarii.']).forEach((v,i)=>label(v,252+54*i,30));
   label('Odczyt pasywny. Przycisk mikrofonu poza zakresem testu.',460,25,true);
  }
  return ctx.ui.image('MAIN_GFX',c);
 });
}});
