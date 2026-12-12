'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {openDb,snapshot,change,createUser,authenticate,makeServer}=require('./app.cjs');
const admin={id:'a',name:'Admin test',role:'admin'},col={id:'b',name:'Collègue test',role:'collaborator'};
const part={ref:'P001',name:'Bougie test',stock:5,min:2,barcode:'000123'};
test('stock transactionnel et concurrence',()=>{
 const db=openDb(':memory:');try{
 const c=change(db,0,{type:'create',part},col),id=c.result.id;
 assert.equal(snapshot(db).state.parts[0].stock,5);
 assert.throws(()=>change(db,0,{type:'move',partId:id,delta:-1},admin),e=>e.status===409);
 assert.throws(()=>change(db,1,{type:'create',part:{...part,ref:'P002'}},col),e=>e.status===409);
 assert.throws(()=>change(db,1,{type:'move',partId:id,delta:-6},col),e=>e.status===409);
 assert.throws(()=>change(db,1,{type:'delete',partId:id},col),e=>e.status===403);
 assert.throws(()=>change(db,1,{type:'edit',partId:id,part:{stock:100}},col));
 const out=change(db,1,{type:'move',partId:id,delta:-2,who:'Intervention test'},col);assert.equal(out.result.after,3);
 assert.throws(()=>change(db,2,{type:'count',partId:id,expectedStock:5,actual:1},admin),e=>e.status===409);
 change(db,2,{type:'count',partId:id,expectedStock:3,actual:0},admin);change(db,3,{type:'delete',partId:id},admin);
 const state=snapshot(db);assert.equal(state.revision,4);assert.equal(state.state.parts.length,0);assert.equal(state.state.moves.length,3);assert.equal(state.state.moves[1].actorName,col.name);assert.equal(state.state.moves[1].who,'Intervention test');
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit').get().n,4);
 }finally{db.close()}
});
test('import atomique',()=>{const db=openDb(':memory:');try{assert.throws(()=>change(db,0,{type:'import',parts:[part,part]},col));assert.equal(snapshot(db).state.parts.length,0);assert.equal(snapshot(db).revision,0);change(db,0,{type:'import',parts:[part,{...part,ref:'P002',barcode:'000124'}]},col);assert.equal(snapshot(db).state.parts.length,2)}finally{db.close()}});
test('authentification, contrôle origine et droits HTTP',async()=>{
 const db=openDb(':memory:'),pwd='test-password-only-123';
 createUser(db,{login:'col-test',name:'Collègue test',role:'collaborator',password:pwd});
 assert.equal(authenticate(db,'col-test','incorrect'),null);assert.equal(authenticate(db,'col-test',pwd).role,'collaborator');
 const origin='http://127.0.0.1:8080',server=makeServer(db,{origin,allowHttpLocal:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const post=(route,body,cookie='',o=origin)=>fetch(base+route,{method:'POST',headers:{Origin:o,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
 try{
 assert.equal((await fetch(base+'/api/stock')).status,401);
 assert.equal((await post('/api/login',{login:'col-test',password:pwd},'','http://example.test')).status,403);
 const login=await post('/api/login',{login:'col-test',password:pwd});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];assert.match(login.headers.get('set-cookie'),/HttpOnly/);
 const stock=await fetch(base+'/api/stock',{headers:{Cookie:cookie}});assert.equal(stock.status,200);assert.equal((await stock.json()).revision,0);
 assert.equal((await fetch(base+'/api/backup',{headers:{Cookie:cookie}})).status,403);
 const created=await post('/api/commands',{expectedRevision:0,command:{type:'create',part}},cookie);assert.equal(created.status,200);const data=await created.json();
 assert.equal((await post('/api/commands',{expectedRevision:1,command:{type:'delete',partId:data.result.id}},cookie)).status,403);
 assert.equal((await post('/api/logout',{},cookie)).status,200);assert.equal((await fetch(base+'/api/stock',{headers:{Cookie:cookie}})).status,401);
 }finally{await new Promise(resolve=>server.close(resolve));db.close()}
});

test('gestion des comptes : droits, révocation, confidentialité et mot de passe personnel',async()=>{
 const db=openDb(':memory:'),pwd='test-password-only-123',newPwd='test-password-new-456';
 createUser(db,{login:'admin-test',name:'Admin test',role:'admin',password:pwd});
 createUser(db,{login:'col-test',name:'Collègue test',role:'collaborator',password:pwd});
 const origin='http://127.0.0.1:8080',server=makeServer(db,{origin,allowHttpLocal:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const post=(route,body,cookie='')=>fetch(base+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
 const get=(route,cookie)=>fetch(base+route,{headers:{Cookie:cookie}});
 const sign=async(login,password)=>{const r=await post('/api/login',{login,password});assert.equal(r.status,200);const data=await r.json();return {cookie:r.headers.get('set-cookie').split(';')[0],id:data.user.id}};
 try{
  const a=await sign('admin-test',pwd),c=await sign('col-test',pwd);
  assert.equal((await get('/api/users',c.cookie)).status,403);
  assert.equal((await post('/api/users',{type:'create',login:'third',name:'Third',role:'admin',password:pwd},c.cookie)).status,403);
  const listed=await (await get('/api/users',a.cookie)).json();assert.equal(listed.users.length,2);
  assert.ok(listed.users.every(u=>!Object.hasOwn(u,'password')&&!Object.hasOwn(u,'salt')));
  const payload={type:'create',login:'third',name:'Third',role:'collaborator',password:pwd};
  const r=await post('/api/users',payload,a.cookie);assert.equal(r.status,200);const {user}=await r.json();assert.ok(!Object.hasOwn(user,'password'));
  assert.equal((await post('/api/users',payload,a.cookie)).status,409);
  assert.equal((await post('/api/users',{...payload,login:'bad',password:'short'},a.cookie)).status,400);
  assert.equal((await post('/api/users',{type:'update',id:a.id,name:'Admin test',role:'collaborator',active:false},a.cookie)).status,403);
  assert.equal((await post('/api/users',{type:'update',id:c.id,name:'Collègue test',role:'collaborator',active:false},a.cookie)).status,200);
  assert.equal((await get('/api/stock',c.cookie)).status,401);
  assert.equal((await post('/api/login',{login:'col-test',password:pwd})).status,401);
  assert.equal((await post('/api/users',{type:'update',id:c.id,name:'Collègue test',role:'collaborator',active:true,password:newPwd},a.cookie)).status,200);
  assert.equal((await post('/api/login',{login:'col-test',password:pwd})).status,401);
  const c2=await sign('col-test',newPwd);
  assert.equal((await post('/api/password',{current:'wrong',password:pwd},c2.cookie)).status,400);
  assert.equal((await post('/api/password',{current:newPwd,password:pwd},c2.cookie)).status,200);
  assert.equal((await get('/api/me',c2.cookie)).status,401);
  await sign('col-test',pwd);
  const audit=await (await get('/api/audit',a.cookie)).json();assert.ok(audit.entries.some(e=>e.type==='user-update'));assert.ok(!JSON.stringify(audit).includes(pwd));assert.ok(!JSON.stringify(audit).includes(newPwd));
 }finally{await new Promise(resolve=>server.close(resolve));db.close()}
});

test('sauvegarde complète, rétention, droits, vérification et restauration',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {DatabaseSync}=require('node:sqlite');
 const {makeBackupStore,retention,localTime}=require('./backups.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pieces-backup-test-')),db=openDb(':memory:');
 const pwd='backup-test-password-123',a=createUser(db,{login:'admin-test',name:'Admin test',role:'admin',password:pwd});
 createUser(db,{login:'col-test',name:'Collègue test',role:'collaborator',password:pwd});
 let date=new Date('2026-12-11T01:00:00Z');
 const store=makeBackupStore(db,dir,{clock:()=>date});
 const origin='http://127.0.0.1:8080',server=makeServer(db,{origin,allowHttpLocal:true,backupStore:store});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const post=(route,body,cookie='')=>fetch(base+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
 const get=(route,cookie)=>fetch(base+route,{headers:{Cookie:cookie}});
 const sign=async(login,password)=>{const r=await post('/api/login',{login,password});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]};
 try{
  const ac=await sign('admin-test',pwd),cc=await sign('col-test',pwd);
  const c=change(db,0,{type:'create',part},a);
  assert.equal((await get('/api/backups',cc)).status,403);
  assert.equal((await post('/api/backups',{},cc)).status,403);
  assert.equal(localTime(date).hour,2);assert.equal(store.scheduled(),true);assert.equal(store.scheduled(),true);
  assert.equal(store.list().length,2);
  assert.deepEqual(retention(['daily-2026-11-11.sqlite','daily-2026-11-12.sqlite','monthly-2025-12.sqlite','monthly-2026-01.sqlite','outside.sqlite'],date),['daily-2026-11-11.sqlite','monthly-2025-12.sqlite']);
  const made=await post('/api/backups',{},ac);assert.equal(made.status,200);const saved=await made.json();assert.match(saved.sha256,/^[a-f0-9]{64}$/);
  const copy=new DatabaseSync(store.checked(saved.name).file,{readOnly:true});
  try{assert.equal(copy.prepare('SELECT count(*) AS n FROM sessions').get().n,0);assert.equal(copy.prepare('SELECT count(*) AS n FROM users').get().n,2);assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check,'ok')}finally{copy.close()}
  assert.equal((await get('/api/backups/file?name='+encodeURIComponent(saved.name),cc)).status,403);
  const file=await get('/api/backups/file?name='+encodeURIComponent(saved.name),ac);assert.equal(file.status,200);assert.equal(file.headers.get('x-backup-sha256'),saved.sha256);assert.equal(Buffer.from(await file.arrayBuffer()).subarray(0,15).toString(),'SQLite format 3');
  assert.equal((await get('/api/backups/file?name=..%2Fstock.sqlite',ac)).status,400);
  change(db,1,{type:'move',partId:c.result.id,delta:-2},a);
  assert.equal((await post('/api/backups/restore',{name:saved.name,password:pwd,confirmation:'RESTAURER'},cc)).status,403);
  assert.equal((await post('/api/backups/restore',{name:saved.name,password:'incorrect',confirmation:'RESTAURER'},ac)).status,400);
  assert.equal((await post('/api/backups/restore',{name:saved.name,password:pwd,confirmation:'NON'},ac)).status,400);
  const corrupt=store.create('manual');fs.appendFileSync(store.checked(corrupt.name).file,'corruption');assert.throws(()=>store.checked(corrupt.name),e=>e.status===409);
  const restored=await post('/api/backups/restore',{name:saved.name,password:pwd,confirmation:'RESTAURER'},ac);assert.equal(restored.status,200);const result=await restored.json();assert.ok(result.safety.startsWith('safety-'));
  assert.equal(snapshot(db).state.parts[0].stock,5);assert.equal(snapshot(db).revision,3);
  assert.equal((await get('/api/me',ac)).status,401);assert.equal((await get('/api/me',cc)).status,401);
  const again=await sign('admin-test',pwd);assert.equal((await get('/api/stock',again)).status,200);
  const safetyDb=new DatabaseSync(store.checked(result.safety).file,{readOnly:true});try{assert.equal(JSON.parse(safetyDb.prepare('SELECT payload FROM stock WHERE id=1').get().payload).parts[0].stock,3)}finally{safetyDb.close()}
 }finally{await new Promise(resolve=>server.close(resolve));db.close();fs.rmSync(dir,{recursive:true,force:true})}
});

test('migration vers une base vierge : empreinte, comptes et refus d écrasement',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {makeBackupStore,migrateFresh}=require('./backups.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pieces-migration-'));
 const src=openDb(':memory:'),dst=openDb(':memory:'),occupied=openDb(':memory:');
 try{
  const pwd='migration-test-password-123',actor=createUser(src,{login:'admin-test',name:'Admin test',role:'admin',password:pwd});
  const col=createUser(src,{login:'col-test',name:'Collègue test',role:'collaborator',password:pwd});
  src.prepare('UPDATE users SET active=0 WHERE id=?').run(col.id);
  const c=change(src,0,{type:'create',part},actor);
  const store=makeBackupStore(src,dir),saved=store.create('manual'),file=store.checked(saved.name).file;
  assert.throws(()=>migrateFresh(dst,file,'0'.repeat(64)),e=>e.status===409);
  assert.equal(snapshot(dst).revision,0);assert.equal(dst.prepare('SELECT count(*) AS n FROM users').get().n,0);
  createUser(occupied,{login:'other-admin',name:'Autre admin',role:'admin',password:pwd});
  assert.throws(()=>migrateFresh(occupied,file,saved.sha256),e=>e.status===409);
  assert.ok(authenticate(occupied,'other-admin',pwd));
  const out=migrateFresh(dst,file,saved.sha256);assert.equal(out.users,2);assert.equal(out.parts,1);
  assert.deepEqual(snapshot(dst),snapshot(src));assert.equal(snapshot(dst).state.parts[0].id,c.result.id);
  assert.equal(authenticate(dst,'admin-test',pwd).id,actor.id);assert.equal(authenticate(dst,'col-test',pwd),null);
  assert.equal(dst.prepare('SELECT count(*) AS n FROM sessions').get().n,0);
  assert.throws(()=>migrateFresh(dst,file,saved.sha256),e=>e.status===409);
  assert.deepEqual(snapshot(dst),snapshot(src));
  store.start();store.stop();
  if(store.status().local)assert.ok(['ok','error'].includes(store.status().local.state));
 }finally{src.close();dst.close();occupied.close();fs.rmSync(dir,{recursive:true,force:true})}
});

test('protection connexions : compte, budget global, proxy et réussite',async()=>{
 const db=openDb(':memory:'),pwd='rate-test-password-123';
 createUser(db,{login:'admin-test',name:'Admin test',role:'admin',password:pwd});
 createUser(db,{login:'col-test',name:'Col test',role:'collaborator',password:pwd});
 const origin='http://127.0.0.1:8080',server=makeServer(db,{origin,allowHttpLocal:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const sign=(login,password,n=1)=>fetch(base+'/api/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Forwarded-For':'192.0.2.'+n},body:JSON.stringify({login,password})});
 try{
  for(let i=0;i<6;i++)assert.equal((await sign('ADMIN-TEST','incorrect',i+1)).status,401);
  const blocked=await sign('admin-test',pwd,99);assert.equal(blocked.status,429);assert.equal(blocked.headers.get('retry-after'),'900');
  for(let i=0;i<3;i++)assert.equal((await sign('col-test',pwd)).status,200);
  db.prepare('UPDATE login_limits SET since=?').run(Date.now()-16*60*1000);
  assert.equal((await sign('admin-test',pwd)).status,200);
  db.prepare("UPDATE login_limits SET attempts=60 WHERE key='login-global'").run();
  assert.equal((await sign('col-test',pwd)).status,429);
 }finally{await new Promise(resolve=>server.close(resolve));db.close()}
});

test('bibliothèques locales et politique de sécurité sans CDN ni script inline',async()=>{
 const {check,specs}=require('./vendor.cjs');
 check();
 const db=openDb(':memory:'),origin='http://127.0.0.1:8080',server=makeServer(db,{origin,allowHttpLocal:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const page=await fetch(base+'/'),html=await page.text();
  assert.equal(page.status,200);assert.match(html,/<script src="\/app\.js"><\/script>/);
  assert.doesNotMatch(html,/<script>/);
  const csp=page.headers.get('content-security-policy');
  assert.match(csp,/script-src 'self';/);assert.doesNotMatch(csp,/https:\/\/cdn/);
  const script=await fetch(base+'/app.js'),js=await script.text();assert.equal(script.status,200);assert.match(script.headers.get('content-type'),/javascript/);assert.doesNotMatch(js,/https:\/\/(?:cdn\.jsdelivr|cdnjs\.cloudflare|cdn\.sheetjs)/);
  for(const s of specs){assert.ok(js.includes('/vendor/'+s.out));const r=await fetch(base+'/vendor/'+s.out);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/javascript/);assert.ok((await r.arrayBuffer()).byteLength>1024)}
  assert.equal((await fetch(base+'/vendor/notices.txt')).status,200);
  assert.equal((await fetch(base+'/vendor/package-lock.json')).status,401);
 }finally{await new Promise(resolve=>server.close(resolve));db.close()}
});
