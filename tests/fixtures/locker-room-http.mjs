// Fixed loopback addresses. No shared or hosted environment credentials are read.
import assert from "node:assert/strict";
import {createHmac,randomUUID} from "node:crypto";
import {createServer, request as httpRequest} from "node:http";
import {connect} from "node:net";
import {open,readFile} from "node:fs/promises";
import {spawn,spawnSync} from "node:child_process";
import {createServerClient} from "@supabase/ssr";
import postgres from "postgres";
const cfg=Object.fromEntries((await readFile("private-data/lounge/transport-local.env","utf8")).trim().split(/\r?\n/).map(s=>s.split("=")));
const db=postgres({host:"127.0.0.1",port:59362,database:"postgres",username:"postgres",password:cfg.QA_DB_PASSWORD,onnotice:()=>{}});
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const claims=enc({alg:"HS256",typ:"JWT"})+"."+enc({role:"anon",iss:"supabase",exp:Math.floor(Date.now()/1000)+3600});
const anon=claims+"."+createHmac("sha256",cfg.QA_JWT_SECRET).update(claims).digest("base64url");
const origin="http://127.0.0.1:59364",sb="http://127.0.0.1:59365";
const sockets=new Set(),gateway=createServer((req,res)=>{
 if(!req.url.startsWith("/auth/v1/")){res.writeHead(404);res.end();return}
 const r=httpRequest({hostname:"127.0.0.1",port:59363,path:req.url.replace("/auth/v1",""),method:req.method,headers:req.headers},a=>{res.writeHead(a.statusCode,a.headers);a.pipe(res)});
 r.on("error",()=>{res.writeHead(502);res.end()});req.pipe(r)
});
gateway.on("upgrade",(req,down,head)=>{
 if(!req.url.startsWith("/realtime/v1/")){down.destroy();return}
 const up=connect(59361,"127.0.0.1",()=>{
 const h=Object.entries({...req.headers,host:"realtime-dev.localhost"}).map(([k,v])=>k+": "+v).join("\r\n");up.write("GET "+req.url.replace("/realtime/v1","/socket")+" HTTP/1.1\r\n"+h+"\r\n\r\n");if(head.length)up.write(head);down.pipe(up).pipe(down)});
 sockets.add(up);sockets.add(down);up.on("error",()=>down.destroy());down.on("error",()=>up.destroy());down.on("close",()=>up.destroy())
});
await new Promise(r=>gateway.listen(59365,"127.0.0.1",r));
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|pathext|systemroot|comspec|temp|tmp|appdata|localappdata|userprofile|home|windir|programfiles.*|number_of_processors)$/i.test(k)));
const log=await open("private-data/lounge/http-app.log","w");
const child=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--webpack","-H","127.0.0.1","-p","59364"],{env:{...env,DOCKED_RESTRICTED_AUTH_VIEWS:"true",NEXT_TELEMETRY_DISABLED:"1",SITE_URL:origin,DOCKED_LOCKER_ROOM:"true",NEXT_PUBLIC_SUPABASE_URL:sb,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:anon,DATABASE_URL:"postgres://lounge_fixture_runtime:"+cfg.QA_DB_PASSWORD+"@127.0.0.1:59362/postgres"},stdio:["ignore",log.fd,log.fd],windowsHide:true});
async function fixture(admitted) {
 const jar=new Map(),client=createServerClient(sb,anon,{cookies:{getAll:()=>[...jar].map(([name,value])=>({name,value})),setAll:items=>items.forEach(v=>jar.set(v.name,v.value))}});
 const tag=randomUUID().replaceAll("-","").slice(0,14);
 const fixtureMobile="614"+String(parseInt(tag.slice(0,7),16)%100000000).padStart(8,"0");
 const {data,error}=await client.auth.signUp({email:"http-"+tag+"@example.invalid",password:randomUUID()+"a!"});if(error)throw Error("Local Auth failed: "+error.status);
 const u=data.user.id;
 await db`insert into public.profiles(id,country,state,age_attested,accepted_version) values(${u},'AU','NSW',true,'isolated-lounge') on conflict(id) do update set country='AU',state='NSW',age_attested=true,accepted_version='isolated-lounge'`;
 await db`insert into private.social_profiles(user_id,handle,display_name) values(${u},${"qa"+tag},'Synthetic member') returning id`;
 if(admitted)await db`update auth.users set phone=${fixtureMobile},phone_confirmed_at=now() where id=${u}`;
 return [...jar].map(v=>v.join("=")).join("; ");
}
async function req(cookie,action,input,time=60000) {
 return fetch(origin+"/api/locker-room?channel=main",{method:action?"POST":"GET",signal:AbortSignal.timeout(time),headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},body:action?JSON.stringify({action,input}):undefined})
}
try{
 for(let i=0;i<90;i++){if(child.exitCode!==null)throw Error("Local app exited");try{await fetch(origin+"/robots.txt",{signal:AbortSignal.timeout(1500)});break}catch{await new Promise(r=>setTimeout(r,700))}}
 await db`update private.lounge_release set members_enabled=true`;
 const a=await fixture(true),b=await fixture(true),c=await fixture(false);
 const aget=await req(a);assert.equal(aget.status,200,await aget.text());assert.equal((await req(c)).status,403);
 assert.equal((await req(a,"preferences",{guidelines:"locker-room-v1",announcement:"anonymous",replies:false,rarePulls:false,community:false})).status,200);
 const command={requestId:randomUUID(),channel:"main",body:"Local HTTP "+randomUUID()};
 const start=performance.now(),first=await req(a,"send",command);assert.equal(first.status,200);const saved=await first.json();
 const sendMs=Math.round(performance.now()-start);
 const duplicate=await req(a,"send",command);assert.deepEqual(await duplicate.json(),saved);
 const result=await req(b);assert((await result.json()).messages.some(m=>m.id===saved.id));
 const unauth=await req("");assert([401,403].includes(unauth.status));
 const streamController=new AbortController();
 const stream=await fetch(origin+"/api/locker-room/events?channel=main",{headers:{Cookie:b},signal:AbortSignal.any([streamController.signal,AbortSignal.timeout(45000)])});
 assert.equal(stream.status,200);const reader=stream.body.getReader();const decoder=new TextDecoder();let out="";
 while(!out.includes("data: ready")){const {value,done}=await reader.read();if(done)throw Error("Authenticated stream closed before subscription");out+=decoder.decode(value)}
 const other=await req(a,"send",{...command,channel:"afl",requestId:randomUUID(),body:"Other channel "+randomUUID()});assert.equal(other.status,200);
 while(!out.includes("data: unread")){const {value,done}=await reader.read();if(done)throw Error("Closed before cross-channel unread update");out+=decoder.decode(value)}
 const next=await req(a,"send",{...command,requestId:randomUUID(),body:"Second HTTP "+randomUUID()});assert.equal(next.status,200);
 while(!out.includes("data: changed")){const {value,done}=await reader.read();if(done)throw Error("Closed before cross-session update");out+=decoder.decode(value)}
 streamController.abort();
 console.log("PASS: two authenticated Next.js HTTP sessions, third denied, agreement saved, one message on retry, cross-session history and private SSE delivery. One local send took "+sendMs+" ms.");
}finally{
 if(process.platform==="win32"&&child.pid)spawnSync("taskkill",["/pid",String(child.pid),"/t","/f"],{stdio:"ignore",windowsHide:true});else child.kill();
 for(const s of sockets)s.destroy();gateway.closeAllConnections();gateway.close();await db.end({timeout:2});await log.close();
}
