'use strict';
// Node 20+, loopback only. No account data or API secrets in browser code.
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
function server(apiKey,request=fetch){
 let active=false;
 return http.createServer(async(req,res)=>{
  function send(status,text,mime='text/plain'){
   res.writeHead(status,{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src blob:; connect-src 'self'; frame-ancestors 'none'"});res.end(text);
  }
  const host='127.0.0.1:'+req.socket.localPort;
  if(req.headers.host!==host)return send(403,'Otwórz adres podany w terminalu.');
  if(req.url==='/'&&req.method==='GET')return send(200,fs.readFileSync(path.join(__dirname,'AudioLab.html')),'text/html');
  if(req.url!=='/ask'||req.method!=='POST')return send(404,'Brak strony.');
  if(req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return send(403,'Zablokowano żądanie.');
  if(!apiKey)return send(503,'Brak OPENAI_API_KEY na komputerze. Możesz skopiować raport do ChatGPT.');
  if(active)return send(429,'Poczekaj na poprzednią odpowiedź.');
  active=true;
  try{
   let raw='';req.setEncoding('utf8');
   for await(const part of req){raw+=part;if(raw.length>16000)return send(413,'Skróć tekst.');}
   let input;try{input=JSON.parse(raw).input;}catch(e){}
   if(typeof input!=='string'||input.length>12000||!input.trim())return send(400,'Sprawdź długość pytania.');
   const r=await request('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
    body:JSON.stringify({model:'gpt-4.1-mini',store:false,max_output_tokens:500,
     instructions:'Odpowiadaj krótko po polsku jako pomocnik diagnostyki audio BMW F44. Masz tylko tekst od użytkownika. Nie sterujesz pojazdem. Oddziel obserwacje od przypuszczeń. Zaproponuj pojedynczy test na postoju przy małej głośności. Nie traktuj parametrów audio jako kodów błędów.',input}),signal:AbortSignal.timeout(35000)});
   if(!r.ok)return send(502,'OpenAI API, kod '+r.status+'. Sprawdź dostęp i limit konta.');
   const out=await r.json();
   const answer=(out.output||[]).flatMap(o=>o.content||[]).filter(o=>o.type==='output_text').map(o=>o.text).join('\n');
   return answer?send(200,answer):send(502,'Brak odpowiedzi tekstowej.');
  }catch(e){if(!res.headersSent)send(502,'Połączenie z API nie powiodło się.');}
  finally{active=false;}
 });
}
if(require.main===module)server(process.env.OPENAI_API_KEY).listen(8787,'127.0.0.1',()=>console.log('Audio Lab • http://127.0.0.1:8787'));
module.exports=server;
