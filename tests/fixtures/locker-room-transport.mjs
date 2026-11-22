// Run only against the isolated Docked Auth + Postgres + Realtime fixture.
import assert from "node:assert/strict";
import { randomUUID,createHmac } from "node:crypto";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {connect} from "node:net";
import postgres from "postgres";
import {RealtimeClient} from "@supabase/realtime-js";
const config=Object.fromEntries((await readFile("private-data/lounge/transport-local.env","utf8")).trim().split(/\r?\n/).map(s=>s.split("=")));
const db=postgres({host:"127.0.0.1",port:59362,database:"postgres",username:"postgres",password:config.QA_DB_PASSWORD,max:1,onnotice:()=>{}});
const runtime=postgres({host:"127.0.0.1",port:59362,database:"postgres",username:"lounge_fixture_runtime",password:config.QA_DB_PASSWORD,max:1,onnotice:()=>{}});
const anonSign=(role)=>{
 const enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
 const part=enc({alg:"HS256",typ:"JWT"})+"."+enc({role,iss:"supabase",exp:Math.floor(Date.now()/1000)+3600});
 return part+"."+createHmac("sha256",config.QA_JWT_SECRET).update(part).digest("base64url")
};
const anon=anonSign("anon");
const gateway=createServer(),clients=[],sockets=new Set();
gateway.on("upgrade",(request,down,head)=>{
 const up=connect(59361,"127.0.0.1",()=>{
  const headers=Object.entries({...request.headers,host:"realtime-dev.localhost"}).map(([k,v])=>k+": "+v).join("\r\n");
  up.write("GET "+request.url+" HTTP/1.1\r\n"+headers+"\r\n\r\n");if(head.length)up.write(head);down.pipe(up).pipe(down);
 });sockets.add(up);sockets.add(down);up.on("error",()=>down.destroy());down.on("error",()=>up.destroy());down.on("close",()=>up.destroy());
});
await new Promise(resolve=>gateway.listen(0,"127.0.0.1",resolve));
const root="ws://127.0.0.1:"+gateway.address().port+"/socket";
async function fixture(admitted){
 const tag=randomUUID().replaceAll("-","").slice(0,14);
 const fixtureMobile="614"+String(parseInt(tag.slice(0,7),16)%100000000).padStart(8,"0");
 const res=await fetch("http://127.0.0.1:59363/signup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"lounge-"+tag+"@example.invalid",password:randomUUID()+"Qa!"})});
 if(!res.ok)throw Error("Isolated Auth signup status "+res.status);
 const a=await res.json();assert.ok(a.access_token);const uid=a.user.id;
 await db`insert into public.profiles(id,country,state,age_attested,accepted_version) values(${uid},'AU','NSW',true,'isolated-lounge') on conflict(id) do update set country='AU',state='NSW',age_attested=true,accepted_version='isolated-lounge'`;
 const [p]=await db`insert into private.social_profiles(user_id,handle,display_name) values(${uid},${"qa"+tag},'Fictional member') returning id`;
 if(admitted){
 await db`update auth.users set phone=${fixtureMobile},phone_confirmed_at=now() where id=${uid}`;
 await member({jwt:a.access_token,uid},async tx=>assert.equal((await tx`select private.enter_member_lounge(false) id`)[0].id,p.id));
 await db`insert into private.lounge_preferences(profile_id,guidelines) values(${p.id},'locker-room-v1')`;
 }
 return {jwt:a.access_token,uid,pid:p.id};
}
async function subscribe(user){
 const client=new RealtimeClient(root,{params:{apikey:anon},timeout:8000,heartbeatIntervalMs:10000});
 clients.push(client); await client.setAuth(user.jwt);
 const channel=client.channel("lounge:main",{config:{private:true}});const hints=[];
 channel.on("broadcast",{event:"changed"},p=>hints.push(p.payload));
 const state=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Realtime join timeout")),18000);channel.subscribe((s,e)=>{if(["SUBSCRIBED","CHANNEL_ERROR","TIMED_OUT"].includes(s)){clearTimeout(timer);resolve({status:s,reason:e?.message?.slice(0,180)})}})});
 return {...state,hints};
}
async function member(user,cb){
 const claims=JSON.parse(Buffer.from(user.jwt.split(".")[1],"base64url").toString());
 return runtime.begin(async tx=>{
  await tx`set local role docked_app`;await tx`select set_config('request.jwt.claim.sub',${user.uid},true),set_config('request.jwt.claims',${JSON.stringify(claims)},true)`;return cb(tx)
 });
}
try{
 await db`insert into private.region_policies(country,state,version,effective_from,effective_to,review_at,approved,minimum_age,evidence,features) values('AU','NSW',${"lounge-"+randomUUID()},now()-interval '1 minute',now()+interval '1 day',now()+interval '1 day',true,18,'Isolated Auth and Realtime verification',array['public_profiles','community_social'])`;
 await db`update private.lounge_release set members_enabled=true`;
 const a=await fixture(true),b=await fixture(true),c=await fixture(false);
 assert.equal((await member(a,async tx=>(await tx`select private.lounge_actor(false) id`)[0])).id,a.pid);
 const first=await subscribe(a),second=await subscribe(b),excluded=await subscribe(c);
 assert.equal(first.status,"SUBSCRIBED",JSON.stringify(first));assert.equal(second.status,"SUBSCRIBED",JSON.stringify(second));
 assert.equal(excluded.status,"CHANNEL_ERROR",JSON.stringify(excluded));
 const [m]=await member(a,tx=>tx`insert into private.lounge_messages(channel,author_id,request_id,body) values('main',${a.pid},${randomUUID()},'Isolated transport test') returning id`);
 for(let i=0;i<80 && (!first.hints.length || !second.hints.length);i++)await new Promise(r=>setTimeout(r,100));
 for(const receiver of [first,second]){
  assert.equal(receiver.hints.length,1);
  const payload=receiver.hints[0];
  assert.deepEqual(Object.keys(payload).filter(k=>k!=="id"),[]);
  if(payload.id){assert.match(payload.id,/^[0-9a-f-]{36}$/i);assert(![a.uid,b.uid,a.pid,b.pid,m.id].includes(payload.id))}
 }
 assert.equal(excluded.hints.length,0);
 assert.equal((await member(b,tx=>tx`select body from private.lounge_messages where id=${m.id}`))[0].body,"Isolated transport test");
 assert.equal((await member(c,tx=>tx`select body from private.lounge_messages where id=${m.id}`)).length,0);
 console.log("PASS: two independent GoTrue sessions joined a private Supabase Realtime channel, a third was denied, both received one content-free signal, authorised history read passed.");
}finally{
 for(const c of clients){await c.removeAllChannels();c.disconnect()}
 for(const s of sockets)s.destroy();gateway.close();await runtime.end({timeout:2});await db.end({timeout:2});
}
