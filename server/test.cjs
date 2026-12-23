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

test('stock cible facultatif, anciennes fiches, validation et sauvegarde',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {makeBackupStore,migrateFresh}=require('./backups.cjs');
 const O=require('./web/orders.js'),db=openDb(':memory:'),dst=openDb(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'pieces-target-'));
 try{
  const actor=createUser(db,{login:'order-admin',name:'Admin commandes',role:'admin',password:'only-test-password-123'});
  const p=change(db,0,{type:'create',part},actor).result;
  assert.equal(p.target,null);
  // A v2.4 record genuinely has no target property.
  const legacy=snapshot(db);delete legacy.state.parts[0].target;db.prepare('UPDATE stock SET payload=? WHERE id=1').run(JSON.stringify(legacy.state));
  assert.equal(O.effectiveTarget(snapshot(db).state.parts[0]),3);
  assert.throws(()=>change(db,1,{type:'edit',partId:p.id,part:{target:2}},actor));
  assert.equal(snapshot(db).revision,1);
  change(db,1,{type:'edit',partId:p.id,part:{target:8}},actor);
  assert.equal(snapshot(db).state.parts[0].stock,5);assert.equal(snapshot(db).state.parts[0].target,8);
  assert.equal(snapshot(db).state.moves.length,1);
  assert.throws(()=>change(db,2,{type:'edit',partId:p.id,part:{min:8}},actor));
  change(db,2,{type:'edit',partId:p.id,part:{notes:'Test'}},actor);
  assert.equal(snapshot(db).state.parts[0].target,8);
  const store=makeBackupStore(db,dir),saved=store.create('manual');
  migrateFresh(dst,store.checked(saved.name).file,saved.sha256);assert.deepEqual(snapshot(dst),snapshot(db));
  change(db,3,{type:'edit',partId:p.id,part:{target:null}},actor);
  assert.equal(O.effectiveTarget(snapshot(db).state.parts[0]),3);
  assert.throws(()=>change(db,4,{type:'import',parts:[{...part,ref:'P002',barcode:'1234',min:3,target:1}]},actor));
  assert.equal(snapshot(db).revision,4);
 }finally{db.close();dst.close();fs.rmSync(dir,{recursive:true,force:true})}
});
test('brouillon de commande, prix manquants, calcul exact et export XLSX',()=>{
 const O=require('./web/orders.js'),XLSX=require('./vendor/xlsx.full.min.js');
 const rows=[
  {id:'1',ref:'00012',name:'Sonde',brand:'Fictif',supplier:'A',stock:2,min:2,target:5,purchase:25.13},
  {id:'2',ref:'00013',name:'Ventilateur',brand:'Fictif',supplier:'A',stock:0,min:1,purchase:null},
  {id:'3',ref:'00014',name:'Joint',brand:'Fictif',supplier:'B',stock:0,min:1,target:3,purchase:0},
  {id:'4',ref:'00015',name:'Au-dessus du seuil',supplier:'B',stock:4,min:2,purchase:12}
 ],before=JSON.stringify(rows),groups=O.makeDraft(rows);
 assert.equal(groups.length,2);assert.equal(groups[0].rows[0].suggested,3);assert.equal(groups[0].rows[1].suggested,2);
 groups[0].rows[0].qty=4;groups[1].rows[0].qty=0;
 const sum=O.summarize(groups.flatMap(g=>g.rows));
 assert.equal(sum.cents,10052n);assert.equal(sum.units,6);assert.equal(sum.missing,1);assert.equal(sum.lines,2);assert.equal(sum.exportable,true);
 assert.equal(JSON.stringify(rows),before);
 groups[0].rows[0].qty=-1;assert.equal(O.summarize(groups[0].rows).exportable,false);groups[0].rows[0].qty=4;
 const wb=O.buildWorkbook(XLSX,groups),bytes=XLSX.write(wb,{type:'buffer',bookType:'xlsx'}),read=XLSX.read(bytes,{type:'buffer',cellFormula:true,cellNF:true});
 assert.deepEqual(read.SheetNames,['Commande','Totaux fournisseurs']);
 const ws=read.Sheets.Commande,ss=read.Sheets['Totaux fournisseurs'];
 assert.equal(ws.B2.t,'s');assert.equal(ws.B2.v,'00012');assert.equal(ws.I2.v,4);assert.equal(ws.J2.v,25.13);assert.equal(ws.K2.v,100.52);assert.match(ws.K2.f,/ROUND/);
 assert.equal(ws.B3.v,'00013');assert.equal(ws.J3,undefined);assert.equal(ws.B4,undefined);
 assert.equal(ss.D2.v,100.52);assert.equal(ss.E2.v,1);assert.match(ss.D2.f,/SUM/);assert.equal(ws['!autofilter'].ref,'A1:K3');
 assert.equal(O.validQuantity(1000000000,{stock:1}),false);
 assert.equal(O.suggested({stock:1000000000,min:1000000000}),0);
});


