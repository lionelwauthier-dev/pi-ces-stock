'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {StockError,validateInventories,validateLocations}=require('./domain.cjs');
const {validTarget}=require('./web/orders.js');
const Makers=require('./web/manufacturers.js');
const NAME=/^(?:daily-\d{4}-\d{2}-\d{2}|monthly-\d{4}-\d{2}|(?:manual|safety)-\d{8}T\d{9}Z-[a-f0-9]{12})\.sqlite$/;
const error=(msg,status=400)=>{throw new StockError(msg,status)};
function localTime(date){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
 return {day:p.year+'-'+p.month+'-'+p.day,month:p.year+'-'+p.month,hour:Number(p.hour)};
}
function checksum(file){
 const h=crypto.createHash('sha256'),buf=Buffer.alloc(64*1024),fd=fs.openSync(file,'r');
 try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null))>0)h.update(buf.subarray(0,n));return h.digest('hex')}finally{fs.closeSync(fd)}
}
function privateFile(file){if(process.platform!=='win32')fs.chmodSync(file,0o600)}
function verifyDb(db){
 db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;');
 const rows=db.prepare('PRAGMA integrity_check').all();
 if(rows.length!==1||rows[0].integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)error('Sauvegarde SQLite invalide.');
 const tables=db.prepare("SELECT name,type FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
 const expected=['audit','login_limits','sessions','stock','users'];
 if(tables.length!==expected.length||tables.some((x,i)=>x.name!==expected[i]||x.type!=='table'))error('Format de sauvegarde incompatible.');
 const r=db.prepare('SELECT revision,payload FROM stock WHERE id=1').get();
 if(!r||!Number.isSafeInteger(r.revision)||r.revision<0)error('Stock de sauvegarde invalide.');
 const d=JSON.parse(r.payload);
 if(!d||d.version!==1||!Array.isArray(d.parts)||!Array.isArray(d.moves))error('Stock de sauvegarde invalide.');
 const ids=new Map(),codes=new Set(),mids=new Set();
 for(const p of d.parts){
  if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id)||typeof p.ref!=='string'||!p.ref.trim()||typeof p.name!=='string'||!p.name.trim()||!Number.isSafeInteger(p.stock)||p.stock<0||!Number.isSafeInteger(p.min)||p.min<0||!['barcode','brand','model','category','location','supplier','notes'].every(k=>typeof p[k]==='string')||!(p.purchase===null||(typeof p.purchase==='number'&&Number.isFinite(p.purchase)&&p.purchase>=0)))error('Fiche invalide.');
  if(!validTarget(p.target,p.min))error('Stock cible invalide dans la sauvegarde.');
  if(p.photo!==undefined&&p.photo!==''&&(typeof p.photo!=='string'||p.photo.length>90000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(p.photo)))error('Photo invalide.');
  ids.set(p.id,0);
  for(const key of new Set([p.ref,p.barcode].map(x=>x.trim().toLowerCase()).filter(Boolean))){if(codes.has(key))error('Références en double.');codes.add(key)}
 }
 for(const m of d.moves){
  if(!m||typeof m.id!=='string'||mids.has(m.id)||typeof m.partId!=='string'||!Number.isSafeInteger(m.delta)||m.delta===0||!['ref','name','date','who','note','created'].every(k=>typeof m[k]==='string')||!/^\d{4}-\d{2}-\d{2}$/.test(m.date))error('Historique invalide.');
  mids.add(m.id);if(ids.has(m.partId))ids.set(m.partId,ids.get(m.partId)+m.delta);
 }
 if(d.parts.some(p=>ids.get(p.id)!==p.stock))error('Quantités incohérentes dans la sauvegarde.');
 validateInventories(d);
 validateLocations(d);
 if(Object.hasOwn(d,'manufacturers'))try{Makers.check(d.manufacturers)}catch(e){error('Catalogue constructeur invalide : '+e.message)}
 let admins=0;
 for(const u of db.prepare('SELECT id,login,name,role,active,salt,password FROM users').iterate()){
  if(typeof u.id!=='string'||!u.id||!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(u.login)||typeof u.name!=='string'||!u.name.trim()||!['admin','collaborator'].includes(u.role)||![0,1].includes(u.active)||!/^[a-f0-9]{48}$/.test(u.salt)||!/^[a-f0-9]{128}$/.test(u.password))error('Compte invalide dans la sauvegarde.');
  if(u.active===1&&u.role==='admin')admins++;
 }
 if(!admins)error('La sauvegarde ne contient aucun administrateur actif.');
 if(db.prepare('SELECT count(*) AS n FROM sessions').get().n||db.prepare('SELECT count(*) AS n FROM login_limits').get().n)error('La sauvegarde contient des sessions ou données temporaires.');
 return {revision:r.revision,payload:r.payload,parts:d.parts.length,moves:d.moves.length,users:db.prepare('SELECT count(*) AS n FROM users').get().n};
}
// Trusted backup from a Pièces Stock instance. Technical operator only.
function migrateFresh(db,file,digest){
 if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))error('Empreinte SHA-256 requise.');
 if(!fs.lstatSync(file).isFile())error('Fichier invalide.');
 if(['-wal','-shm','-journal'].some(s=>fs.existsSync(file+s)))error('La source doit être une sauvegarde autonome, pas une base active.');
 if(checksum(file)!==digest)error('Empreinte de sauvegarde incorrecte.',409);
 const source=new DatabaseSync(file,{readOnly:true});
 try{
  const data=verifyDb(source);
  db.exec('BEGIN IMMEDIATE');
  try{
   const r=db.prepare('SELECT revision,payload FROM stock WHERE id=1').get(),state=JSON.parse(r.payload);
   if(r.revision!==0||state.parts.length||state.moves.length||(state.manufacturers??[]).length||(state.locations??[]).length||(state.locationHistory??[]).length||db.prepare('SELECT count(*) AS n FROM users').get().n||db.prepare('SELECT count(*) AS n FROM audit').get().n)error('Migration refusée : la base de destination doit être entièrement vierge.',409);
   db.prepare('UPDATE stock SET revision=?,payload=? WHERE id=1').run(data.revision,data.payload);
   const iu=db.prepare('INSERT INTO users(id,login,name,role,salt,password,active) VALUES(?,?,?,?,?,?,?)');
   for(const u of source.prepare('SELECT id,login,name,role,salt,password,active FROM users').iterate())iu.run(u.id,u.login,u.name,u.role,u.salt,u.password,u.active);
   const ia=db.prepare('INSERT INTO audit(seq,revision,actor_id,at,payload) VALUES(?,?,?,?,?)');
   for(const a of source.prepare('SELECT seq,revision,actor_id,at,payload FROM audit ORDER BY seq').iterate())ia.run(a.seq,a.revision,a.actor_id,a.at,a.payload);
   db.exec('DELETE FROM sessions; DELETE FROM login_limits;');
   if(checksum(file)!==digest||['-wal','-shm','-journal'].some(s=>fs.existsSync(file+s)))error('La source a changé pendant la migration.',409);
   db.exec('COMMIT');
   return {ok:true,revision:data.revision,parts:data.parts,moves:data.moves,users:data.users};
  }catch(e){try{db.exec('ROLLBACK')}catch{}throw e}
 }finally{source.close()}
}
function retention(names,date){
 const {day,month}=localTime(date),cut=new Date(day+'T00:00:00Z');cut.setUTCDate(cut.getUTCDate()-29);
 const m=new Date(month+'-01T00:00:00Z');m.setUTCMonth(m.getUTCMonth()-11);
 const dailyCut=cut.toISOString().slice(0,10),monthlyCut=m.toISOString().slice(0,7);
 return names.filter(n=>NAME.test(n)&&((n.startsWith('daily-')&&n.slice(6,16)<dailyCut)||(n.startsWith('monthly-')&&n.slice(8,15)<monthlyCut)||(/^(manual|safety)-/.test(n)&&n.split('-')[1].slice(0,8)<dailyCut.replaceAll('-',''))));
}
function makeBackupStore(db,dir,{clock=()=>new Date()}={}){
 let lastError='',timer=null;
 const statusPath=path.join(dir,'status-local.json'),nasStatusPath=path.join(dir,'status-nas.json');
 function readStatus(file){try{const x=JSON.parse(fs.readFileSync(file,'utf8'));return x&&typeof x==='object'&&!Array.isArray(x)?x:null}catch(e){return e.code==='ENOENT'?null:{state:'error',message:'État illisible.'}}}
 function saveStatus(file,value){ensure();const tmp=file+'.tmp-'+crypto.randomBytes(8).toString('hex');try{fs.writeFileSync(tmp,JSON.stringify(value)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(tmp,file)}finally{try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')console.error('Nettoyage état incomplet.')}}}
 function ensure(){fs.mkdirSync(dir,{recursive:true,mode:0o700});if(process.platform!=='win32')fs.chmodSync(dir,0o700)}
 function full(name){if(typeof name!=='string'||!NAME.test(name))error('Nom de sauvegarde invalide.');return path.join(dir,name)}
 function exists(name){const f=full(name);return fs.existsSync(f)&&fs.existsSync(f+'.sha256')}
 function uniqueName(kind){return kind+'-'+clock().toISOString().replaceAll('-','').replaceAll(':','').replace('.','')+'-'+crypto.randomBytes(6).toString('hex')+'.sqlite'}
 function checked(name){
  ensure();const file=full(name);
  if(!exists(name))error('Sauvegarde introuvable.',404);
  if(!fs.lstatSync(file).isFile()||!fs.lstatSync(file+'.sha256').isFile())error('Sauvegarde invalide.');
  const digest=fs.readFileSync(file+'.sha256','utf8').trim();
  if(!/^[a-f0-9]{64}$/.test(digest)||checksum(file)!==digest)error('Empreinte de sauvegarde incorrecte. Ne pas restaurer.',409);
  return {file,digest,bytes:fs.statSync(file).size};
 }
 function seal(temp,name){
  const dest=full(name),digest=checksum(temp),sumTemp=temp+'.sha256';
  if(fs.existsSync(dest))error('Cette sauvegarde existe déjà.',409);
  fs.writeFileSync(sumTemp,digest+'\n',{mode:0o600,flag:'wx'});
  privateFile(temp);
  fs.renameSync(sumTemp,dest+'.sha256');fs.renameSync(temp,dest);
  return {name,sha256:digest,bytes:fs.statSync(dest).size};
 }
 function cleanupTemp(tmp){for(const suffix of ['','.sha256','-wal','-shm','-journal'])try{fs.unlinkSync(tmp+suffix)}catch(e){if(e.code!=='ENOENT')console.error('Nettoyage sauvegarde incomplet.')}}
 function create(kind='manual',provided){
  if(!['daily','monthly','manual','safety'].includes(kind))error('Type de sauvegarde invalide.');
  ensure();const name=provided??uniqueName(kind);full(name);
  const tmp=path.join(dir,'.tmp-'+crypto.randomBytes(16).toString('hex')+'.sqlite');
  try{
   db.prepare('VACUUM INTO ?').run(tmp);privateFile(tmp);
   const copy=new DatabaseSync(tmp);
   try{copy.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; DELETE FROM sessions; DELETE FROM login_limits; VACUUM;');verifyDb(copy)}finally{copy.close()}
   return seal(tmp,name);
  }finally{cleanupTemp(tmp)}
 }
 function list(){
  ensure();return fs.readdirSync(dir).filter(n=>NAME.test(n)&&exists(n)&&fs.lstatSync(full(n)).isFile()).map(name=>{
   const st=fs.statSync(full(name));return {name,kind:name.split('-')[0],bytes:st.size,createdAt:st.mtime.toISOString()};
  }).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.name.localeCompare(b.name));
 }
 function scheduled(date=clock()){
  ensure();const local=localTime(date);if(local.hour<2)return false;
  const daily='daily-'+local.day+'.sqlite',monthly='monthly-'+local.month+'.sqlite';
  // A brand new instance without accounts is not ready to make restorable backups.
  if(!db.prepare("SELECT id FROM users WHERE role='admin' AND active=1 LIMIT 1").get())return false;
  if(!exists(daily))create('daily',daily);
  if(!exists(monthly))create('monthly',monthly);
  for(const name of retention(list().map(x=>x.name),date)){fs.unlinkSync(full(name));fs.unlinkSync(full(name)+'.sha256')}
  lastError='';return true;
 }
 function tick(){
  const local=localTime(clock());
  if(local.hour<2)return;
  const previous=readStatus(statusPath);
  try{
   if(scheduled()){
    // Check existing daily/monthly backup hashes when recording a new day's result.
    if(previous?.state!=='ok'||previous.day!==local.day){
     checked('daily-'+local.day+'.sqlite');checked('monthly-'+local.month+'.sqlite');
     saveStatus(statusPath,{state:'ok',day:local.day,at:clock().toISOString(),message:'Sauvegardes quotidienne et mensuelle vérifiées.'});
    }
    lastError='';
   }
  }catch(e){
   lastError='La dernière sauvegarde automatique a échoué. Vérifiez le stockage du serveur.';
   if(previous?.state!=='error'||previous.day!==local.day)try{saveStatus(statusPath,{state:'error',day:local.day,at:clock().toISOString(),message:lastError})}catch{}
   console.error('Sauvegarde automatique échouée : '+e.message);
  }
 }
 function start(){if(timer)return;timer=setInterval(tick,60000);timer.unref();tick()}
 function stop(){if(timer)clearInterval(timer);timer=null}
 function restore(name,actor,verifyAdmin){
  if(actor?.role!=='admin')error('Réservé à un administrateur.',403);
  const file=checked(name).file,source=new DatabaseSync(file,{readOnly:true});
  try{
   const data=verifyDb(source);
   if(!verifyAdmin(source))error('Votre compte administrateur et son mot de passe actuel doivent être valides dans cette sauvegarde. Utilisez une sauvegarde compatible ou une procédure de récupération hors ligne.',409);
   const safety=create('safety');
   db.exec('BEGIN IMMEDIATE');
   try{
    const current=db.prepare('SELECT revision FROM stock WHERE id=1').get().revision;
    const rev=Math.max(current,data.revision)+1;
    if(!Number.isSafeInteger(rev))error('Révision invalide.');
    db.prepare('UPDATE stock SET revision=?,payload=? WHERE id=1').run(rev,data.payload);
    db.exec('DELETE FROM sessions; DELETE FROM users; DELETE FROM audit;');
    const ins=db.prepare('INSERT INTO users(id,login,name,role,salt,password,active) VALUES(?,?,?,?,?,?,?)');
    for(const u of source.prepare('SELECT id,login,name,role,salt,password,active FROM users').iterate())ins.run(u.id,u.login,u.name,u.role,u.salt,u.password,u.active);
    const audit=db.prepare('INSERT INTO audit(seq,revision,actor_id,at,payload) VALUES(?,?,?,?,?)');
    for(const r of source.prepare('SELECT seq,revision,actor_id,at,payload FROM audit ORDER BY seq').iterate())audit.run(r.seq,r.revision,r.actor_id,r.at,r.payload);
    const at=clock().toISOString();
    db.prepare('INSERT INTO audit(revision,actor_id,at,payload) VALUES(?,?,?,?)').run(rev,actor.id,at,JSON.stringify({type:'backup-restore',actorId:actor.id,actorName:actor.name,at,restored:name,safety:safety.name}));
    db.exec('COMMIT');
    return {ok:true,safety:safety.name,revision:rev,parts:data.parts,moves:data.moves,users:data.users};
   }catch(e){try{db.exec('ROLLBACK')}catch{}throw e}
  }finally{source.close()}
 }
 function status(){const backups=list();return {backups,schedule:'02:00 Europe/Brussels',lastError,local:readStatus(statusPath),nas:readStatus(nasStatusPath),retention:{daily:30,monthly:12,manual:30,safety:30}}}
 return {create,list,checked,scheduled,start,stop,restore,status};
}
module.exports={makeBackupStore,localTime,retention,verifyDb,checksum,migrateFresh};
