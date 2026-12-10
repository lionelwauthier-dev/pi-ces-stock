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