test('impression QR : attendre le décodage, refuser une ancienne image, conserver pour réimpression',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const js=fs.readFileSync(path.join(__dirname,'web/app.js'),'utf8');
 const start=js.indexOf('function clearLabelPrint()'),end=js.indexOf('async function openLabel(pid)');
 assert.ok(start>=0&&end>start);
 let resolveDecode,rejectDecode,prints=0;
 const els={
  labelPrintBtn:{disabled:true},labelPrint:{hidden:true},labelDialog:{open:true},
  labelStatus:{dataset:{},textContent:''},
  labelPrintImg:{src:'',naturalWidth:900,naturalHeight:600,complete:true,removeAttribute(){this.src=''},decode(){return new Promise((resolve,reject)=>{resolveDecode=resolve;rejectDecode=reject})}}
 };
 const ctx=vm.createContext({$:k=>els[k],window:{print(){prints++}},labelToken:1,labelPng:'data:image/png;base64,first'});
 vm.runInContext(js.slice(start,end),ctx);
 const pending=ctx.prepareLabelPrint(ctx.labelPng,1);
 ctx.printPreparedLabel();assert.equal(prints,0);assert.equal(els.labelPrintBtn.disabled,true);
 resolveDecode();await pending;
 assert.equal(els.labelPrint.hidden,false);assert.equal(els.labelPrintBtn.disabled,false);
 ctx.printPreparedLabel();ctx.printPreparedLabel();assert.equal(prints,2);
 ctx.clearLabelPrint();assert.equal(els.labelPrint.hidden,true);assert.equal(els.labelPrintImg.src,'');
 const stale=ctx.prepareLabelPrint(ctx.labelPng,1);
 ctx.labelToken=2;ctx.labelPng='data:image/png;base64,second';ctx.clearLabelPrint();resolveDecode();await stale;
 assert.equal(els.labelPrintBtn.disabled,true);ctx.printPreparedLabel();assert.equal(prints,2);
 const failed=ctx.prepareLabelPrint(ctx.labelPng,2);rejectDecode(Error('decode failed'));await failed;
 assert.equal(els.labelPrintBtn.disabled,true);assert.equal(els.labelStatus.dataset.state,'error');
 const next=ctx.prepareLabelPrint(ctx.labelPng,2);resolveDecode();await next;
 els.labelPrintImg.src='old';ctx.printPreparedLabel();assert.equal(prints,2);
 els.labelPrintImg.src=ctx.labelPng;ctx.printPreparedLabel();assert.equal(prints,3);
 const html=fs.readFileSync(path.join(__dirname,'web/index.html'),'utf8');
 assert.match(html,/#labelPrint:not\(\[hidden\]\)\{display:block!important;position:static;left:auto;top:auto;width:60mm;height:40mm/);
});


