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
 const bass=require('./bass'), report=require('./report');
 const catalog=require('./catalog');
 let capabilities=null,parts=[],part=0,code=null;
 function loadPart(){
  code=null;
  if(parts.length)try{code=catalog.encode(require('./kit/qr'),parts[part]);}catch(e){ctx.log.warn(String(e));}
 }
 function showCapabilities(){
  mode=8;part=0;
  if(!capabilities){
   capabilities=catalog.collect((ctx.spec&&ctx.spec.config&&ctx.spec.config.comfort)||{});
   parts=catalog.pages(capabilities);
  }
  loadPart();
 }
 const comfort=require('./comfort').create(ctx);
 let voicePage=0;
 const examples=[
  ['Krotko nacisnij mikrofon. Po sygnale powiedz','Zimno mi   /   Goraco mi   /   Ustaw 21 stopni u pasazera','Ciszej   /   Glosniej   /   Jeszcze troche   /   Cofnij'],
  ['Temperatura   /   od 18 do 28 C','Pol stopnia cieplej   /   U pasazera chlodniej o dwa stopnie','Kierowca 21 pasazer 23   /   Wyrownaj temperatury'],
  ['Strefy i profile   /   domyslnie kierowca','Zamien temperatury   /   Ustaw jak u pasazera','Tryb komfort w obu strefach   /   Tryb cieply   /   Tryb chlodny'],
  ['Pamiec temperatur   /   odczyt na ekranie','Zapamietaj temperatury   /   Przywroc moje temperatury','Pokaz temperatury   /   Jaka jest glosnosc'],
  ['Muzyka   /   zmiana od 1 do 5 jednostek','Delikatnie ciszej   /   Podglosnij muzyke o dwa','Scisz radio o piec   /   Jeszcze raz   /   Cofnij zmiane'],
  ['Voice 0.3   /   Dwie zmiany jednym zdaniem','Zimno mi i scisz radio   /   Ciszej i ustaw 22 stopnie','Cofnij - przywroc obie potwierdzone zmiany'],
  ['Voice 0.3   /   Profile temperatury: Miasto, Trasa, Noc','Zapisz profil trasa   /   Pokaz profil trasa','Wlacz profil trasa - ustawia obie strefy'],
  ['Voice 0.3   /   Odpowiedzi po polsku','Mow wolniej   /   Mow szybciej   /   Powtorz odpowiedz','Wycisz asystenta   /   Wlacz glos asystenta']
 ];
 const menu=['Skan i porownanie HiFi','Kalibracja i test basu','Raport QR do ChatGPT','Test prawej rolki','Poradnik odsluchu','Glos i temperatura','Test trzaskow'];
 let index=0,delta='',qr=null,stage=0,first,lower,cal,stamp=0,arm=0,last=0;
 mode=5;
 // Resume measurements only. Never persist confirmation or authority to write.
 const session=ctx.dataDir&&require('path').join(ctx.dataDir,'bass-readings.json');
 function saveSession(){
  if(!session)return;
  try{
   const fs=require('fs');
   if(stage===1||stage===2){
    fs.writeFileSync(session+'.tmp',JSON.stringify({stage,stamp,first,lower}));
    fs.renameSync(session+'.tmp',session);
   }else if(fs.existsSync(session))fs.unlinkSync(session);
  }catch(e){ctx.log.warn(String(e));}
 }
 if(session)try{
  const prev=JSON.parse(require('fs').readFileSync(session,'utf8'));
  const age=Date.now()-prev.stamp;
  if(age>=0&&age<600000&&bass.clean(prev.first)&&
     (prev.stage===1||(prev.stage===2&&bass.down(prev.first,prev.lower)))){
   first=prev.first;lower=prev.lower;stage=prev.stage;stamp=prev.stamp;
   index=1;mode=3;note='Wznowiono pomiar. Dalej anuluje sesje.';
  }
 }catch(e){}
 function remember(b){
  if(!Object.keys(b.values).length)return;
  baseline=b;
  if(file)try{
   const fs=require('fs');
   fs.writeFileSync(file+'.tmp',JSON.stringify({time:Date.now(),values:b.values}));
   fs.renameSync(file+'.tmp',file);
  }catch(err){note='Odczyt w pamieci do zamkniecia aplikacji.';}
 }
 async function read(){
  let timer;
  try{return await Promise.race([probe.scan(ctx.signals),new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),20000);})]);}
  finally{clearTimeout(timer);}
 }
 async function scan(){
  mode=2; page=0; frames=[]; heading='Odczyt audio...';note='Bez zapisu do samochodu';
  try{
   const b=await read();
   frames=probe.pages(baseline,b);
   delta=baseline?frames[0].join(', ').replace(/ +/g,' ').slice(0,84):'pierwszy skan';
   heading=(baseline?'Od poprzedniego skanu':'Wyjscie / typ     wartosc')+'    |    Bledy: '+b.failed+'    Pominieto: '+b.skipped;
   note='Dalej: kolejna strona. Wybierz: raport QR.';
   if(Object.keys(b.values).length)remember(b);
   else{baseline=null;note='Brak danych. Sprawdz dostepnosc HiFi.';}
  }catch(e){baseline=null;delta='odczyt niedostepny';heading='Odczyt niedostepny';note='Sprawdz log MGU Store. To nie jest diagnoza awarii.';ctx.log.warn(String(e));}
 }
 function showQR(){
  mode=4;qr=null;
  try{qr=report.make(require('./kit/qr'),baseline,delta);}catch(e){ctx.log.warn(String(e));}
 }
 function reset(){stage=0;cal=null;arm=0;first=null;lower=null;saveSession();}
 async function tune(){
  note='';
  if(stage && (Date.now()-stamp>600000||Date.now()<stamp)){reset();note='Minelo 10 minut. Sprawdz bas w BMW.';return;}
  if(stage>=3){
   if(!arm||Date.now()>arm){arm=Date.now()+10000;return;}
   arm=0;
   const restore=stage===4,original=cal.high.values['1/2'];
   try{
    const b=await bass.apply(ctx.signals,read,cal,restore);
    remember(b);stage=restore?3:4;
    delta='bas '+(restore?'przywrocony':'obnizony')+' do '+b.values['1/2'];
    note='Odczyt potwierdzil zmiane. Bas: '+b.values['1/2'];
   }catch(e){
    ctx.log.warn(String(e));reset();
    note='Brak potwierdzenia. Sprawdz bas w BMW. Start: '+original;
   }
   return;
  }
  try{
   const b=await read();
   if(!bass.clean(b))throw Error('Niepelny odczyt lub brak 1/2.');
   if(stage===0){first=b;stamp=Date.now();stage=1;}
   else if(stage===1){
    if(!bass.down(first,b))throw Error('Oczekiwano tylko basu -1.');
    lower=b;stage=2;
   }else{
    cal=bass.calibrate(first,lower,b);
    if(!cal)throw Error('Brak powrotu do pierwszego odczytu.');
    stage=3;delta='potwierdzono sekwencje 1/2: A, A-1, A';
   }
   saveSession();remember(b);
  }catch(e){
   const initial=first?' Poczatkowe 1/2: '+first.values['1/2']:'';
   reset();note='Test przerwany. Sprawdz ustawienia BMW.'+initial;ctx.log.warn(String(e));
  }
 }
 const pop=require('./pop').create(ctx,read,(data,msg)=>{remember(data);delta=msg;});
 function bind(key,fn){
  ctx.ui.onClick(key,async()=>{
   if(busy||Date.now()-last<380)return;
   last=Date.now();busy=true;
   if(mode===7&&key!=='BTN_AUDIO'&&key!=='BTN_NEXT')pop.leave();
   if(mode===6&&key!=='BTN_NEXT')comfort.close();
   if(key!=='BTN_AUDIO')arm=0;
   try{await fn();}finally{busy=false;}
  });
 }
 bind('BTN_WHEEL',()=>{mode=5;note='';arm=0;});
 bind('BTN_SCAN',scan);
 bind('BTN_NEXT',()=>{
  if(mode===9){if(++voicePage>=examples.length)showCapabilities();return;}
  if(mode===8&&parts.length>1){part=(part+1)%parts.length;loadPart();}
  if(mode===7)pop.next();
  if(mode===6)comfort.next();
  if(mode===5)index=(index+1)%menu.length;
  if(mode===2)page=(page+1)%Math.max(1,frames.length);
  if(mode===1)step=(step+1)%guide.length;
  if(mode===0){events=[];total=0;}
  if(mode===3){reset();note='Test anulowany. Przywroc bas recznie w BMW.';}
  if(mode===4)mode=5;
 });
 bind('BTN_AUDIO',async()=>{
  if(mode===8){mode=6;comfort.open();return;}
  if(mode===7){if(await pop.select()==='qr')showQR();return;}
  if(mode===2)return showQR();
  if(mode===3)return tune();
  if(mode===4){mode=5;return;}
  if(mode!==5){mode=5;return;}
  if(index===0)return scan();
  if(index===1){mode=3;note='';return;}
  if(index===2)return showQR();
  if(index===3){mode=0;return;}
  if(index===6){mode=7;return;}
  if(index===5){voicePage=0;mode=9;return;}
  mode=1;step=0;
 });
 ctx.loop('MAIN',2,()=>{
  const t=ctx.theme(), c=ctx.canvas(1600,520).clear(t.bg);
  G.frame(c,t,['BimmerGPT Lab     /     0.2.6'],0,[]);
  function label(msg,y,size,dim,x){c.text(msg,x||66,y,size,dim?t.dim:t.text,{font:dim?'label':'bold'});}
  if(mode===9){
   let info='Osobny dodatek w MGU Store. Brak statusu.';
   try{
    const data=JSON.parse(require('fs').readFileSync('/run/bimmer-voice-pl/status.json','utf8'));
    if(Math.abs(Date.now()-data.time)<25000)info=String(data.message).slice(0,55);
   }catch(e){}
   label('BIMMER VOICE PL    /    NA POSTOJU',105,25,true);
   label(info,178,36,false);
   const lines=examples[voicePage];
   label(lines[0],244,27,true);
   label(lines[1],307,31,false);
   label(lines[2],364,30,false);
   label((voicePage+1)+' / '+examples.length+'     Dalej - '+(voicePage===examples.length-1?'katalog MGU':'kolejne komendy')+'     Wybierz - powrot',452,25,true);
  }else if(mode===8){
   if(code)report.draw(c,code);
   const x=code?515:66;
   label('GLOS I TEMPERATURA   /   F44',119,28,true,x);
   label(code?'Nazwy funkcji   '+(part+1)+' / '+parts.length:
     capabilities.available?'Brak pasujacych nazw':'Brak dostepu do katalogu MGU',202,36,false,x);
   label(code?'Kod zawiera tylko nazwy i rodzaje dostepu.':'Brak danych nie oznacza awarii.',275,28,false,x);
   label(code?'Bez VIN, nagran i wartosci z samochodu.':'Nie zmieniono ustawien samochodu.',330,26,true,x);
   label((parts.length>1?'Dalej: kolejny kod. ':'')+'Wybierz: szczegoly. Menu: wroc.',430,25,true,x);
  }else if(mode===7){
   label('TEST TRZASKOW   /   NA POSTOJU',99,24,true);
   const lines=pop.view();
   if(busy)lines[3]='Sprawdzam...';
   lines.forEach((v,i)=>label(v,[166,232,300,385,470][i],[38,29,26,34,25][i],i===2||i===4));
  }else if(mode===6){
   const view=comfort.view();
   label('GLOS I TEMPERATURA    /    '+view.num,105,24,true);
   view.lines.forEach((v,i)=>label(v,184+i*70,i===0?36:28,i>1));
   label('Dalej: szczegoly testu. Menu: zakoncz odczyt.',470,25,true);
  }else if(mode===4){
   if(qr)report.draw(c,qr);
   label('Raport do ChatGPT',155,40,false,540);
   label(qr?'Zeskanuj tekst kodu i wklej go do czatu.':'Brak kodu QR. Uzyj zdjecia ekranu.',240,30,false,540);
   label(baseline?'Ostatni odczyt HiFi. Bez VIN i nagrania.':'Brak odczytu HiFi. Tylko opis objawu.',305,28,true,540);
   label('Rozmowa: CarPlay > ChatGPT > Glos',393,29,true,540);
  }else if(mode===5){
   label('F44    /    TYLKO NA POSTOJU',99,24,true);
   menu.forEach((v,i)=>{
    const y=141+i*45;
    if(index===i)c.fillRect(48,y-33,1090,41,'#164776');
    label('0'+(i+1)+'     '+v,y,29,index!==i);
   });
   label('Dalej: zmien pozycje. Wybierz: otworz. Menu: powrot.',472,25,true);
  }else if(mode===3){
   const active=arm>Date.now();
   label('HIFI   /   TEST NA POSTOJU    '+(first?'  /   START 1/2: '+first.values['1/2']:''),100,26,true);
   label(busy?'Sprawdzam...':['1 / 3    Odczyt wyjsciowy','2 / 3    Zmniejsz bas o 1 w BMW','3 / 3    Przywroc bas w BMW','Test: obniz bas o 1','Przywroc poczatkowy bas'][stage],184,39);
   label(stage<3?'Wybierz: odczytaj po ustawieniu. Zmieniaj tylko bas.':active?'Wybierz ponownie w 10 s, aby zapisac.':'Wybierz: przygotuj zmiane. Drugi klik potwierdza.',260,31);
   label('Menu: powrot. Dalej: anuluj bez zapisu.',325,27,true);
   label(note||'Po wyjsciu z aplikacji sprawdz bas w menu BMW.',439,27,true);
  }else if(mode===2){
   label(heading,134,32);
   (frames[page]||[]).forEach((line,i)=>label(line,205+i*55,30));
   label((frames.length?(page+1)+'/'+frames.length+'   ':'')+note,463,26,true);
  }else if(mode===1){
   const a=guide[step];label((step+1)+' / 6     '+a[0],185,40);
   label(a[1],280,30);label(a[2],355,30,true);label('Dalej: nastepny krok',450,26,true);
  }else{
   label(!listening?'Brak interfejsu rolki':total?'Odebrane zdarzenia: '+total:'Porusz prawa rolka na kierownicy',155,38);
   (events.length?events:['Brak zdarzen. To nie oznacza awarii.']).forEach((v,i)=>label(v,235+i*55,30));
   label('Dalej: wyzeruj. Przycisk mikrofonu pozostaje w BMW.',460,25,true);
  }
  return ctx.ui.image('MAIN_GFX',c);
 });
}});
