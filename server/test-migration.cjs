'use strict';
// Run in an isolated disposable Docker container, never in the application container.
// A trusted, previously verified backup is read on stdin. All files remain in /tmp.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {openDb,snapshot,makeServer}=require('./app.cjs');
const {migrateFresh,verifyDb}=require('./backups.cjs');
(async()=>{
 const digest=process.argv[2];
 if(!/^[a-f0-9]{64}$/.test(digest||''))throw Error('Empreinte source requise.');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pieces-migration-real-'));
 let db,src,server;
 try{
  const file=path.join(dir,'source.sqlite'),target=path.join(dir,'new-stock.sqlite');
  fs.writeFileSync(file,fs.readFileSync(0),{mode:0o600,flag:'wx'});
  db=openDb(target);
  const result=migrateFresh(db,file,digest);
  db.close();db=openDb(target);
  src=new DatabaseSync(file,{readOnly:true});verifyDb(src);
  assert.deepEqual(snapshot(db),snapshot(src));
  assert.deepEqual(db.prepare('SELECT * FROM users ORDER BY id').all(),src.prepare('SELECT * FROM users ORDER BY id').all());
  assert.deepEqual(db.prepare('SELECT * FROM audit ORDER BY seq').all(),src.prepare('SELECT * FROM audit ORDER BY seq').all());
  assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n,0);
  assert.throws(()=>migrateFresh(db,file,digest),e=>e.status===409);
  assert.deepEqual(snapshot(db),snapshot(src));
  const origin='http://127.0.0.1:8080';server=makeServer(db,{origin,allowHttpLocal:true});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(base+'/api/health')).status,200);
  assert.equal((await fetch(base+'/api/stock')).status,401);
  assert.equal((await fetch(base+'/')).status,200);
  console.log(JSON.stringify({references:result.parts,pieces:snapshot(db).state.parts.reduce((n,p)=>n+p.stock,0),mouvements:result.moves,comptes:result.users,sessions:0}));
  console.log('MIGRATION ISOLEE OK');
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  if(db)db.close();if(src)src.close();
  fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error('Migration isolée échouée : '+e.message);process.exitCode=1});