test('catalogue A4 : sélection, tri, pagination, limite et aucune modification du stock',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const js=fs.readFileSync(path.join(__dirname,'web/app.js'),'utf8'),start=js.indexOf('const CATALOG_LIMIT='),end=js.indexOf('let catalogueParts=');
 assert.ok(start>=0&&end>start);const ctx=vm.createContext({});vm.runInContext(js.slice(start,end),ctx);
 const parts=Array.from({length:13},(_,i)=>({id:String(i),ref:'R'+i,name:'Pièce '+i,brand:i%2?'A':'B',category:'Test',location:'Bac '+i,stock:i,purchase:null}));
 const before=JSON.stringify(parts),selected=new Set(parts.filter(p=>p.id!=='0').map(p=>p.id));
 const pages=ctx.cataloguePages(parts,selected,'brand',4);
 assert.equal(pages.length,3);assert.equal(pages[0].length,4);assert.equal(pages[0][0].brand,'A');
 assert.equal(pages.flat().some(p=>p.id==='0'),false);assert.equal(new Set(pages.flat().map(p=>p.id)).size,12);
 assert.equal(ctx.cataloguePages(parts,selected,'location',6).length,2);
 const all=new Set(parts.map(p=>p.id));assert.equal(ctx.cataloguePages(parts,all,'name',4)[3].length,1);
 assert.throws(()=>ctx.cataloguePages(parts,new Set(),'brand',4),/Sélectionnez/);
 assert.throws(()=>ctx.cataloguePages(parts,all,'brand',8),/invalide/);
 const large=Array.from({length:121},(_,i)=>({id:String(i),name:'Pièce '+i}));assert.throws(()=>ctx.cataloguePages(large,new Set(large.map(p=>p.id)),'name',4),/120/);
 assert.equal(JSON.stringify(parts),before);
 const html=fs.readFileSync(path.join(__dirname,'web/index.html'),'utf8');
 assert.match(html,/@page piecesCatalogue\{size:A4 portrait;margin:12mm 10mm 12mm 22mm\}/);
 assert.match(html,/\.catalog-page:not\(:last-child\)\{break-after:page/);
 assert.match(html,/#labelPrint:not\(\[hidden\]\)\{display:block!important;position:static;left:auto;top:auto;width:60mm;height:40mm/);
});

test('catalogue A4 : QR réel décodable, même identité, zone blanche de quatre modules',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const js=fs.readFileSync(path.join(__dirname,'web/app.js'),'utf8');
 const start=js.indexOf('const CATALOG_LIMIT='),end=js.indexOf('let catalogueParts=');
 const qrStart=js.indexOf('const QR_PREFIX='),qrEnd=js.indexOf('function lookupScannedPart');
 const ctx=vm.createContext({});vm.runInContext(js.slice(qrStart,qrEnd)+js.slice(start,end),ctx);
 const qrcode=require('./vendor/qrcode.js'),jsQR=require('./vendor/jsQR.js');
 let pixels,canvas={width:0,height:0,getContext(){
   pixels=new Uint8ClampedArray(this.width*this.height*4);
   const w=this.width;return {fillStyle:'#fff',fillRect(x,y,b,h){
    const val=this.fillStyle==='#000'?0:255;
    for(let row=y;row<y+h;row++)for(let col=x;col<x+b;col++){const i=(row*w+col)*4;pixels[i]=pixels[i+1]=pixels[i+2]=val;pixels[i+3]=255}
   }};
  },toDataURL(){return 'data:image/png;base64,test'}};
 const part={id:'fictif-1 / é',ref:'TEST',name:'Pièce'};
 ctx.catalogueQrImage(part,qrcode,()=>canvas);
 const decoded=jsQR(pixels,canvas.width,canvas.height);
 assert.ok(decoded);assert.equal(decoded.data,ctx.qrPayload(part));
 const qr=qrcode(0,'M');qr.addData(ctx.qrPayload(part),'Byte');qr.make();
 const cell=canvas.width/(qr.getModuleCount()+8);
 assert.ok(Number.isInteger(cell));assert.equal(pixels[0],255);
 assert.equal(pixels[((4*cell)*canvas.width+4*cell)*4],0);
});


test('inventaire partagé : reprise, droits, concurrence, zéro, clôture complète et recomptage explicite',()=>{
 const db=openDb(':memory:');
 try{
  const c=change(db,0,{type:'create',part},admin),p=c.result.id;
  const z=change(db,1,{type:'create',part:{...part,ref:'ZERO',barcode:'',stock:0}},col),zero=z.result.id;
  assert.throws(()=>change(db,2,{type:'inventory-open',name:'Test'},col),e=>e.status===403);
  const s=change(db,2,{type:'inventory-open',name:'Test'},admin).result.inventoryId;
  assert.throws(()=>change(db,3,{type:'inventory-open',name:'Deux'},admin),e=>e.status===409);
  assert.throws(()=>change(db,3,{type:'delete',partId:zero},admin),e=>e.status===409);
  assert.throws(()=>change(db,3,{type:'count',partId:p,expectedStock:5,actual:4},col),e=>e.status===409);
  const count={type:'inventory-count',inventoryId:s,partId:p,expectedStock:5,actual:4,note:'Bac A'};
  change(db,3,count,col);
  assert.throws(()=>change(db,3,count,admin),e=>e.status===409);
  assert.throws(()=>change(db,4,{...count,expectedStock:4},admin),e=>e.status===409);
  assert.equal(snapshot(db).state.parts[0].stock,4);
  assert.throws(()=>change(db,4,{type:'inventory-close',inventoryId:s},admin),e=>e.status===409);
  assert.throws(()=>change(db,4,{type:'inventory-reopen',inventoryId:s,partId:p,reason:'Test'},col),e=>e.status===403);
  change(db,4,{type:'inventory-reopen',inventoryId:s,partId:p,reason:'Erreur de comptage'},admin);
  assert.equal(snapshot(db).state.parts[0].stock,4);
  change(db,5,{type:'move',partId:p,delta:-1},col);
  assert.throws(()=>change(db,6,{...count,expectedStock:4},admin),e=>e.status===409);
  change(db,6,{...count,expectedStock:3,actual:3},admin);
  change(db,7,{...count,partId:zero,expectedStock:0,actual:0},col);
  assert.throws(()=>change(db,8,{type:'inventory-close',inventoryId:s},col),e=>e.status===403);
  change(db,8,{type:'inventory-close',inventoryId:s},admin);
  const state=snapshot(db).state,inv=state.inventories[0];
  assert.equal(inv.status,'completed');assert.equal(inv.entries.length,3);assert.equal(inv.entries[0].actorName,col.name);
  assert.equal(inv.entries[0].reopened.reason,'Erreur de comptage');assert.equal(inv.entries[2].actual,0);
  assert.equal(state.moves.length,3);assert.equal(state.parts[0].stock,3);
  assert.throws(()=>change(db,9,{...count,expectedStock:3},col),e=>e.status===409);
  const next=change(db,9,{type:'inventory-open',name:'Suivant'},admin).result.inventoryId;assert.notEqual(s,next);
  assert.equal(snapshot(db).state.inventories.length,2);
 }finally{db.close()}
});

