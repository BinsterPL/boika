'use strict';
// Each process serves one MIC press. No recording or WAV access before go.
const cp=require('child_process');
function stage(python,args,reason){
 const p=cp.spawn(python,args,{stdio:['pipe','pipe','ignore'],
  env:Object.assign({},process.env,{PYTHONUTF8:'1',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1'})});
 let output='',signal,done,closed=false;
 const ready=new Promise(r=>signal=r),exit=new Promise(r=>done=r);
 function close(code){closed=true;signal(false);done(code===0);}
 p.once('error',()=>close(-1));
 p.once('close',close);
 p.stdin.on('error',()=>close(-1));
 p.stdout.on('data',data=>{
  output+=data.toString('utf8');
  if(output.startsWith('ready\n'))signal(true);
  if(output.length>8192)p.kill('SIGKILL');
 });
 async function wait(task,ms,error){
  let timer;
  try{
   const timeout=new Promise(r=>{timer=setTimeout(()=>r(null),ms);});
   const ok=await Promise.race([task,timeout]);
   if(!ok)throw Error(ok===null&&error?error:reason);
  }finally{clearTimeout(timer);}
 }
 return {
  ready:()=>wait(ready,3000),
  async go(ms,timeout){
   if(closed)throw Error(reason);
   p.stdin.end('go\n');
   await wait(exit,ms,timeout);
   return output.replace(/^ready\n/,'').trim();
  },
  kill(){if(p.exitCode===null&&!p.killed)p.kill('SIGKILL');}
 };
}
module.exports=stage;
