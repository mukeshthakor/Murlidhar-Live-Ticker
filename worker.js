const API = "https://api.cricheroes.in/api/v1/scorecard/get-mini-scorecard/";
const SCORECARD = "https://api.cricheroes.in/api/v1/scorecard/v2/get-scorecard/";
const COMMENTARY = "https://api.cricheroes.in/api/v1/scorecard/get-commentary/";
const ALLOWED_ORIGINS = ["https://mukeshthakor.github.io","https://traj143thakor-143.github.io"];
const PLANS = {1:500,2:700,3:900,5:1000,7:1200,15:2000,30:3000,180:4000,365:5000};

function cors(request) {
  const origin=request.headers.get("Origin")||"";
  return {"Access-Control-Allow-Origin":ALLOWED_ORIGINS.includes(origin)?origin:"https://mukeshthakor.github.io","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization, Accept, Origin","Access-Control-Max-Age":"86400","Vary":"Origin","Cache-Control":"no-store"};
}
function json(data,status=200,request=null){return new Response(JSON.stringify(data),{status,headers:{...(request?cors(request):{}),"Content-Type":"application/json; charset=utf-8"}})}
async function body(request){try{return await request.json()}catch{return {}}}
function randomToken(length=32){const bytes=crypto.getRandomValues(new Uint8Array(length));return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("")}
async function sha256(value){const bits=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(value)));return [...new Uint8Array(bits)].map(b=>b.toString(16).padStart(2,"0")).join("")}
async function passwordHash(password){return sha256(password)}
async function checkPassword(password,savedHash){return (await passwordHash(password))===savedHash}
function bearer(request){const value=request.headers.get("Authorization")||"";return value.startsWith("Bearer ")?value.slice(7):""}
function futureISO(days){return new Date(Date.now()+Number(days)*86400000).toISOString()}
function nowISO(){return new Date().toISOString()}