test('inventaire partagé : création atomique, références ajoutées, arrêt incomplet sans mise à zéro',()=>{
 const db=openDb(':memory:');
 try{
  const s=change(db,0,{type:'inventory-open',name:'Premier inventaire'},admin).result.inventoryId;
  const p=change(db,1,{type:'inventory-create',inventoryId:s,part:{...part,purchase:null}},col).result;
  assert.equal(p.stock,5);assert.equal(snapshot(db).state.inventories[0].entries[0].kind,'new');
  assert.throws(()=>change(db,2,{type:'inventory-create',inventoryId:s,part},col),e=>e.status===409);
  const c=change(db,2,{type:'create',part:{...part,ref:'P2',barcode:'',stock:8}},admin);
  assert.throws(()=>change(db,3,{type:'inventory-close',inventoryId:s},admin),e=>e.status===409);
  assert.throws(()=>change(db,3,{type:'inventory-stop',inventoryId:s,reason:''},admin),e=>e.status===400);
  change(db,3,{type:'inventory-stop',inventoryId:s,reason:'Fin de test'},admin);
  let state=snapshot(db).state;assert.equal(state.inventories[0].status,'stopped');assert.equal(state.inventories[0].remaining[0].partId,c.result.id);assert.equal(state.parts[1].stock,8);
  assert.throws(()=>change(db,4,{type:'inventory-create',inventoryId:s,part:{...part,ref:'P3',barcode:''}},col),e=>e.status===409);
  change(db,4,{type:'move',partId:p.id,delta:-1},col);assert.equal(snapshot(db).state.parts[0].stock,4);
  const {validateInventories}=require('./domain.cjs');
  state=JSON.parse(JSON.stringify(state));state.inventories[0].entries[0].delta=999;assert.throws(()=>validateInventories(state),/invalide/);
 }finally{db.close()}
});

test('inventaire partagé : sauvegarde et migration reprenable sur une base neuve',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {makeBackupStore,migrateFresh}=require('./backups.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pieces-inventory-')),src=openDb(':memory:'),dst=openDb(':memory:');
 try{
  const actor=createUser(src,{login:'admin-inv',name:'Admin inventaire',role:'admin',password:'inventory-test-password-123'});
  const p=change(src,0,{type:'create',part},actor).result;
  const s=change(src,1,{type:'inventory-open',name:'À reprendre'},actor).result.inventoryId;
  change(src,2,{type:'inventory-count',inventoryId:s,partId:p.id,expectedStock:5,actual:6},actor);
  const store=makeBackupStore(src,dir),saved=store.create('manual');
  migrateFresh(dst,store.checked(saved.name).file,saved.sha256);
  assert.deepEqual(snapshot(dst),snapshot(src));
  assert.equal(snapshot(dst).state.inventories[0].status,'open');
  assert.throws(()=>change(dst,3,{type:'inventory-count',inventoryId:s,partId:p.id,expectedStock:6,actual:7},actor),e=>e.status===409);
  change(dst,3,{type:'inventory-close',inventoryId:s},actor);assert.equal(snapshot(dst).state.inventories[0].status,'completed');
 }finally{src.close();dst.close();fs.rmSync(dir,{recursive:true,force:true})}
});


