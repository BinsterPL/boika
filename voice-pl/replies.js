'use strict';
function degree(n){
 const whole=Math.floor(n);
 if(n!==whole)return whole+' i pół stopnia';
 return whole+([2,3,4].includes(whole%10)&&![12,13,14].includes(whole%100)?' stopnie':' stopni');
}
function pair(a){return 'Kierowca, '+degree(a[0])+'. Pasażer, '+degree(a[1])+'.';}
function spoken(cmd,r){
 if(r&&r.spoken)return r.spoken;
 if(r&&r.type==='both'){
  const t=r.results.find(v=>v.type==='temp'),a=r.results.find(v=>v.type==='volume');
  return pair(t.after)+' Głośność '+a.after[0]+'.';
 }
 if(cmd.type==='cancel')return 'Anulowano.';
 if(cmd.type==='help')return 'Powiedz na przykład: zimno mi, ciszej albo pokaż temperatury.';
 if(cmd.save&&cmd.slot)return 'Zapisałam profil '+cmd.slot+'.';
 if(cmd.save)return 'Zapamiętałam temperatury obu stref.';
 if(cmd.query)return cmd.type==='volume'?'Głośność na poziomie '+r.values[0]+'.':pair(r.values);
 if(r.type==='volume')return 'Głośność na poziomie '+r.after[0]+'.';
 if(r.before[0]!==r.after[0]&&r.before[1]!==r.after[1]){
  return r.after[0]===r.after[1]?'W obu strefach ustawiono '+degree(r.after[0])+'.':pair(r.after);
 }
 const i=r.before[0]===r.after[0]?1:0;
 const action=cmd.type==='undo'?'Przywróciłam':r.after[i]>r.before[i]?'Podniosłam':'Obniżyłam';
 return action+' temperaturę '+(i?'pasażera':'kierowcy')+'. Teraz '+degree(r.after[i])+'.';
}
function failure(s){
 if(/^M28/.test(s))return 'Rozpoznawanie trwało za długo. Powtórz polecenie.';
 if(/^M24/.test(s))return 'Błąd rozpoznawania mowy. Spróbuj ponownie.';
 if(/^M23/.test(s))return 'Nie udało się nagrać polecenia.';
 if(/^M25/.test(s))return 'Nie słyszę polecenia. Spróbuj jeszcze raz.';
 if(/^M26/.test(s))return 'Nie mam pewności. Powtórz, proszę.';
 if(/^M27/.test(s))return 'Nie znam tej komendy. Powiedz: pomoc.';
 if(/Juz ustawione/.test(s))return 'Tak już jest ustawione.';
 if(/Poza zakresem|Limit glosnosci/.test(s))return 'To ustawienie jest poza zakresem.';
 if(/recznie/.test(s))return 'Ustawienia zmieniono ręcznie.';
 if(/Brak ostatniej/.test(s))return 'Nie mam zmiany do cofnięcia.';
 if(/Najpierw zapamietaj/.test(s))return 'Najpierw powiedz: zapamiętaj temperatury.';
 return 'Brak potwierdzenia. Sprawdź ustawienia na panelu.';
}
module.exports={spoken,failure,degree,pair};
