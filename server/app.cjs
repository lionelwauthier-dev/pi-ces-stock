'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {StockError,empty,apply}=require('./domain.cjs');
const {makeBackupStore,migrateFresh}=require('./backups.cjs');
const Makers=require('./web/manufacturers.js');
const SESSION=8*3600*1000,BODY_MAX=24*1024*1024;
const hash=t=>crypto.createHash('sha256').update(t).digest('hex');
function openDb(file){
 if(file!==':memory:')fs.mkdirSync(path.dirname(path.resolve(file)),{recursive:true,mode:0o700});
 const db=new DatabaseSync(file);
 db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS stock(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, login TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','collaborator')), salt TEXT NOT NULL, password TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1); CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL, actor_id TEXT NOT NULL, at TEXT NOT NULL, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS login_limits(key TEXT PRIMARY KEY, since INTEGER NOT NULL, attempts INTEGER NOT NULL);");
 db.prepare('INSERT OR IGNORE INTO stock VALUES(1,0,?)').run(JSON.stringify(empty()));
 if(file!==':memory:'&&process.platform!=='win32')fs.chmodSync(file,0o600);return db;
}
function atomic(db,fn){db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out}catch(e){try{db.exec('ROLLBACK')}catch{}throw e}}
function snapshot(db){const r=db.prepare('SELECT revision,payload FROM stock WHERE id=1').get();return {revision:r.revision,state:JSON.parse(r.payload)}}
function publicStock(data,actor){
 const {manufacturers,...state}=data.state;
 if(actor.role==='admin')return {...data,state};
 const hide=p=>({...p,purchase:null});
 const result=data.result&&typeof data.result==='object'&&Object.hasOwn(data.result,'purchase')?hide(data.result):data.result;
 return {...data,state:{...state,parts:state.parts.map(hide)},...(Object.hasOwn(data,'result')?{result}:{})};
}
function change(db,revision,cmd,actor){
 if(!Number.isSafeInteger(revision)||revision<0)throw new StockError('Version du stock requise.',400);
 return atomic(db,()=>{
  const current=snapshot(db);if(revision!==current.revision)throw new StockError('Stock actualisé par un autre utilisateur. Rechargez avant de réessayer.',409);
  const out=apply(current.state,cmd,actor,{id:()=>crypto.randomUUID(),now:()=>new Date()}),rev=revision+1;
  db.prepare('UPDATE stock SET revision=?,payload=? WHERE id=1').run(rev,JSON.stringify(out.state));
  db.prepare('INSERT INTO audit(revision,actor_id,at,payload) VALUES(?,?,?,?)').run(rev,actor.id,out.audit.at,JSON.stringify(out.audit));return {revision:rev,result:out.result,state:out.state};
 });
}
const passwordHash=(p,s)=>crypto.scryptSync(p,s,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex');
const publicUser=u=>({id:u.id,login:u.login,name:u.name,role:u.role});
function createUser(db,{login,name,role,password}){
 if(typeof login!=='string'||!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login)||typeof name!=='string'||!name.trim()||name.trim().length>100||!['admin','collaborator'].includes(role))throw new StockError('Identifiant, nom ou rôle invalide.',400);
 if(typeof password!=='string'||password.length<12||password.length>256)throw new StockError('Mot de passe : 12 à 256 caractères.',400);
 if(db.prepare('SELECT id FROM users WHERE login=?').get(login))throw new StockError('Cet identifiant existe déjà.',409);
 const salt=crypto.randomBytes(24).toString('hex'),id=crypto.randomUUID();
 db.prepare('INSERT INTO users(id,login,name,role,salt,password) VALUES(?,?,?,?,?,?)').run(id,login,name.trim(),role,salt,passwordHash(password,salt));
 return {id,login,name:name.trim(),role};
}
function listUsers(db){
 return db.prepare('SELECT id,login,name,role,active FROM users ORDER BY name COLLATE NOCASE,login').all().map(u=>({...publicUser(u),active:u.active===1}));
}
function auditAccount(db,actor,type,details){
 const at=new Date().toISOString();
 db.prepare('INSERT INTO audit(revision,actor_id,at,payload) VALUES(?,?,?,?)').run(snapshot(db).revision,actor.id,at,JSON.stringify({type,actorId:actor.id,actorName:actor.name,at,...details}));
}
function adminAccount(db,actor,cmd){
 if(actor.role!=='admin')throw new StockError('Réservé à un administrateur.',403);
 return atomic(db,()=>{
  if(cmd.type==='create'){
   const user=createUser(db,{login:typeof cmd.login==='string'?cmd.login.trim().toLowerCase():cmd.login,name:cmd.name,role:cmd.role,password:cmd.password});
   auditAccount(db,actor,'user-create',{userId:user.id,login:user.login,role:user.role});return {user:{...user,active:true}};
  }
  if(cmd.type!=='update')throw new StockError('Opération inconnue.',400);
  const old=db.prepare('SELECT id,login,name,role,active FROM users WHERE id=?').get(typeof cmd.id==='string'?cmd.id:'');
  if(!old)throw new StockError('Utilisateur introuvable.',404);
  if(old.id===actor.id)throw new StockError('Modifiez votre mot de passe dans votre espace personnel. Votre compte administrateur ne peut pas être modifié ici.',403);
  if(typeof cmd.name!=='string'||!cmd.name.trim()||cmd.name.trim().length>100||!['admin','collaborator'].includes(cmd.role)||typeof cmd.active!=='boolean')throw new StockError('Nom, rôle ou statut invalide.',400);
  if(old.role==='admin'&&old.active===1&&(!cmd.active||cmd.role!=='admin')&&db.prepare("SELECT count(*) AS n FROM users WHERE role='admin' AND active=1").get().n<=1)throw new StockError('Conservez au moins un administrateur actif.',409);
  const reset=cmd.password!==undefined&&cmd.password!=='';
  if(reset&&(typeof cmd.password!=='string'||cmd.password.length<12||cmd.password.length>256))throw new StockError('Mot de passe : 12 à 256 caractères.',400);
  db.prepare('UPDATE users SET name=?,role=?,active=? WHERE id=?').run(cmd.name.trim(),cmd.role,cmd.active?1:0,old.id);
  if(reset){const salt=crypto.randomBytes(24).toString('hex');db.prepare('UPDATE users SET salt=?,password=? WHERE id=?').run(salt,passwordHash(cmd.password,salt),old.id)}
  if(reset||old.role!==cmd.role||old.active!==Number(cmd.active)||old.name!==cmd.name.trim())db.prepare('DELETE FROM sessions WHERE user_id=?').run(old.id);
  auditAccount(db,actor,'user-update',{userId:old.id,login:old.login,role:cmd.role,active:cmd.active,passwordReset:reset});
  return {user:{id:old.id,login:old.login,name:cmd.name.trim(),role:cmd.role,active:cmd.active}};
 });
}
function changeOwnPassword(db,actor,cmd){
 if(typeof cmd.current!=='string'||cmd.current.length>256||typeof cmd.password!=='string'||cmd.password.length<12||cmd.password.length>256)throw new StockError('Mot de passe : 12 à 256 caractères.',400);
 return atomic(db,()=>{
  if(!authenticate(db,actor.login,cmd.current))throw new StockError('Mot de passe actuel incorrect.',400);
  if(cmd.password===cmd.current)throw new StockError('Choisissez un nouveau mot de passe.',400);
  const salt=crypto.randomBytes(24).toString('hex');db.prepare('UPDATE users SET salt=?,password=? WHERE id=?').run(salt,passwordHash(cmd.password,salt),actor.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(actor.id);auditAccount(db,actor,'user-password',{userId:actor.id});return {ok:true};
 });
}
function authenticate(db,login,password){
 if(typeof login!=='string'||login.length>64||typeof password!=='string'||password.length>256)return null;
 const u=db.prepare('SELECT * FROM users WHERE login=? AND active=1').get(login.toLowerCase());
 const actual=passwordHash(password,u?.salt??'000000000000000000000000000000000000000000000000');
 if(!u||!crypto.timingSafeEqual(Buffer.from(actual,'hex'),Buffer.from(u.password,'hex')))return null;return publicUser(u);
}
function newSession(db,user){const token=crypto.randomBytes(32).toString('base64url');db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token),user.id,Date.now()+SESSION);return token}
function token(req){return /(?:^|;\s*)pieces_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie??'')?.[1]??''}
function sessionUser(db,req){const t=token(req);if(!t)return null;const u=db.prepare('SELECT u.id,u.login,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>? AND u.active=1').get(hash(t),Date.now());return u?publicUser(u):null}
function logout(db,req){const t=token(req);if(t)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(t))}
function limitLogin(db,key,max=12){
 const t=Date.now();db.prepare('DELETE FROM login_limits WHERE since<?').run(t-15*60*1000);
 const r=db.prepare('SELECT attempts FROM login_limits WHERE key=?').get(key);if(r&&r.attempts>=max)throw new StockError('Trop de tentatives. Réessayez ultérieurement.',429);
 db.prepare('INSERT INTO login_limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1').run(key,t);
}
function readJson(req,maxBytes=BODY_MAX){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''))return Promise.reject(new StockError('JSON requis.',415));
 return new Promise((resolve,reject)=>{let size=0,chunks=[],failed=false;req.on('data',c=>{if(failed)return;size+=c.length;if(size>maxBytes){failed=true;chunks=[];reject(new StockError('Requête trop volumineuse.',413));return}chunks.push(c)});req.on('end',()=>{if(failed)return;try{const o=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!o||typeof o!=='object'||Array.isArray(o))throw Error();resolve(o)}catch{reject(new StockError('JSON invalide.',400))}});req.on('error',reject);req.on('aborted',()=>reject(new StockError('Requête interrompue.',400)))})
}
function makeServer(db,{origin,allowHttpLocal=false,backupStore=null}){
 const url=new URL(origin);if(url.origin!==origin)throw Error('PIECES_ORIGIN doit être une origine sans chemin.');
 const secure=url.protocol==='https:';
 if(!secure&&!(allowHttpLocal&&url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw Error('HTTPS requis sauf test local explicite.');
 const cookie=(t,s)=>'pieces_session='+t+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+s+(secure?'; Secure':'');
 function send(res,status,value,extra={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",...extra});res.end(JSON.stringify(value))}
 const server=http.createServer(async(req,res)=>{
  try{
   const route=(req.url??'').split('?')[0],method=req.method;
   if(!['GET','POST'].includes(method))throw new StockError('Méthode interdite.',405);
   if((method==='POST'||req.headers.origin)&&req.headers.origin!==origin)throw new StockError('Origine non autorisée.',403);
   if(method==='GET'&&['/','/index.html','/logo-pieces-stock.svg','/apple-touch-icon.png','/app.js','/orders.js','/manufacturers.js','/vendor/qrcode.js','/vendor/html5-qrcode.min.js','/vendor/jsQR.js','/vendor/xlsx.full.min.js','/vendor/notices.txt'].includes(route)){
    const files={'/':'web/index.html','/index.html':'web/index.html','/logo-pieces-stock.svg':'../logo-pieces-stock.svg','/apple-touch-icon.png':'../apple-touch-icon.png','/app.js':'web/app.js','/orders.js':'web/orders.js','/manufacturers.js':'web/manufacturers.js','/vendor/qrcode.js':'vendor/qrcode.js','/vendor/html5-qrcode.min.js':'vendor/html5-qrcode.min.js','/vendor/jsQR.js':'vendor/jsQR.js','/vendor/xlsx.full.min.js':'vendor/xlsx.full.min.js','/vendor/notices.txt':'vendor/notices.txt'};
    const type=route.endsWith('.svg')?'image/svg+xml':route.endsWith('.png')?'image/png':route.endsWith('.js')?'application/javascript; charset=utf-8':route.endsWith('.txt')?'text/plain; charset=utf-8':'text/html; charset=utf-8';
    const file=fs.readFileSync(path.join(__dirname,files[route]));
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(self), microphone=(), geolocation=()','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
    return res.end(file);
   }
   if(route==='/api/health'&&method==='GET')return send(res,200,{status:'ok'});
   if(route==='/api/login'&&method==='POST'){
    const b=await readJson(req,8192);const login=typeof b.login==='string'&&b.login.length<=64?b.login.trim().toLowerCase():'';
    // The HTTPS proxy can present one common address for all devices. Do not trust spoofable forwarded IP headers.
    limitLogin(db,'login-global',60);
    const valid=/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login),key='login-account:'+hash(login);
    if(valid)limitLogin(db,key,6);
    const user=authenticate(db,valid?login:'',b.password);if(!user)throw new StockError('Identifiant ou mot de passe incorrect.',401);
    db.prepare('DELETE FROM login_limits WHERE key=?').run(key);logout(db,req);
    const t=newSession(db,user);return send(res,200,{user},{'Set-Cookie':cookie(t,SESSION/1000)});
   }
   const actor=sessionUser(db,req);if(!actor)throw new StockError('Connexion requise.',401);
   if(route==='/api/logout'&&method==='POST'){logout(db,req);return send(res,200,{ok:true},{'Set-Cookie':cookie('',0)})}
   if(route==='/api/me'&&method==='GET')return send(res,200,{user:actor});
   if(route==='/api/stock'&&method==='GET')return send(res,200,publicStock(snapshot(db),actor));
   if(route==='/api/manufacturers'&&method==='GET'){
    const query=new URL(req.url,origin).searchParams;
    try{return send(res,200,Makers.search(snapshot(db).state.manufacturers??[],query.get('q')??'',query.get('exact')==='1'))}catch(e){throw new StockError(e.message)}
   }
   if(route==='/api/commands'&&method==='POST'){
    const b=await readJson(req),u=sessionUser(db,req);if(!u)throw new StockError('Session expirée.',401);
    return send(res,200,publicStock(change(db,b.expectedRevision,b.command,u),u));
   }
   if(route==='/api/users'&&method==='GET'){
    if(actor.role!=='admin')throw new StockError('Réservé à un administrateur.',403);
    return send(res,200,{users:listUsers(db)});
   }
   if(route==='/api/users'&&method==='POST'){
    if(actor.role!=='admin')throw new StockError('Réservé à un administrateur.',403);
    const b=await readJson(req),u=sessionUser(db,req);if(!u)throw new StockError('Session expirée.',401);
    return send(res,200,adminAccount(db,u,b));
   }
   if(route==='/api/password'&&method==='POST'){
    const b=await readJson(req),u=sessionUser(db,req);if(!u)throw new StockError('Session expirée.',401);
    limitLogin(db,'password:'+u.id);
    return send(res,200,changeOwnPassword(db,u,b),{'Set-Cookie':cookie('',0)});
   }
   if(['/api/backups','/api/backups/file','/api/backups/restore'].includes(route)){
    if(actor.role!=='admin')throw new StockError('Réservé à un administrateur.',403);
    if(!backupStore)throw new StockError('Sauvegardes serveur indisponibles.',503);
    if(route==='/api/backups'&&method==='GET')return send(res,200,backupStore.status());
    if(route==='/api/backups'&&method==='POST'){
     await readJson(req);const u=sessionUser(db,req);if(!u)throw new StockError('Session expirée.',401);
     if(u.role!=='admin')throw new StockError('Réservé à un administrateur.',403);
     const result=backupStore.create('manual');auditAccount(db,u,'backup-create',{backup:result.name});return send(res,200,result);
    }
    if(route==='/api/backups/file'&&method==='GET'){
     const name=new URL(req.url,'http://localhost').searchParams.get('name'),info=backupStore.checked(name);
     const stream=fs.createReadStream(info.file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());
     res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':info.bytes,'Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Backup-SHA256':info.digest});return stream.pipe(res);
    }
    if(route==='/api/backups/restore'&&method==='POST'){
     const b=await readJson(req),u=sessionUser(db,req);if(!u)throw new StockError('Session expirée.',401);
     if(u.role!=='admin')throw new StockError('Réservé à un administrateur.',403);
     if(b.confirmation!=='RESTAURER'||typeof b.password!=='string'||b.password.length>256)throw new StockError('Confirmation et mot de passe requis.',400);
     limitLogin(db,'restore:'+u.id);if(!authenticate(db,u.login,b.password))throw new StockError('Mot de passe actuel incorrect.',400);
     const result=backupStore.restore(b.name,u,source=>{const original=authenticate(source,u.login,b.password);return original?.id===u.id&&original.role==='admin'});
     return send(res,200,result,{'Set-Cookie':cookie('',0)});
    }
    throw new StockError('Méthode interdite.',405);
   }
   if(route==='/api/backup'&&method==='GET'){
    if(actor.role!=='admin')throw new StockError('Réservé à un administrateur.',403);
    return send(res,200,snapshot(db).state,{'Content-Disposition':'attachment; filename="pieces-stock-backup.json"'});
   }
   if(route==='/api/audit'&&method==='GET'){
    if(actor.role!=='admin')throw new StockError('Réservé à un administrateur.',403);
    return send(res,200,{entries:db.prepare('SELECT revision,payload FROM audit ORDER BY seq DESC LIMIT 200').all().map(r=>({revision:r.revision,...JSON.parse(r.payload)}))});
   }
   throw new StockError('Route inconnue.',404);
  }catch(e){if(!res.headersSent)send(res,e instanceof StockError?e.status:500,{error:e instanceof StockError?e.message:'Erreur interne.'},e instanceof StockError&&e.status===429?{'Retry-After':'900'}:{});else res.end();if(!(e instanceof StockError))console.error(e.message)}
 });
 server.requestTimeout=30000;server.headersTimeout=10000;return server;
}
if(require.main===module){
 const file=process.env.PIECES_DB||path.join(os.homedir(),'.pieces-stock','stock.sqlite');
 const db=openDb(file),[action,role,login,name]=process.argv.slice(2);
 if(action==='create-user'){
  try{const password=fs.readFileSync(0,'utf8').replace(/\r?\n$/,'');console.log('Compte créé : '+createUser(db,{role,login,name,password}).login)}finally{db.close()}
 }else if(action==='import-backup'){
  try{
   if(!role||!login)throw Error('Usage : import-backup FICHIER SHA256');
   console.log(JSON.stringify(migrateFresh(db,role,login)));
  }finally{db.close()}
 }else if(action==='serve'){
  const origin=process.env.PIECES_ORIGIN||'http://127.0.0.1:8080',port=Number(process.env.PORT||8080);
  const backupStore=makeBackupStore(db,process.env.PIECES_BACKUP_DIR||path.join(path.dirname(file),'backups'));
  const server=makeServer(db,{origin,allowHttpLocal:process.env.PIECES_ALLOW_HTTP_LOCAL==='1',backupStore});
  const bind=process.env.PIECES_CONTAINER==='1'?'0.0.0.0':'127.0.0.1';
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT invalide.');
  server.listen(port,bind,()=>{console.log('API Pièces Stock : '+bind+':'+port);backupStore.start()});
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{backupStore.stop();server.close(()=>{db.close();process.exit(0)})});
 }else{db.close();console.error('Usage : node server/app.cjs serve | create-user ROLE LOGIN NOM (mot de passe sur stdin) | import-backup FICHIER SHA256');process.exitCode=1}
}
module.exports={openDb,snapshot,change,createUser,authenticate,makeServer};