test('rapport inventaire XLSX : synthèse exacte, zéro, références texte, heure belge, recomptages et arrêt incomplet',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),XLSX=require('./vendor/xlsx.full.min.js');
 const js=fs.readFileSync(path.join(__dirname,'web/app.js'),'utf8'),start=js.indexOf('const inventoryReportStatus='),end=js.indexOf('function renderSharedInventory(){');
 assert.ok(start>=0&&end>start);const ctx=vm.createContext({});vm.runInContext(js.slice(start,end),ctx);
 const winter='2026-12-12T20:56:57.755Z',summer='2026-07-12T20:56:57.000Z';
 const person={actorId:'a',actorName:'Lionel',at:winter},identity={partId:'p1',ref:'00012',name:'=texte littéral',brand:'Test',location:'A01'};
 const e={...identity,...person,kind:'count',before:6,actual:5,delta:-1,note:'@test',reopened:null};
 const s={id:'i',name:'Test',status:'completed',opened:person,closed:{...person,reason:''},entries:[e,{...e,partId:'p2',ref:'00013',actorName:'Collègue test',before:5,actual:4,delta:-1},{...e,partId:'p3',ref:'00014',before:4,actual:4,delta:0},{...e,partId:'p4',ref:'00015',before:2,actual:2,delta:0},{...e,partId:'p5',ref:'00016',before:0,actual:0,delta:0}],remaining:[]};
 const before=JSON.stringify(s),parts=[];
 const read=book=>XLSX.read(XLSX.write(book,{type:'buffer',bookType:'xlsx'}),{type:'buffer',cellNF:true,cellFormula:true,cellStyles:true});
 const wb=read(ctx.buildInventoryWorkbook(XLSX,s,parts,winter)),ws=wb.Sheets.Comptages,ss=wb.Sheets['Synthèse'];
 assert.deepEqual(wb.SheetNames,['Synthèse','Comptages']);
 assert.equal(ws.B2.v,'Terminé');assert.equal(ws.C2.v,'00012');assert.equal(ws.C2.t,'s');assert.equal(ws.D2.v,'=texte littéral');assert.equal(ws.D2.f,undefined);assert.equal(ws.M2.f,undefined);
 assert.equal(ws.H6.v,0);assert.equal(ws.I6.v,0);assert.equal(ws.J6.v,0);assert.equal(ws.K3.v,'Collègue test');
 assert.equal(ws.H8.v,17);assert.equal(ws.I8.v,15);assert.equal(ws.J8.v,-2);
 assert.equal(ss.B10.v,5);assert.equal(ss.B11.v,5);assert.equal(ss.B12.v,0);assert.equal(ss.B13.v,1);assert.equal(ss.B14.v,17);assert.equal(ss.B15.v,15);assert.equal(ss.B16.v,-2);assert.equal(ss.B17.v,2);assert.equal(ss.B20.v,-2);assert.equal(ss.B22.v,-2);
 assert.equal(ws.L2.t,'n');assert.equal(ws.L2.z,'dd/mm/yyyy hh:mm:ss');assert.equal(ws.R2.v,winter);
 const local=v=>new Date(Date.UTC(1899,11,30)+Math.round(v*86400000)).toISOString();
 assert.equal(local(ws.L2.v),'2026-12-12T21:56:57.755Z');
 assert.equal(local(ctx.inventoryExcelDate(summer)),'2026-07-12T22:56:57.000Z');
 assert.equal(local(ctx.inventoryExcelDate('2026-12-31T23:30:00.000Z')),'2027-01-01T00:30:00.000Z');
 assert.equal(ws['!autofilter'].ref,'A1:S6');assert.ok(ws['!cols'][3].width>20);assert.equal(JSON.stringify(s),before);
 const reopened={...e,reopened:{...person,reason:'À vérifier'}},last={...e,before:5,actual:4,delta:-1,at:summer};
 const fresh={...e,partId:'p6',ref:'00020',kind:'new',before:0,actual:3,delta:3};
 const stopped={...s,status:'stopped',closed:{...person,reason:'Arrêt test'},entries:[reopened,last,fresh],remaining:[{...identity,partId:'pending',ref:'00021',stock:8}]};
 const b=read(ctx.buildInventoryWorkbook(XLSX,stopped,[],winter)),w=b.Sheets.Comptages,summary=b.Sheets['Synthèse'];
 assert.equal(summary.B3.v,'Arrêté incomplet');assert.equal(summary.B10.v,3);assert.equal(summary.B11.v,2);assert.equal(summary.B12.v,1);
 assert.equal(summary.B14.v,5);assert.equal(summary.B15.v,7);assert.equal(summary.B16.v,2);assert.equal(summary.B18.v,1);
 assert.equal(summary.B20.v,-2);assert.equal(summary.B21.v,3);assert.equal(summary.B22.v,1);
 assert.equal(w.G2.v,'Comptage — recomptage demandé');assert.equal(w.O2.v,'À vérifier');assert.equal(w.S2.v,winter);assert.equal(w.G5.v,'Non comptée');assert.equal(w.H5.v,8);assert.equal(w.I5,undefined);assert.equal(w.J5,undefined);assert.equal(w.H7.v,5);
 const opened={...stopped,status:'open',closed:null,remaining:[]},d=ctx.inventoryReportData(opened,[{...identity,id:'p1',stock:4},{...identity,id:'p6',stock:3},{...identity,id:'other',stock:9}]);
 assert.equal(d.pending.length,1);assert.equal(d.pending[0].stock,9);
});


