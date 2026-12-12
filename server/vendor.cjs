'use strict';
// Four exact browser libraries, prepared once on an authorized build host.
// Never execute npm lifecycle scripts. No dependencies are installed in the running API.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),vm=require('node:vm'),{spawnSync}=require('node:child_process');
const dest=path.join(__dirname,'vendor');
const specs=[
 {name:'qrcode-generator',version:'1.4.4',spec:'1.4.4',file:'qrcode.js',out:'qrcode.js'},
 {name:'html5-qrcode',version:'2.3.8',spec:'2.3.8',file:'html5-qrcode.min.js',out:'html5-qrcode.min.js'},
 {name:'jsqr',version:'1.4.0',spec:'1.4.0',file:'dist/jsQR.js',out:'jsQR.js'},
 {name:'xlsx',version:'0.20.3',spec:'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz',file:'dist/xlsx.full.min.js',out:'xlsx.full.min.js'}
];
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
function check(dir=dest){
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
 if(manifest.format!==1||!Array.isArray(manifest.assets)||manifest.assets.length!==specs.length)throw Error('Manifeste bibliothèques incompatible.');
 for(const s of specs){
  const r=manifest.assets.find(x=>x.name===s.name);
  if(!r||r.version!==s.version||r.file!==s.out||r.spec!==s.spec)throw Error('Version incorrecte : '+s.name);
  const f=path.join(dir,s.out),st=fs.lstatSync(f);
  if(!st.isFile()||st.size<1024||st.size>8*1024*1024)throw Error('Fichier invalide : '+s.out);
  const b=fs.readFileSync(f);if(digest(b)!==r.sha256)throw Error('Empreinte invalide : '+s.out);
  new vm.Script(b.toString('utf8'),{filename:s.out});
 }
 for(const [name,sha] of [['notices.txt',manifest.noticesSha256],['package-lock.json',manifest.lockSha256]])if(digest(fs.readFileSync(path.join(dir,name)))!==sha)throw Error('Empreinte invalide : '+name);
 console.log('BIBLIOTHEQUES LOCALES VERIFIEES');
 return manifest;
}
function prepare(){
 if(fs.existsSync(dest)){check();return}
 const work=fs.mkdtempSync(path.join(os.tmpdir(),'pieces-vendor-')),staging=fs.mkdtempSync(path.join(__dirname,'.vendor-'));
 try{
  fs.writeFileSync(path.join(work,'package.json'),JSON.stringify({name:'pieces-stock-vendor',version:'1.0.0',private:true,dependencies:Object.fromEntries(specs.map(s=>[s.name,s.spec]))},null,2));
  const result=spawnSync('npm',['install','--ignore-scripts','--no-audit','--no-fund','--save-exact','--registry=https://registry.npmjs.org/'],{cwd:work,stdio:'inherit',timeout:240000,env:{...process.env,npm_config_cache:path.join(work,'npm-cache')}});
  if(result.status!==0)throw Error('Téléchargement des bibliothèques échoué.');
  const assets=[],notices=['Pièces Stock — bibliothèques tierces, versions figées.','Les fichiers distribués restent inchangés. Les notices intégrées sont conservées.'];
  for(const s of specs){
   const root=path.join(work,'node_modules',s.name),meta=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
   if(meta.version!==s.version)throw Error('Version inattendue : '+s.name);
   const from=path.join(root,s.file),st=fs.lstatSync(from);
   if(!st.isFile()||st.size<1024||st.size>8*1024*1024)throw Error('Distribution navigateur invalide : '+s.name);
   const content=fs.readFileSync(from);new vm.Script(content.toString('utf8'),{filename:s.out});
   fs.writeFileSync(path.join(staging,s.out),content);
   assets.push({name:s.name,version:s.version,spec:s.spec,file:s.out,sha256:digest(content)});
   notices.push('\n=== '+s.name+' '+s.version+' | '+(meta.license||'Voir notices')+' ===\nSource : '+s.spec);
   const files=fs.readdirSync(root).filter(n=>/^(licen[cs]e|notice|copying|third.party)/i.test(n)&&fs.statSync(path.join(root,n)).isFile());
   if(!files.some(n=>/^(licen[cs]e|copying)/i.test(n))){
    // The published qrcode-generator 1.4.4 npm tarball omits LICENSE.
    // Preserve the author's original MIT text, verified in the upstream repository.
    if(s.name!=='qrcode-generator'||s.version!=='1.4.4'||meta.license!=='MIT'||!content.subarray(0,4096).toString('utf8').includes('Kazuhiko Arase')||!content.subarray(0,4096).toString('utf8').includes('MIT'))throw Error('Licence introuvable : '+s.name);
    notices.push('\n--- Licence officielle : https://github.com/kazuhikoarase/qrcode-generator/blob/master/LICENSE (blob 150770c0fc2994865ccdbef6662735cc083e780d) ---\n'+"MIT License\n\nCopyright (c) 2009 Kazuhiko Arase\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n");
   }
   for(const f of files)notices.push('\n--- '+f+' ---\n'+fs.readFileSync(path.join(root,f),'utf8'));
   // html5-qrcode may bundle decoder dependencies; include their available notices.
   if(s.name==='html5-qrcode')for(const dep of ['@zxing/library','@zxing/text-encoding','ts-custom-error']){
    const d=path.join(work,'node_modules',dep);if(!fs.existsSync(d))continue;
    for(const f of fs.readdirSync(d).filter(n=>/^(licen[cs]e|notice|copying)/i.test(n)&&fs.statSync(path.join(d,n)).isFile()))notices.push('\n--- '+dep+' '+f+' ---\n'+fs.readFileSync(path.join(d,f),'utf8'));
   }
  }
  const lock=fs.readFileSync(path.join(work,'package-lock.json')),notice=Buffer.from(notices.join('\n')+'\n');
  fs.writeFileSync(path.join(staging,'package-lock.json'),lock);fs.writeFileSync(path.join(staging,'notices.txt'),notice);
  fs.writeFileSync(path.join(staging,'manifest.json'),JSON.stringify({format:1,assets,lockSha256:digest(lock),noticesSha256:digest(notice)},null,2)+'\n');
  check(staging);fs.renameSync(staging,dest);
  for(const a of assets)console.log(a.file+' '+a.sha256);
 }finally{fs.rmSync(work,{recursive:true,force:true});fs.rmSync(staging,{recursive:true,force:true})}
}
if(require.main===module){
 try{if(process.argv[2]==='prepare')prepare();else if(process.argv[2]==='verify')check();else throw Error('Usage : node server/vendor.cjs prepare | verify')}
 catch(e){console.error(e.message);process.exitCode=1}
}
module.exports={check,specs};