async function ensureClientSchema(env){
 const columns=await env.DB.prepare("PRAGMA table_info(clients)").all();
 const names=(columns.results||[]).map(c=>c.name);
 const migrations=[
  ["mode","ALTER TABLE clients ADD COLUMN mode TEXT NOT NULL DEFAULT 'single'"],
  ["tournament_id","ALTER TABLE clients ADD COLUMN tournament_id TEXT NOT NULL DEFAULT ''"],
  ["access_level","ALTER TABLE clients ADD COLUMN access_level TEXT NOT NULL DEFAULT 'full'"],
  ["plan_days","ALTER TABLE clients ADD COLUMN plan_days INTEGER NOT NULL DEFAULT 0"],
  ["plan_amount","ALTER TABLE clients ADD COLUMN plan_amount INTEGER NOT NULL DEFAULT 0"]
 ];
 for(const [name,sql] of migrations)if(!names.includes(name))await env.DB.prepare(sql).run();
  await env.DB.prepare("UPDATE clients SET access_level='locked' WHERE access_level='demo'").run();
}
async function ensureRegistrationTable(env){
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS registration_requests(
  id INTEGER PRIMARY KEY AUTOINCREMENT,client_name TEXT NOT NULL DEFAULT '',
  mobile TEXT NOT NULL DEFAULT '',plan_days INTEGER NOT NULL DEFAULT 1,
  plan_amount INTEGER NOT NULL DEFAULT 500,login_id TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT '',reviewed_at TEXT DEFAULT ''
 )`).run();
 const info=await env.DB.prepare("PRAGMA table_info(registration_requests)").all();
 const names=(info.results||[]).map(c=>c.name);
 const migrations=[
  ["client_name","ALTER TABLE registration_requests ADD COLUMN client_name TEXT NOT NULL DEFAULT ''"],
  ["mobile","ALTER TABLE registration_requests ADD COLUMN mobile TEXT NOT NULL DEFAULT ''"],
  ["plan_days","ALTER TABLE registration_requests ADD COLUMN plan_days INTEGER NOT NULL DEFAULT 1"],
  ["plan_amount","ALTER TABLE registration_requests ADD COLUMN plan_amount INTEGER NOT NULL DEFAULT 500"],
  ["login_id","ALTER TABLE registration_requests ADD COLUMN login_id TEXT NOT NULL DEFAULT ''"],
  ["password_hash","ALTER TABLE registration_requests ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''"],
  ["status","ALTER TABLE registration_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'"],
  ["created_at","ALTER TABLE registration_requests ADD COLUMN created_at TEXT NOT NULL DEFAULT ''"],
  ["reviewed_at","ALTER TABLE registration_requests ADD COLUMN reviewed_at TEXT DEFAULT ''"]
 ];
 for(const [name,sql] of migrations)if(!names.includes(name))await env.DB.prepare(sql).run();
 await env.DB.prepare("UPDATE registration_requests SET login_id=mobile WHERE login_id='' OR login_id IS NULL").run();
 const legacy=await env.DB.prepare("SELECT id FROM registration_requests WHERE password_hash='' OR password_hash IS NULL").all();
 const defaultHash=await passwordHash("123456");
 for(const row of (legacy.results||[]))await env.DB.prepare("UPDATE registration_requests SET password_hash=? WHERE id=?").bind(defaultHash,row.id).run();
}
async function ensureAdminTable(env){await env.DB.prepare(`CREATE TABLE IF NOT EXISTS admin_sessions(id INTEGER PRIMARY KEY AUTOINCREMENT,token_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL)`).run()}
async function ensureClientMatchAccessTable(env){await env.DB.prepare(`CREATE TABLE IF NOT EXISTS client_match_access(id INTEGER PRIMARY KEY AUTOINCREMENT,client_id INTEGER NOT NULL,match_id TEXT NOT NULL,tournament_id TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(client_id,match_id))`).run()}
function listFromTournamentPayload(payload){const options=[payload?.matches?.data,payload?.matches,payload?.data?.matches?.data,payload?.data?.matches,payload?.data];for(const item of options)if(Array.isArray(item))return item;return []}
function normalizeTournamentMatch(m){return {id:String(m?.id??m?.matchId??m?.match_id??m?.matchID??""),team1:String(m?.team1Name??m?.team1_name??m?.team1?.name??m?.team1??""),team2:String(m?.team2Name??m?.team2_name??m?.team2?.name??m?.team2??""),date:String(m?.matchDate??m?.match_date??m?.date??""),time:String(m?.matchTime??m?.match_time??m?.time??""),ground:String(m?.groundName??m?.ground_name??m?.ground??""),matchName:String(m?.matchName??m?.match_name??"")}}
async function fetchTournamentMatches(tournamentId,type,env){const endpoint=`https://api.cricheroes.in/api/v1/match/get-tournament-matches/${encodeURIComponent(tournamentId)}/${type}?page=1`;const response=await upstream(endpoint,env);const raw=await response.text();if(!response.ok)throw new Error(`CricHeroes API error ${response.status}: ${raw.slice(0,180)}`);let payload;try{payload=JSON.parse(raw)}catch{throw new Error("CricHeroes તરફથી માન્ય JSON જવાબ મળ્યો નથી.")};if(payload?.status===false)throw new Error(payload?.message||payload?.error?.message||"CricHeroes APIએ મેચ યાદી આપી નથી.");return listFromTournamentPayload(payload).map(normalizeTournamentMatch).filter(m=>/^\\d+$/.test(m.id))}
async function adminOK(request,env){
 const token=bearer(request);if(!token)return false;await ensureAdminTable(env);
 const row=await env.DB.prepare("SELECT id FROM admin_sessions WHERE token_hash=? AND expires_at>?").bind(await sha256(token),nowISO()).first();return !!row;
}
async function clientBySession(request,env){
 const url=new URL(request.url),token=bearer(request)||String(url.searchParams.get("session")||"");if(!token)return null;
 const client=await env.DB.prepare(`SELECT c.* FROM sessions s JOIN clients c ON c.id=s.client_id WHERE s.token_hash=? AND s.expires_at>? LIMIT 1`).bind(await sha256(token),nowISO()).first();
 if(!client||client.status!=="active"||new Date(client.expires_at).getTime()<=Date.now())return null;return client;
}
async function clientByOldAccess(request,env,access){
 const token=bearer(request);if(!token||!access)return null;
 const client=await env.DB.prepare("SELECT * FROM clients WHERE link_token_hash=?").bind(await sha256(access)).first();
 if(!client||client.status!=="active"||new Date(client.expires_at).getTime()<=Date.now())return null;
 const session=await env.DB.prepare("SELECT id FROM sessions WHERE client_id=? AND token_hash=? AND expires_at>?").bind(client.id,await sha256(token),nowISO()).first();return session?client:null;
}
async function requireAdmin(request,env){if(!(await adminOK(request,env)))return json({error:"Admin login required"},401,request);return null}
async function upstream(url,env){
 if(!env.CRICHEROES_API_KEY||!env.CRICHEROES_UDID)return new Response(JSON.stringify({status:false,error:{message:"Cloudflare Secrets missing: CRICHEROES_API_KEY and CRICHEROES_UDID"}}),{status:500,headers:{"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Cache-Control":"no-store"}});
 const headers={"api-key":env.CRICHEROES_API_KEY,"udid":env.CRICHEROES_UDID,"device-type":"3","User-Agent":"Mozilla/5.0","Referer":"https://webticker.cricheroes.com/","Origin":"https://webticker.cricheroes.com","Accept":"application/json"};
 const response=await fetch(url,{headers}),data=await response.text();return new Response(data,{status:response.status,headers:{"Content-Type":response.headers.get("Content-Type")||"application/json","Cache-Control":"no-store","Access-Control-Allow-Origin":"*"}});
}

export default {
 async fetch(request,env){
  const url=new URL(request.url),path=url.pathname.replace(/\/+$/,"")||"/",method=request.method;
  if(method==="OPTIONS")return new Response(null,{status:204,headers:cors(request)});
  try{
   await ensureClientSchema(env);await ensureRegistrationTable(env);await ensureClientMatchAccessTable(env);

   if(path==="/admin/login"&&method==="POST"){
    const data=await body(request);if(!env.ADMIN_PASSWORD)return json({error:"ADMIN_PASSWORD secret missing"},500,request);
    if(String(data.password||"")!==String(env.ADMIN_PASSWORD))return json({error:"Wrong admin password"},401,request);
    await ensureAdminTable(env);const token=randomToken(),tokenHash=await sha256(token);
    await env.DB.prepare("INSERT INTO admin_sessions(token_hash,expires_at) VALUES(?,?)").bind(tokenHash,futureISO(7)).run();
    return json({success:true,token},200,request);
   }

   // CUSTOMER SELF REGISTRATION: credentials generated once and returned to applicant
   if(path==="/client/register"&&method==="POST"){
    const data=await body(request),clientName=String(data.client_name||"").trim(),mobile=String(data.mobile||"").replace(/\D/g,""),password=String(data.password||""),days=Number(data.plan_days),amount=Number(data.plan_amount);
    if(!clientName||clientName.length>80||!/^\d{10}$/.test(mobile)||password.length<6||password.length>72||!PLANS[days]||PLANS[days]!==amount)return json({error:"નામ, 10 અંકનો મોબાઇલ નંબર, ઓછામાં ઓછા 6 અક્ષરનો Password અને યોગ્ય પ્લાન પસંદ કરો."},400,request);
    const existing=await env.DB.prepare("SELECT id,status FROM registration_requests WHERE mobile=? OR login_id=? ORDER BY id DESC LIMIT 1").bind(mobile,mobile).first();
    if(existing&&existing.status==="pending")return json({error:"આ મોબાઇલ નંબરની અરજી પહેલેથી Pending છે."},409,request);
    const existingClient=await env.DB.prepare("SELECT id FROM clients WHERE login_id=?").bind(mobile).first();
    if(existingClient)return json({error:"આ મોબાઇલ નંબર પહેલેથી એકાઉન્ટ તરીકે વપરાય છે. Adminનો સંપર્ક કરો."},409,request);
    const loginId=mobile,hash=await passwordHash(password);
    try{
     await env.DB.prepare("INSERT INTO registration_requests(client_name,mobile,plan_days,plan_amount,login_id,password_hash,status,created_at,reviewed_at) VALUES(?,?,?,?,?,?,'pending',?,'') ON CONFLICT(login_id) DO UPDATE SET client_name=excluded.client_name,mobile=excluded.mobile,plan_days=excluded.plan_days,plan_amount=excluded.plan_amount,password_hash=excluded.password_hash,status='pending',created_at=excluded.created_at,reviewed_at=''").bind(clientName,mobile,days,amount,loginId,hash,nowISO()).run();
    }catch(e){return json({error:"Registration Database Error: "+String(e.message||e)},500,request)}
    return json({success:true,status:"pending",login_id:loginId},200,request);
   }

   if(path==="/admin/registrations"&&method==="GET"){
    const denied=await requireAdmin(request,env);if(denied)return denied;
    const result=await env.DB.prepare("SELECT id,client_name,mobile,plan_days,plan_amount,status,created_at FROM registration_requests WHERE status='pending' ORDER BY id DESC").all();
    return json({success:true,registrations:result.results||[]},200,request);
   }

   if(path==="/admin/registration/action"&&method==="POST"){
    const denied=await requireAdmin(request,env);if(denied)return denied;
    const data=await body(request),id=Number(data.id),action=String(data.action||"");
    if(!id||!["accept","reject"].includes(action))return json({error:"Invalid registration action"},400,request);
    const req=await env.DB.prepare("SELECT * FROM registration_requests WHERE id=?").bind(id).first();
    if(!req||req.status!=="pending")return json({error:"Registration મળી નથી અથવા પહેલેથી Review થઈ ગઈ છે."},404,request);
    if(action==="reject"){
     await env.DB.prepare("UPDATE registration_requests SET status='rejected',reviewed_at=? WHERE id=?").bind(nowISO(),id).run();
     return json({success:true,status:"rejected"},200,request);
    }
    const loginId=String(req.mobile||req.login_id||"").replace(/\D/g,"");
    const existing=await env.DB.prepare("SELECT id FROM clients WHERE login_id=?").bind(loginId).first();
    if(existing)return json({error:"આ Login ID પહેલેથી વપરાયેલ છે."},409,request);
    const linkHash=await sha256(randomToken(24));
    try{
     await env.DB.prepare(`INSERT INTO clients(client_name,login_id,password_hash,match_id,link_token_hash,status,payment_status,expires_at,mode,tournament_id,access_level,plan_days,plan_amount)
      VALUES(?,?,?,?,?,'active','unpaid',?,'single','', 'locked',?,?)`).bind(req.client_name,loginId,req.password_hash,"0",linkHash,futureISO(3650),req.plan_days,req.plan_amount).run();
     await env.DB.prepare("UPDATE registration_requests SET status='accepted',reviewed_at=? WHERE id=?").bind(nowISO(),id).run();
    }catch(e){return json({error:"Client બનાવવામાં સમસ્યા આવી: "+String(e.message||e)},500,request)}
    return json({success:true,status:"accepted",access_level:"locked",login_id:loginId},200,request);
   }

   if(path==="/admin/clients"&&method==="GET"){
    const denied=await requireAdmin(request,env);if(denied)return denied;
    const result=await env.DB.prepare("SELECT id,client_name,login_id,match_id,mode,tournament_id,status,payment_status,created_at,expires_at,access_level,plan_days,plan_amount FROM clients ORDER BY id DESC").all();
    return json({success:true,clients:result.results||[]},200,request);
   }

   if(path==="/admin/clients"&&method==="POST"){
    const denied=await requireAdmin(request,env);if(denied)return denied;
    const data=await body(request),clientName=String(data.client_name||"").trim(),loginId=String(data.login_id||"").replace(/\D/g,""),password="123456",matchId=String(data.match_id||"0").trim(),mode=data.mode==="tournament"?"tournament":"single",tournamentId=String(data.tournament_id||"").trim(),duration=Number(data.duration_days||1),payment=data.payment_status==="paid"?"paid":"unpaid",accessLevel=payment==="paid"?"full":"locked";
    if(!clientName||!/^\d{10}$/.test(loginId))return json({error:"નામ અને 10 અંકનો મોબાઇલ નંબર જરૂરી છે."},400,request);
    if(mode==="single"&&!/^\d+$/.test(matchId))return json({error:"Match ID numeric હોવો જોઈએ."},400,request);
    if(mode==="tournament"&&!/^\d+$/.test(tournamentId))return json({error:"Tournament ID numeric હોવો જોઈએ."},400,request);
    if(![1,2,7,15,30].includes(duration))return json({error:"Invalid duration"},400,request);
    const accessHash=await sha256(randomToken(24)),passHash=await passwordHash(password);
    try{await env.DB.prepare(`INSERT INTO clients(client_name,login_id,password_hash,match_id,link_token_hash,status,payment_status,expires_at,mode,tournament_id,access_level,plan_days,plan_amount)
     VALUES(?,?,?,?,?,'active',?,?,?,?,?,?,?)`).bind(clientName,loginId,passHash,matchId,accessHash,payment,payment==="paid"?futureISO(duration):futureISO(3650),mode,tournamentId,accessLevel,duration,PLANS[duration]).run()}
    catch(e){return json({error:"આ Login ID પહેલેથી વપરાયેલ છે અથવા Database Error છે."},400,request)}
    return json({success:true,login_link:"https://mukeshthakor.github.io/Murlidhar-Live-Ticker/login.html"},200,request);
   }

   if(path==="/admin/client/action"&&method==="POST"){
    const denied=await requireAdmin(request,env);if(denied)return denied;
    const data=await body(request),id=Number(data.id),action=String(data.action||"");if(!id)return json({error:"Invalid client ID"},400,request);
    const client=await env.DB.prepare("SELECT * FROM clients WHERE id=?").bind(id).first();if(!client)return json({error:"Client not found"},404,request);
    if(action==="disable")await env.DB.prepare("UPDATE clients SET status='disabled' WHERE id=?").bind(id).run();
    else if(action==="reactivate")await env.DB.prepare("UPDATE clients SET status='active' WHERE id=?").bind(id).run();
    else if(action==="payment"){
     const payment=data.payment_status==="paid"?"paid":"unpaid";
     if(payment==="paid"&&Number(client.plan_days||0)>0){
      await env.DB.prepare("UPDATE clients SET payment_status='paid',access_level='full',expires_at=? WHERE id=?").bind(futureISO(client.plan_days),id).run();
     }else if(payment==="unpaid"&&Number(client.plan_days||0)>0){
      await env.DB.prepare("UPDATE clients SET payment_status='unpaid',access_level='locked' WHERE id=?").bind(id).run();
     }else await env.DB.prepare("UPDATE clients SET payment_status=? WHERE id=?").bind(payment,id).run();
    }else if(action==="extend"){
     const days=Number(data.days);if(![1,2,7,15,30,180,365].includes(days))return json({error:"Invalid extension days"},400,request);
     const oldExpiry=new Date(client.expires_at).getTime(),base=Math.max(oldExpiry,Date.now()),newExpiry=new Date(base+days*86400000).toISOString();
     await env.DB.prepare("UPDATE clients SET expires_at=? WHERE id=?").bind(newExpiry,id).run();
    }else if(action==="password"){
     const p="123456";
     await env.DB.prepare("DELETE FROM sessions WHERE client_id=?").bind(id).run();
     await env.DB.prepare("UPDATE clients SET password_hash=? WHERE id=?").bind(await passwordHash(p),id).run();
    }else if(action==="delete"){
     await env.DB.prepare("DELETE FROM sessions WHERE client_id=?").bind(id).run();await env.DB.prepare("DELETE FROM clients WHERE id=?").bind(id).run();
    }else return json({error:"Unknown action"},400,request);
    return json({success:true},200,request);
   }

   if(path==="/client/login"&&method==="POST"){
    const data=await body(request),loginId=String(data.login_id||"").trim(),password=String(data.password||"");
    if(!loginId||!password)return json({error:"Login ID અને Password લખો."},400,request);
    let client=await env.DB.prepare("SELECT * FROM clients WHERE login_id=?").bind(loginId).first();
    if(!client){
     const reg=await env.DB.prepare("SELECT * FROM registration_requests WHERE mobile=? OR login_id=? ORDER BY id DESC LIMIT 1").bind(loginId,loginId).first();
     if(!reg||reg.status==="rejected")return json({error:"Login ID અથવા Password ખોટો છે."},401,request);
     if(!(await checkPassword(password,reg.password_hash)))return json({error:"Login ID અથવા Password ખોટો છે."},401,request);
     const linkHash=await sha256(randomToken(24));
     try{
      await env.DB.prepare(`INSERT INTO clients(client_name,login_id,password_hash,match_id,link_token_hash,status,payment_status,expires_at,mode,tournament_id,access_level,plan_days,plan_amount)
       VALUES(?,?,?,?,?,'active','unpaid',?,'single','', 'locked',?,?)`).bind(reg.client_name,loginId,reg.password_hash,"0",linkHash,futureISO(3650),reg.plan_days,reg.plan_amount).run();
     }catch(e){}
     client=await env.DB.prepare("SELECT * FROM clients WHERE login_id=?").bind(loginId).first();
     if(!client)return json({error:"તમારું Account બનાવી શકાયું નથી. Adminનો સંપર્ક કરો."},500,request);
     await env.DB.prepare("UPDATE registration_requests SET status='accepted',reviewed_at=? WHERE id=?").bind(nowISO(),reg.id).run();
    }
    if(client.status!=="active")return json({error:"તમારો Access બંધ કરવામાં આવ્યો છે."},403,request);
    if(new Date(client.expires_at).getTime()<=Date.now())return json({error:"તમારી Subscription પૂરી થઈ ગઈ છે."},403,request);
    if(!(await checkPassword(password,client.password_hash)))return json({error:"Login ID અથવા Password ખોટો છે."},401,request);
    const token=randomToken(),tokenHash=await sha256(token);
    await env.DB.prepare("INSERT INTO sessions(client_id,token_hash,expires_at) VALUES(?,?,?)").bind(client.id,tokenHash,futureISO(7)).run();
    return json({success:true,token,client_id:client.id,client_name:client.client_name,match_id:client.match_id,mode:client.mode||"single",tournament_id:client.tournament_id||"",access_level:client.access_level||"full"},200,request);
   }

   if(path==="/client/tournament-matches"&&method==="GET"){
    const client=await clientBySession(request,env);if(!client)return json({error:"Login expired. ફરી Login કરો."},401,request);
    if(client.access_level!=="full")return json({error:"Payment સક્રિય થયા પછી Tournament Matches જોઈ શકશો."},403,request);
    const tournamentId=String(url.searchParams.get("tournament_id")||"").trim(),type=String(url.searchParams.get("type")||"f");
    if(!/^\\d+$/.test(tournamentId)||tournamentId==="0")return json({error:"યોગ્ય Numeric Tournament ID લખો."},400,request);
    if(!["l","f","p"].includes(type))return json({error:"Invalid match type"},400,request);
    if(String(client.tournament_id||"")!==tournamentId)return json({error:"પહેલા આ Tournament ID Save કરો."},403,request);
    const matches=await fetchTournamentMatches(tournamentId,type,env);
    return json({success:true,tournament_id:tournamentId,type,matches},200,request);
   }

   if(path==="/client/ticker-link"&&method==="POST"){
    const client=await clientBySession(request,env);if(!client)return json({error:"Login expired. ફરી Login કરો."},401,request);
    if(client.access_level!=="full")return json({error:"Payment સક્રિય થયા પછી Ticker બનાવી શકશો."},403,request);
    const data=await body(request),matchId=String(data.match_id||"").trim(),tournamentId=String(client.tournament_id||"");
    if(client.mode!=="tournament"||!/^\\d+$/.test(tournamentId)||tournamentId==="0")return json({error:"પહેલા Tournament ID Save કરો."},400,request);
    if(!/^\\d+$/.test(matchId)||matchId==="0")return json({error:"યોગ્ય Match ID નથી."},400,request);
    let found=false;
    for(const type of ["f","l","p"]){const matches=await fetchTournamentMatches(tournamentId,type,env);if(matches.some(m=>m.id===matchId)){found=true;break;}}
    if(!found)return json({error:"આ Match ID આપેલા Tournamentમાં મળી નથી. યાદી ફરી લોડ કરો."},404,request);
    await env.DB.prepare("INSERT INTO client_match_access(client_id,match_id,tournament_id,created_at) VALUES(?,?,?,?) ON CONFLICT(client_id,match_id) DO UPDATE SET tournament_id=excluded.tournament_id,created_at=excluded.created_at").bind(client.id,matchId,tournamentId,nowISO()).run();
    await env.DB.prepare("UPDATE clients SET mode='tournament',match_id=? WHERE id=?").bind(matchId,client.id).run();
    return json({success:true,match_id:matchId,tournament_id:tournamentId},200,request);
   }

   if(path==="/client/settings"&&method==="POST"){
    const client=await clientBySession(request,env);if(!client)return json({error:"Login expired. ફરી Login કરો."},401,request);
    if(client.access_level!=="full")return json({error:"તમારું Payment હજી Admin દ્વારા સક્રિય થયું નથી."},403,request);
    const data=await body(request),mode=data.mode==="tournament"?"tournament":"single";
    if(mode==="single"){
     const matchId=String(data.match_id||"").trim();if(!/^\d+$/.test(matchId)||matchId==="0")return json({error:"યોગ્ય Numeric Match ID લખો."},400,request);
     await env.DB.prepare("UPDATE clients SET mode='single',match_id=? WHERE id=?").bind(matchId,client.id).run();
     return json({success:true,mode:"single",match_id:matchId},200,request);
    }
    const tournamentId=String(data.tournament_id||"").trim();if(!/^\d+$/.test(tournamentId)||tournamentId==="0")return json({error:"યોગ્ય Numeric Tournament ID લખો."},400,request);
    const selectedMatchId=String(data.match_id||"").trim();if(selectedMatchId&&(!/^\d+$/.test(selectedMatchId)||selectedMatchId==="0"))return json({error:"યોગ્ય Numeric Match ID લખો."},400,request);
    if(selectedMatchId)await env.DB.prepare("UPDATE clients SET mode='tournament',tournament_id=?,match_id=? WHERE id=?").bind(tournamentId,selectedMatchId,client.id).run();
    else await env.DB.prepare("UPDATE clients SET mode='tournament',tournament_id=? WHERE id=?").bind(tournamentId,client.id).run();
    return json({success:true,mode:"tournament",tournament_id:tournamentId,match_id:selectedMatchId||client.match_id},200,request);
   }

   if(path==="/client/match"&&method==="POST"){
    const client=await clientBySession(request,env);if(!client)return json({error:"Login expired. ફરી Login કરો."},401,request);
    if(client.access_level!=="full")return json({error:"Payment થયા પછી Match ID સેટ કરી શકશો."},403,request);
    const data=await body(request),matchId=String(data.match_id||"").trim();if(!/^\d+$/.test(matchId)||matchId==="0")return json({error:"યોગ્ય Numeric Match ID લખો."},400,request);
    await env.DB.prepare("UPDATE clients SET match_id=?,mode='single' WHERE id=?").bind(matchId,client.id).run();
    return json({success:true,match_id:matchId,mode:"single"},200,request);
   }

   if(path==="/client/me"&&method==="GET"){
    const client=await clientBySession(request,env);if(!client)return json({error:"Login expired. ફરી Login કરો."},401,request);
    return json({success:true,client_id:client.id,client_name:client.client_name,match_id:client.match_id,mode:client.mode||"single",tournament_id:client.tournament_id||"",expires_at:client.expires_at,access_level:client.access_level||"full",payment_status:client.payment_status||"unpaid",plan_days:Number(client.plan_days||0),plan_amount:Number(client.plan_amount||0)},200,request);
   }

   const access=url.searchParams.get("access"),sessionParam=url.searchParams.get("session"),hasBearer=!!bearer(request);let privateClient=null;
   if(access){privateClient=await clientByOldAccess(request,env,access);if(!privateClient)return json({error:"જૂની Client Link અમાન્ય છે અથવા Login ફરી કરવું પડશે."},403,request)}
   else if(sessionParam||hasBearer){privateClient=await clientBySession(request,env);if(!privateClient)return json({error:"Client Session પૂરી થઈ ગઈ છે. ફરી Login કરો."},403,request)}
   if(privateClient){
    if(privateClient.access_level!=="full")return json({error:"CricHeroes Score માટે Admin પાસેથી Payment સક્રિય કરાવો."},403,request);
    const requestedId=path.match(/^\/(\d+)$/)?.[1]||path.match(/^\/sc\/(\d+)$/)?.[1]||path.match(/^\/cm\/(\d+)$/)?.[1]||url.searchParams.get("id");
    if(requestedId&&String(requestedId)!==String(privateClient.match_id)){const linked=privateClient.mode==="tournament"?await env.DB.prepare("SELECT id FROM client_match_access WHERE client_id=? AND match_id=? AND tournament_id=? LIMIT 1").bind(privateClient.id,String(requestedId),String(privateClient.tournament_id||"")).first():null;if(!linked)return json({error:"આ Match ID તમારા Account માટે માન્ય નથી."},403,request);}
   }
   const miniMatch=path.match(/^\/(\d+)$/);if(miniMatch&&method==="GET")return await upstream(API+encodeURIComponent(miniMatch[1]),env);
   const scoreMatch=path.match(/^\/sc\/(\d+)$/);if(scoreMatch&&method==="GET")return await upstream(SCORECARD+encodeURIComponent(scoreMatch[1]),env);
   const commentaryMatch=path.match(/^\/cm\/(\d+)$/);if(commentaryMatch&&method==="GET")return await upstream(COMMENTARY+encodeURIComponent(commentaryMatch[1]),env);
   const queryId=url.searchParams.get("id");if(queryId&&/^\d+$/.test(queryId)&&method==="GET")return await upstream(API+encodeURIComponent(queryId),env);
   return json({error:"Pass a numeric match ID"},400,request);
  }catch(error){return json({error:"Worker Error",detail:String(error.message||error)},500,request)}
 }
};
