'use strict';
// Only accept a single, reversible one-step change on the expected bass control.
const key='1/2', audio='org.genivi.am.commandinterface.CommandControl';
function clean(s){
 const v=s && s.values && s.values[key];
 return !!s && s.failed===0 && s.skipped===0 && Number.isInteger(v) && Math.abs(v)<=12;
}
function same(a,b){
 return clean(a)&&clean(b)&&Object.keys(a.values).length===Object.keys(b.values).length&&
  Object.keys(a.values).every(k=>a.values[k]===b.values[k]);
}
function down(a,b){
 return clean(a)&&same({values:Object.assign({},a.values,{[key]:a.values[key]-1}),failed:0,skipped:0},b);
}
function calibrate(a,b,c){
 return down(a,b)&&same(a,c)?{high:a,low:b}:null;
}
async function apply(bus,read,cal,restore){
 if(!cal||!down(cal.high,cal.low))throw Error('Brak kalibracji');
 const before=restore?cal.low:cal.high, after=restore?cal.high:cal.low;
 const p=await bus.proxy(audio,'1');
 const car=await bus.proxy('de.bmw.infotainment.vehicle.Vehicle2','1');
 if(!same(before,await read()))throw Error('Ustawienia zmienione. Powtorz kalibracje.');
 const v=await car.getValue('statusCarSpeed2',1500);
 if(!v||v.speedVehicleCentreOfGravity!==0)throw Error('Brak potwierdzenia postoju');
 const r=await bus.call(p,'setMainSinkSoundProperty',{sinkID:1,soundProperty:{type:2,value:after.values[key]}},2000);
 if(!r||[0,6,'E_OK'].indexOf(r.amError)<0)throw Error('Zapis niepotwierdzony');
 await new Promise(resolve=>setTimeout(resolve,300));
 if(!same(after,await read()))throw Error('Zweryfikuj ustawienie w BMW');
 return after;
}
module.exports={down,clean,same,calibrate,apply};
