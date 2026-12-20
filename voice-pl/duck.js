'use strict';
// Temporary attenuation belongs to one short MIC session only.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function playing(value){
 const raw=value&&typeof value==='object'?value.state:value;
 return typeof raw==='string'&&/^(?:(?:PLAYER|PLAYBACK|PLAY_STATE|PLAYERSTATE|PLAYBACKSTATE|MEDIA|STATE|PS)_)*(PLAY|PLAYING)$/.test(raw.toUpperCase());
}
class Music {
 constructor(bus){this.bus=bus;this.session=null;}
 safe(){return !this.bus.state.callActive&&!this.bus.state.reverse;}
 async live(source){
  if(!this.safe()||this.bus.activeMusic()!==source)return false;
  const p=this.bus.proxies[source];
  if(!p||!await this.bus.isProxyAvailable(source))return false;
  const state=await this.bus.nativeTick(()=>p.getValue('playerState',450));
  return playing(state)&&this.safe()&&this.bus.activeMusic()===source;
 }
 async level(){
  const m=await this.bus.getLiveMainSinkInfo(650);
  return m&&m.muted===false&&m.knownMute===true&&Number.isInteger(m.volume)&&m.volume>=0&&m.volume<=100?m.volume:null;
 }
 async set(s,volume,check){
  const guard=()=>{
   if(!this.safe()||this.bus.activeMusic()!==s.source||this.bus.musicEpoch!==s.epoch)throw Error('Zmiana zrodla');
   if(check)check();
  };
  guard();
  return this.bus.callMethodIfAvailable('audioCmd','setVolume',{sinkID:1,volume},750,guard);
 }
 async begin(check){
  try{
   if(this.session||!this.safe())return;
   const source=this.bus.activeMusic(),epoch=this.bus.musicEpoch;
   if(!source||!await this.live(source))return;
   const base=await this.level();
   if(base===null||base<=10||base>60)return;
   const s={source,epoch,base,quiet:Math.max(6,Math.round(base*0.32)),pending:null};
   check();
   this.session=s;
   await this.set(s,s.quiet,check);
   // A timed-out write may still have reached the amplifier.
   for(const ms of [70,150,240]){
    await sleep(ms);
    const n=await this.level();
    if(n===s.quiet){s.confirmed=true;return;}
    if(n!==base&&n!==null)break;
   }
  }catch(e){ /* Missing optional media state must not disable voice. */ }
 }
 async original(info){
  const s=this.session;
  if(!s)return info;
  if(!s.confirmed||!info||info.muted||!info.knownMute||info.volume!==s.quiet||
     this.bus.musicEpoch!==s.epoch||!await this.live(s.source))throw Error('Glosnosc zmieniona recznie');
  return Object.assign({},info,{volume:s.base});
 }
 async finish(cancelled){
  const s=this.session;
  this.session=null;
  if(!s)return true;
  try{
   if(this.bus.musicEpoch!==s.epoch||!await this.live(s.source))return false;
   const now=await this.level();
   if(now!==s.quiet)return !s.confirmed&&now===s.base;
   const target=s.confirmed&&s.pending!==null&&!cancelled()?s.pending:s.base;
   if(target!==now){
    await this.set(s,target,()=>{if(target!==s.base&&cancelled())throw Error('Anulowano');});
    for(const ms of [100,220,350]){
     await sleep(ms);
     const n=await this.level();
     if(n===target)return true;
     if(n!==null&&n!==now)return false;
    }
    return false;
   }
   return true;
  }catch(e){return false;}
 }
}
module.exports={Music,playing};
