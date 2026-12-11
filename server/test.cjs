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
