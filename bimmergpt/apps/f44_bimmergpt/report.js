'use strict';
function prompt(s,delta){
 const vals=s?Object.keys(s.values).slice(0,12).map(k=>k+'='+s.values[k]).join(' '):'brak';
 return 'BMW F44 218d HiFi. Trzaski w muzyce. Skan wyjscie/typ=wartosc (do 12): '+vals+
 (s?' Bledy odczytu '+s.failed+', pominiete wyjscia '+s.skipped:'')+
 ' Zmiany: '+(delta||'brak danych')+'. To nie kody awarii. Zaproponuj po polsku test na postoju.';
}
function make(qr,s,delta){
 const raw=prompt(s,delta);
 const bytes=Buffer.from(raw,'utf8');
 for(let version=7;version<=25;version++){
  if(qr.capacity(version,'M')>=bytes.length)return qr.encode(bytes,{version,ecl:'M'});
 }
 throw Error('Raport za dlugi');
}
function draw(c,q){
 const sc=c.textScale||1, unit=Math.max(1,Math.floor(414*sc/(q.size+8)))/sc;
 const left=Math.round(58*sc)/sc,top=Math.round(76*sc)/sc;
 c.fillRect(left,top,unit*(q.size+8),unit*(q.size+8),'#ffffff');
 for(let y=0;y<q.size;y++)for(let x=0;x<q.size;){
  if(!q.get(x,y)){x++;continue;}
  let j=x+1;while(j<q.size&&q.get(j,y))j++;
  c.fillRect(left+(x+4)*unit,top+(y+4)*unit,(j-x)*unit,unit,'#000000');x=j;
 }
}
module.exports={prompt,make,draw};