test('catalogue constructeur : import de 2240 lignes, droits, réimportation, stock et inventaire intacts, migration',()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const M=require('./web/manufacturers.js'),{makeBackupStore,migrateFresh}=require('./backups.cjs');
 const db=openDb(':memory:'),dst=openDb(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'pieces-maker-'));
 try{
  const actor=createUser(db,{login:'maker-admin',name:'Admin test',role:'admin',password:'only-test-password-123'});
  const p=change(db,0,{type:'create',part:{...part,brand:'Fabricant test',purchase:12.5,location:'A01'}},actor).result;
  const inv=change(db,1,{type:'inventory-open',name:'Inventaire test'},actor).result.inventoryId,before=snapshot(db).state;
  const headers=['Référence','Désignation','Marque','Catégorie','Modèles documentés (à confirmer)','Vigilance / notes','Stock compté','Prix achat HTVA','Emplacement','Source principale (URL ou fichier)','Type de source','Type d’appareil'];
  const rows=[headers,...Array.from({length:2240},(_,i)=>['TEST-'+String(i).padStart(6,'0'),'Pièce test '+i,'Fabricant test','Joints','Modèle A; '.repeat(60),'Vigilance '.repeat(145),99,123,'Ne pas importer','Notice fictive p. 6','Notice test','Bois'])];
  const plan=M.planRows(rows);assert.deepEqual(plan.errors,[]);assert.equal(plan.entries.length,2240);assert.ok(plan.entries[0].model.length>250);assert.ok(plan.entries[0].notes.length>1000);
  assert.equal(Object.hasOwn(plan.entries[0],'stock'),false);assert.equal(plan.entries[0].family,'Bois');
  assert.throws(()=>change(db,2,{type:'manufacturer-import',entries:plan.entries},col),e=>e.status===403);
  const first=change(db,2,{type:'manufacturer-import',entries:plan.entries},actor);
  assert.deepEqual(first.result,{created:2240,updated:0,unchanged:0,total:2240});assert.deepEqual(first.state.parts,before.parts);assert.deepEqual(first.state.moves,before.moves);assert.deepEqual(first.state.inventories,before.inventories);
  assert.equal(M.search(first.state.manufacturers,'test-000000',true).matched,1);
  assert.throws(()=>change(db,3,{type:'manufacturer-import',entries:[plan.entries[0],plan.entries[0]]},actor));assert.equal(snapshot(db).revision,3);
  const again=change(db,3,{type:'manufacturer-import',entries:plan.entries},actor);assert.deepEqual(again.result,{created:0,updated:0,unchanged:2240,total:2240});
  const update=change(db,4,{type:'manufacturer-import',entries:[{...plan.entries[0],ref:'test-000000',name:'Pièce rectifiée',notes:''}]},actor);assert.equal(update.result.updated,1);assert.equal(update.state.manufacturers[0].notes,plan.entries[0].notes);
  const collision=change(db,5,{type:'manufacturer-import',entries:[{...plan.entries[0],brand:'Autre marque test'}]},actor);
  assert.equal(M.search(collision.state.manufacturers,'TEST-000000',true).matched,2);assert.equal(collision.state.parts.length,1);assert.equal(collision.state.parts[0].stock,5);assert.equal(collision.state.parts[0].purchase,12.5);
  const c=collision.state.manufacturers[0],created=change(db,6,{type:'inventory-create',inventoryId:inv,part:{ref:c.ref,name:c.name,brand:c.brand,model:c.model,notes:c.notes,category:c.category,stock:3,location:'B02'}},col);
  assert.equal(created.result.model,c.model);assert.equal(created.result.notes,c.notes);assert.equal(created.state.parts.length,2);assert.equal(created.state.inventories[0].entries.length,1);assert.equal(created.state.manufacturers.length,2241);
  const store=makeBackupStore(db,dir),saved=store.create('manual');migrateFresh(dst,store.checked(saved.name).file,saved.sha256);assert.deepEqual(snapshot(dst),snapshot(db));
 }finally{db.close();dst.close();fs.rmSync(dir,{recursive:true,force:true})}
});
test('catalogue constructeur : API authentifiée, polling allégé et permissions',async()=>{
 const db=openDb(':memory:'),pwd='only-test-password-123',origin='http://127.0.0.1:8080',server=makeServer(db,{origin,allowHttpLocal:true});
 const actor=createUser(db,{login:'maker-admin',name:'Admin test',role:'admin',password:pwd});
 createUser(db,{login:'maker-col',name:'Collègue test',role:'collaborator',password:pwd});
 const item={ref:'00012',brand:'Test',name:'Joint test',barcode:'0001234'};change(db,0,{type:'manufacturer-import',entries:[item]},actor);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 try{const post=(route,body,cookie='')=>fetch(base+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
  assert.equal((await fetch(base+'/api/manufacturers?q=00012&exact=1')).status,401);
  const login=await post('/api/login',{login:'maker-col',password:pwd});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0],get=route=>fetch(base+route,{headers:{Cookie:cookie}});
  const found=await(await get('/api/manufacturers?q=0001234&exact=1')).json();assert.equal(found.matched,1);assert.equal(found.items[0].ref,'00012');
  const st=await(await get('/api/stock')).json();assert.equal(st.state.manufacturers,undefined);assert.equal(st.state.parts.length,0);
  assert.equal((await post('/api/commands',{expectedRevision:1,command:{type:'manufacturer-import',entries:[item]}},cookie)).status,403);
  const added=await post('/api/commands',{expectedRevision:1,command:{type:'create',part:{ref:'00012',brand:'Test',name:'Joint test',stock:2}}},cookie);assert.equal(added.status,200);assert.equal((await added.json()).state.manufacturers,undefined);
  assert.equal(snapshot(db).state.manufacturers.length,1);assert.equal((await fetch(base+'/manufacturers.js')).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));db.close()}
});


