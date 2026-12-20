'use strict';
// Only used by the unprivileged MGU Uplink worker. No redirects, no payload from the vehicle.
const dns=require('dns'),https=require('https');
const servers=require('./network').dnsServers();
const resolver=new dns.Resolver();
if(servers.length)resolver.setServers(servers);
const urls={
 tts:'https://files.pythonhosted.org/packages/de/1e/25ec5ab07528c0fbb215a61800a38eca05c8a99445515a02d7fa5debcb32/espeakng_loader-0.2.4-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl',
 lib:'https://files.pythonhosted.org/packages/fc/ca/83398cfcd557360a3d7b2d732aee1c5f6999f68618d1645f38d53e14c9ff/vosk-0.3.45-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.whl',
 pl:'https://alphacephei.com/vosk/models/vosk-model-small-pl-0.22.zip'
};
const url=urls[process.argv[2]];
if(!url||!process.getuid())process.exit(2);
const u=require('url').parse(url);
function lookup(host,opts,done){
 resolver.resolve4(host,(err,ips)=>{
  if(err||!ips.length)return dns.lookup(host,opts,done);
  if(opts.all)return done(null,ips.map(address=>({address,family:4})));
  done(null,ips[0],4);
 });
}
const req=https.get({hostname:u.hostname,path:u.path,lookup,rejectUnauthorized:true},res=>{
 if(res.statusCode!==200)process.exit(3);
 res.on('error',()=>process.exit(4));res.pipe(process.stdout);
});
req.setTimeout(30000,()=>req.abort());req.on('error',()=>process.exit(5));