test('état du stock : filtres, zéro et prix manquants, Excel et lecture seule',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),XLSX=require('./vendor/xlsx.full.min.js');
 const js=fs.readFileSync(path.join(__dirname,'web/app.js'),'utf8'),start=js.indexOf('/* STOCK_REPORT_MODEL_START'),end=js.indexOf('/* STOCK_REPORT_MODEL_END');
 const ctx=vm.createContext({});vm.runInContext(js.slice(start,end),ctx);
 const parts=[{id:'a',ref:'00012',name:'Sonde',brand:'RIKA',stock:3,min:1,location:'A',supplier:'X',purchase:12.34},{id:'b',ref:'B',name:'Joint',brand:'RIKA',stock:2,min:2,location:'',supplier:'X',purchase:null},{id:'c',ref:'C',name:'Pièce gratuite',brand:'MCZ',stock:1,min:0,location:'A',supplier:'Y',purchase:0},{id:'d',ref:'D',name:'Épuisée',brand:'MCZ',stock:0,min:1,location:'A',supplier:'Y',purchase:null}];
 const before=JSON.stringify(parts),r=ctx.stockReportData(parts,{scope:'positive'},true);
 assert.equal(r.rows.length,3);assert.equal(r.summary.units,6n);assert.equal(r.summary.cents,3702n);assert.equal(r.summary.missing,1);assert.equal(r.summary.missingUnits,2n);
 assert.equal(ctx.stockReportData(parts,{scope:'low'},true).rows.length,2);
 assert.equal(ctx.stockReportData(parts,{scope:'all',brand:'value:RIKA',location:'missing:',supplier:'value:X'},true).rows[0].ref,'B');
 assert.equal(ctx.stockReportData(parts,{scope:'out'},true).summary.missing,0);
 const no=ctx.stockReportData(parts,{scope:'all'},false);assert.equal(Object.hasOwn(no.rows[0],'price'),false);
 const wb=ctx.stockReportWorkbook(XLSX,r,{at:'19/12/2026 18:00',revision:42,label:'Test'});
 const read=XLSX.read(XLSX.write(wb,{bookType:'xlsx',type:'buffer'}),{type:'buffer'});
 const rows=XLSX.utils.sheet_to_json(read.Sheets['État du stock'],{header:1,defval:null});
 const known=rows.find(x=>x[1]==='00012'),unknown=rows.find(x=>x[1]==='B'),zero=rows.find(x=>x[1]==='C');
 assert.equal(known[7],12.34);assert.equal(known[8],37.02);assert.equal(unknown[7],null);assert.equal(unknown[8],null);assert.equal(zero[7],0);assert.equal(zero[8],0);
 assert.equal(read.Sheets['Synthèse'].B7.v,37.02);assert.equal(read.Sheets['Synthèse'].B8.v,1);
 const noBook=ctx.stockReportWorkbook(XLSX,no,{at:'Test',revision:42,label:'Test'});assert.equal(noBook.Sheets['État du stock'].H1,undefined);
 assert.equal(JSON.stringify(parts),before);
});
test('prix d’achat : droits HTTP, conservation après modification par collègue et refus de modification directe',async()=>{
 const db=openDb(':memory:'),pwd='test-stock-price-123',origin='http://127.0.0.1:8080';
 createUser(db,{login:'col-prix',name:'Collègue prix',role:'collaborator',password:pwd});
 createUser(db,{login:'admin-prix',name:'Admin prix',role:'admin',password:pwd});
 const id=change(db,0,{type:'create',part:{...part,purchase:25.13}},admin).result.id;
 const server=makeServer(db,{origin,allowHttpLocal:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const post=(route,body,cookie='')=>fetch(base+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
 const login=async name=>(await post('/api/login',{login:name,password:pwd})).headers.get('set-cookie').split(';')[0];
 try{
  const c=await login('col-prix'),a=await login('admin-prix');
  const get=async cookie=>(await (await fetch(base+'/api/stock',{headers:{Cookie:cookie}})).json()).state.parts[0];
  assert.equal((await get(c)).purchase,null);assert.equal((await get(a)).purchase,25.13);
  const edit=await post('/api/commands',{expectedRevision:1,command:{type:'edit',partId:id,part:{notes:'Modifié par un collègue',purchase:null}}},c);
  assert.equal(edit.status,200);const answer=await edit.json();assert.equal(answer.result.purchase,null);assert.equal(answer.state.parts[0].purchase,null);
  assert.equal(snapshot(db).state.parts[0].purchase,25.13);assert.equal(snapshot(db).state.parts[0].stock,5);assert.equal(snapshot(db).state.moves.length,1);
  const bad=await post('/api/commands',{expectedRevision:2,command:{type:'edit',partId:id,part:{purchase:1}}},c);assert.equal(bad.status,403);
  const badImport=await post('/api/commands',{expectedRevision:2,command:{type:'import',parts:[{...part,ref:'P002',barcode:'000124',purchase:1}]}},c);assert.equal(badImport.status,403);
  assert.equal(snapshot(db).revision,2);assert.equal((await get(a)).purchase,25.13);
 }finally{await new Promise(resolve=>server.close(resolve));db.close()}
});


test('emplacements v2.10 : réception atomique, droits, transfert confirmé et préservation du stock',()=>{
 const db=openDb(':memory:');try{
 const c=change(db,0,{type:'create',part:{...part,stock:0}},col),id=c.result.id;
 assert.throws(()=>change(db,1,{type:'location-create',location:'A-01-01'},col),e=>e.status===403);
 change(db,1,{type:'location-create',location:'A-01-01'},admin);
 change(db,2,{type:'location-create',location:'A-01-02'},admin);
 assert.throws(()=>change(db,3,{type:'location-create',location:'A-01-01'},admin),/existe/);
 assert.throws(()=>change(db,3,{type:'move',partId:id,delta:4,location:'B-01-01',expectedLocation:''},col),/non créé/);
 assert.equal(snapshot(db).revision,3);
 change(db,3,{type:'move',partId:id,delta:4,location:'A-01-01',expectedLocation:''},col);
 const before=snapshot(db);assert.equal(before.state.parts[0].location,'A-01-01');assert.equal(before.state.parts[0].stock,4);
 assert.throws(()=>change(db,4,{type:'move',partId:id,delta:1,location:'A-01-02',expectedLocation:'A-01-01'},col),/déjà en stock/);
 assert.throws(()=>change(db,4,{type:'location-assign',partId:id,location:'A-01-02',expectedLocation:'A-01-01'},col),/Confirmez/);
 assert.deepEqual(snapshot(db),before);
 change(db,4,{type:'location-assign',partId:id,location:'A-01-02',expectedLocation:'A-01-01',confirmTransfer:true},col);
 const after=snapshot(db);assert.equal(after.state.parts[0].stock,4);assert.equal(after.state.parts[0].location,'A-01-02');
 assert.deepEqual(after.state.moves,before.state.moves);
 assert.equal(after.state.locationHistory.length,2);assert.equal(after.state.locationHistory[1].actorName,col.name);
 assert.throws(()=>change(db,4,{type:'move',partId:id,delta:1},col),e=>e.status===409);
 }finally{db.close()}
});
