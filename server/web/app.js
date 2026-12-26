
'use strict';
const Orders=globalThis.PiecesOrders;
const Makers=globalThis.PiecesManufacturers;
const $=id=>document.getElementById(id); const blank=()=>({version:1,parts:[],moves:[]}); let db=blank(), persistent=false, editing=null, moveId=null, direction=1, foundId=null, scanMode='lookup', scanning=false, scanSession=0, scanner=null, stream=null, animation=0, toastTimer, scannerLoading=null;
const norm=s=>String(s??'').trim().toLocaleLowerCase('fr'); const id=()=>globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+Math.random().toString(36).slice(2); const day=()=>{let d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}; const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let photoDraft='',photoToken=0,photoBusy=false;
const validPhoto=p=>typeof p==='string'&&p.length<=90000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(p);
function setImage(element,src){const ok=validPhoto(src);element.hidden=!ok;if(ok)element.src=src;else element.removeAttribute('src')}
function refreshPhoto(){setImage($('partPhotoPreview'),photoDraft);$('removePartPhoto').hidden=!photoDraft&&!photoBusy;$('savePart').disabled=photoBusy}
function photoMessage(s){$('photoStatus').textContent=s}
async function compressPhoto(file){
 if(!file||file.size>25*1024*1024)throw Error('Choisissez une image de moins de 25 Mo.');
 const url=URL.createObjectURL(file);
 try{
 const img=await new Promise((resolve,reject)=>{let x=new Image();x.onload=()=>resolve(x);x.onerror=()=>reject(Error('Photo illisible. Essayez une image JPEG ou PNG.'));x.src=url});
 if(!img.naturalWidth||!img.naturalHeight)throw Error('Image vide.');
 let canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)throw Error('Compression indisponible.');
 let edge=480;
 while(edge>=160){let scale=Math.min(1,edge/Math.max(img.naturalWidth,img.naturalHeight));canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);for(let q of [.72,.55,.4]){let out=canvas.toDataURL('image/jpeg',q);if(validPhoto(out))return out}edge=Math.floor(edge*.75)}
 throw Error('Photo trop volumineuse après compression.');
 }finally{URL.revokeObjectURL(url)}
}
$('takePartPhoto').onclick=()=>$('partPhotoCamera').click();
$('choosePartPhoto').onclick=()=>$('partPhotoFile').click();
$('removePartPhoto').onclick=()=>{photoToken++;photoBusy=false;photoDraft='';photoMessage('Photo retirée. Enregistrez la fiche pour confirmer.');refreshPhoto()};
for(const k of ['partPhotoCamera','partPhotoFile'])$(k).onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;const token=++photoToken;photoBusy=true;refreshPhoto();photoMessage('Compression de la photo…');try{const p=await compressPhoto(f);if(token!==photoToken||!$('partDialog').open)return;photoDraft=p;photoMessage('Photo prête. Enregistrez la fiche.')}catch(err){if(token===photoToken&&$('partDialog').open)photoMessage(err.message)}finally{if(token===photoToken){photoBusy=false;refreshPhoto()}}};
function createdDate(m){let d=new Date(m.created);return Number.isNaN(d.getTime())?'':d.toLocaleDateString('fr-BE',{day:'2-digit',month:'2-digit',year:'numeric'})}
function createdTime(m){let d=new Date(m.created);return Number.isNaN(d.getTime())?'':d.toLocaleTimeString('fr-BE',{hour:'2-digit',minute:'2-digit',hour12:false})}
function movementStamp(m){const date=m.date.split('-').reverse().join('/'),recorded=createdDate(m),time=createdTime(m);return !time?date:recorded===date?date+' à '+time:date+' (saisi le '+recorded+' à '+time+')'}
function supplierLabel(p){return p.supplier.trim()||'Fournisseur non renseigné'}
function supplierCompare(a,b){return supplierLabel(a).localeCompare(supplierLabel(b),'fr',{sensitivity:'base'})||a.name.localeCompare(b.name,'fr')}
function validate(d){if(!d||d.version!==1||!Array.isArray(d.parts)||!Array.isArray(d.moves)||d.inventories!==undefined&&(!Array.isArray(d.inventories)||d.inventories.some(s=>!s||typeof s.id!=='string'||!Array.isArray(s.entries)||!Array.isArray(s.remaining)||!['open','completed','stopped'].includes(s.status))))throw Error('Format de sauvegarde non reconnu.');let ids=new Set(),codes=new Set(),moveIds=new Set(),balance=new Map();for(let p of d.parts){if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id)||typeof p.ref!=='string'||!p.ref.trim()||typeof p.name!=='string'||!p.name.trim()||!Number.isSafeInteger(p.stock)||p.stock<0||!Number.isSafeInteger(p.min)||p.min<0||!['barcode','brand','model','category','location','supplier','notes'].every(k=>typeof p[k]==='string')||!(p.purchase===null||(typeof p.purchase==='number'&&Number.isFinite(p.purchase)&&p.purchase>=0)))throw Error('Une fiche est invalide.');if(!Orders.validTarget(p.target,p.min))throw Error('Stock cible invalide.');if(p.photo!==undefined&&p.photo!==''&&!validPhoto(p.photo))throw Error('Photo de sauvegarde invalide.');ids.add(p.id);balance.set(p.id,0);for(let c of new Set([norm(p.ref),norm(p.barcode)].filter(Boolean))){if(codes.has(c))throw Error('Références ou codes en double.');codes.add(c)}}for(let m of d.moves){if(!m||typeof m.id!=='string'||moveIds.has(m.id)||typeof m.partId!=='string'||!Number.isSafeInteger(m.delta)||m.delta===0||!['ref','name','date','who','note','created'].every(k=>typeof m[k]==='string')||!/^\d{4}-\d{2}-\d{2}$/.test(m.date))throw Error('Historique invalide.');moveIds.add(m.id);if(balance.has(m.partId))balance.set(m.partId,balance.get(m.partId)+m.delta)}for(let p of d.parts)if(balance.get(p.id)!==p.stock)throw Error('Le stock ne correspond pas à son historique.');return d}

let account=null,revision=null,writing=false,refreshing=false,needsRefresh=false,authEpoch=0,usersCache=[],editingUser=null,loadingUsers=false,backupCache=[],restoreSelection=null,loadingBackups=false;
function showConnection(message,bad=false){
 $('syncStatus').textContent=message;
 $('storagewarning').hidden=!bad;if(bad)$('storagewarning').textContent=message;
}
async function requestApi(route,body){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),route.startsWith('backups')?120000:20000);
 try{
  const resp=await fetch('/api/'+route,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',signal:ctrl.signal,headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let data;try{data=await resp.json()}catch{const e=Error('Réponse serveur illisible.');e.status=resp.status;throw e}
  if(!resp.ok){const e=Error(data.error||'Erreur du serveur.');e.status=resp.status;throw e}return data;
 }finally{clearTimeout(timer)}
}
function openDialogs(){return !!document.querySelector('dialog[open]')}
function adoptStock(data){
 if(!Number.isSafeInteger(data.revision)||data.revision<0)throw Error('Version de stock invalide.');
 const next=validate(data.state);revision=data.revision;db=next;persistent=true;needsRefresh=false;render();
 showConnection('Synchronisé à '+new Date().toLocaleTimeString('fr-BE',{hour:'2-digit',minute:'2-digit',second:'2-digit'}));
}
function lockApp(message='Connectez-vous.'){
 authEpoch++;account=null;revision=null;db=blank();persistent=false;needsRefresh=false;writing=false;refreshing=false;
 void stopScan();document.querySelectorAll('dialog[open]').forEach(x=>x.close());inventorySeen=new Map();sharedCountSession=null;sharedPartSession=null;clearSharedInventoryUI();photoDraft='';photoToken++;photoBusy=false;
 $('partForm').reset();$('movementForm').reset();$('inventoryCountForm').reset();setImage($('partPhotoPreview'),'');setImage($('foundPhoto'),'');setImage($('inventoryPhoto'),'');
 $('localBackupStatus').textContent='';$('nasBackupStatus').textContent='';$('restoreBackupForm').reset();backupCache=[];restoreSelection=null;loadingBackups=false;$('backupList').replaceChildren();$('backupStatus').textContent='';
 resetLocationsUI();$('userForm').reset();$('ownPasswordForm').reset();usersCache=[];editingUser=null;loadingUsers=false;$('usersList').replaceChildren();$('usersTab').hidden=true;$('usersStatus').textContent='';setTab('stock');
 $('appHeader').hidden=true;$('appMain').hidden=true;$('loginScreen').hidden=false;$('loginPassword').value='';$('loginError').textContent=message;$('loginButton').disabled=false;
 render();
}
async function connectAccount(user){
 if(!user||!['admin','collaborator'].includes(user.role)||!user.id)throw Error('Compte invalide.');
 const stock=await requestApi('stock');account=user;adoptStock(stock);
 $('accountName').textContent=user.name+' · '+(user.role==='admin'?'Administrateur':'Collaborateur');
 $('usersTab').hidden=user.role!=='admin';$('adminTools').hidden=user.role!=='admin';$('loginScreen').hidden=true;$('appHeader').hidden=false;$('appMain').hidden=false;
}
async function refreshShared(){
 if(!account||writing||refreshing||openDialogs()||document.hidden)return;
 const epoch=authEpoch;refreshing=true;
 try{const data=await requestApi('stock');if(epoch!==authEpoch||!account||writing||openDialogs())return;adoptStock(data)}
 catch(e){if(epoch!==authEpoch)return;if(e.status===401){lockApp('Session expirée. Reconnectez-vous.');return}persistent=false;needsRefresh=true;showConnection('Connexion indisponible. Fermez les fenêtres puis actualisez.',true)}
 finally{if(epoch===authEpoch)refreshing=false}
}
async function sendCommand(command){
 if(!account||!persistent||needsRefresh||revision===null)throw Error('Stock non synchronisé. Fermez les fenêtres puis actualisez.');
 if(writing||refreshing)throw Error('Synchronisation en cours. Réessayez.');
 const epoch=authEpoch;writing=true;showConnection('Enregistrement sur le serveur…');
 try{
  const result=await requestApi('commands',{expectedRevision:revision,command});
  if(epoch!==authEpoch)throw Error('Session modifiée.');
  adoptStock(result);return result.result;
 }catch(e){
  if(e.status===401){lockApp('Session expirée. Reconnectez-vous.');throw Error('Session expirée.')}
  if(e.status===409||!e.status||e.status>=500||e.status===200){persistent=false;needsRefresh=true;showConnection('Actualisation nécessaire avant toute nouvelle opération.',true);{const err=Error(e.status===409?e.message+' Fermez les fenêtres puis actualisez.':'Enregistrement non confirmé. Fermez la fenêtre, actualisez et vérifiez le stock avant de recommencer.');err.status=e.status;throw err}}
  showConnection('Opération refusée : '+e.message);throw e;
 }finally{writing=false}
}
document.addEventListener('click',e=>{if(writing){e.preventDefault();e.stopImmediatePropagation()}},true);
document.addEventListener('cancel',e=>{if(writing)e.preventDefault()},true);
$('loginForm').addEventListener('submit',async e=>{
 e.preventDefault();if($('loginButton').disabled)return;$('loginButton').disabled=true;$('loginError').textContent='Connexion…';
 try{const res=await requestApi('login',{login:$('loginName').value.trim(),password:$('loginPassword').value});$('loginPassword').value='';await connectAccount(res.user)}
 catch(err){lockApp(err.message||'Connexion impossible.')}
 finally{$('loginButton').disabled=false}
});
$('refreshStock').onclick=refreshShared;
$('logoutButton').onclick=async()=>{if(writing||refreshing||openDialogs())return;try{await requestApi('logout',{});lockApp('Vous êtes déconnecté.')}catch(e){if(e.status===401)lockApp('Vous êtes déconnecté.');else showConnection('Déconnexion non confirmée. Réessayez.',true)}};
async function bootShared(){
 $('loginButton').disabled=true;
 try{const res=await requestApi('me');await connectAccount(res.user)}
 catch(e){lockApp(e.status===401?'Connectez-vous.':'Serveur inaccessible. Vérifiez la connexion.')}
 finally{$('loginButton').disabled=false}
}
setInterval(refreshShared,5000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshShared()});
function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,2900)}
function setTab(tab){if(tab==='users'&&account?.role!=='admin')tab='stock';for(let t of ['stock','sharedInventory','locations','history','settings','users'])$(t).hidden=t!==tab;document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));render();if(tab==='users')void loadUsers();if(tab==='settings'&&account?.role==='admin')void loadBackups()}
function render(){ renderSharedInventory();renderLocations();$('kParts').textContent=db.parts.length;$('kUnits').textContent=db.parts.reduce((n,p)=>n+p.stock,0);$('kLow').textContent=db.parts.filter(p=>p.stock<=p.min).length;let q=norm($('search').value),f=$('filter').value;$('orderTools').hidden=f!=='low';let arr=db.parts.filter(p=>(!q||norm([p.ref,p.barcode,p.name,p.brand,p.model,p.category,p.location,p.supplier].join(' ')).includes(q))&&(f==='all'||(f==='low'&&p.stock<=p.min)||(f==='out'&&p.stock===0))).sort(f==='low'?supplierCompare:(a,b)=>a.name.localeCompare(b.name,'fr'));$('parts').innerHTML=arr.length?arr.map((p,i)=>`${f==='low'&&(i===0||norm(supplierLabel(p))!==norm(supplierLabel(arr[i-1])))?`<div class="supplier-heading">${esc(supplierLabel(p))}</div>`:''}<div class="part">${validPhoto(p.photo)?`<img class="photo-thumb" src="${esc(p.photo)}" alt="">`:''}<div class="partinfo"><div class="partname">${esc(p.name)}</div><div class="sub">${esc([p.ref,p.brand,p.model].filter(Boolean).join(' · '))}</div><div class="sub">${esc([p.location,p.supplier].filter(Boolean).join(' · '))}</div>${p.stock<=p.min?`<span class="tag">${p.stock===0?'Épuisé':'À commander'}</span>`:''}</div><div class="qty ${p.stock<=p.min?'low':''}">${p.stock}<small>en stock</small></div><div class="actions"><button data-action="in" data-id="${esc(p.id)}" aria-label="Entrée ${esc(p.name)}">+ Entrée</button><button data-action="out" data-id="${esc(p.id)}" ${p.stock===0?'disabled':''}>− Sortie</button><button class="outline" data-action="edit" data-id="${esc(p.id)}">Fiche</button><button class="outline" data-action="label" data-id="${esc(p.id)}">Étiquette QR</button><button class="outline" data-action="location" data-id="${esc(p.id)}">Ranger / déplacer</button></div></div>`).join(''):`<div class="empty"><h2>${db.parts.length?'Aucun résultat':'Votre stock est vide'}</h2><p>${db.parts.length?'Modifiez la recherche ou le filtre.':'Ajoutez votre première pièce ou scannez son code-barres.'}</p>${db.parts.length?'':'<button class="primary" data-action="new">+ Ajouter une pièce</button>'}</div>`;let h=norm($('histSearch').value);let moves=db.moves.filter(m=>!h||norm([m.ref,m.name,m.who,m.note,m.date,m.actorName].join(' ')).includes(h)).slice().sort((a,b)=>b.created.localeCompare(a.created));$('movements').innerHTML=moves.length?moves.map(m=>`<div class="mov"><div class="partinfo"><div class="partname">${esc(m.name)}</div><div class="sub">${esc([movementStamp(m),m.ref,m.actorName,m.who].filter(Boolean).join(' · '))}</div>${m.note?`<div class="sub">${esc(m.note)}</div>`:''}</div><div class="movnum ${m.delta>0?'positive':'negative'}">${m.delta>0?'+':''}${m.delta}</div></div>`).join(''):'<div class="empty">Aucun mouvement enregistré.</div>'}
function openPart(pid=null,code='',fromInventory=false){inventoryPartDraft=!!fromInventory;sharedPartSession=fromInventory==='shared'?getActiveInventory()?.id??null:null;editing=pid;let p=db.parts.find(x=>x.id===pid);$('partForm').reset();photoToken++;photoBusy=false;photoDraft=validPhoto(p?.photo)?p.photo:'';photoMessage('Une photo compressée sera conservée sur le serveur après enregistrement.');refreshPhoto();$('partTitle').textContent=p?'Modifier la pièce':inventoryPartDraft?'Inventaire — nouvelle pièce':'Nouvelle pièce';$('inventoryPartHint').hidden=!inventoryPartDraft;$('initialLabel').textContent=inventoryPartDraft?'Quantité comptée *':'Stock initial';$('initial').required=inventoryPartDraft;$('savePart').textContent=inventoryPartDraft?'Enregistrer et suivante':'Enregistrer';$('partError').textContent='';$('initialWrap').hidden=!!p;$('purchaseWrap').hidden=account?.role!=='admin';$('purchase').disabled=account?.role!=='admin';$('deletePart').hidden=!p||account?.role!=='admin';for(let k of ['ref','barcode','name','brand','model','category','location','supplier','purchase','min','target','notes'])if(p)$(k).value=p[k]??'';if(!p&&code)$('barcode').value=code;if(inventoryPartDraft&&!p){$('ref').value=nextInventoryRef(db.parts,db.moves);$('initial').value=''}resetMakerPart(!!p);$('location').readOnly=!!p;$('partLocationScan').hidden=!!p;$('partLocationHint').hidden=!p;$('partDialog').showModal()}
function makeMove(p,delta,dt,who,note){return {id:id(),partId:p.id,ref:p.ref,name:p.name,delta,date:dt,who,note,created:new Date().toISOString()}}
$('partForm').addEventListener('submit',async e=>{e.preventDefault();if(writing)return;try{let old=db.parts.find(p=>p.id===editing);if(photoBusy)throw Error('Attendez la fin de la compression de la photo.');let p={id:old?.id??id()};p.photo=photoDraft;for(let k of ['ref','barcode','name','brand','model','category','location','supplier','notes'])p[k]=$(k).value.trim();if(!p.ref||!p.name)throw Error('La référence et la désignation sont obligatoires.');if(isInternalQR(p.ref)||isInternalQR(p.barcode))throw Error('Ce préfixe est réservé aux étiquettes QR de l’application.');if(account?.role==='admin')p.purchase=$('purchase').value===''?null:Number($('purchase').value);p.min=Number($('min').value||0);p.target=$('target').value.trim()===''?null:Number($('target').value);if(!Orders.validTarget(p.target,p.min))throw Error('Le stock cible doit être supérieur au seuil.');if(inventoryPartDraft&&!persistent)throw Error('Connexion au serveur indisponible : inventaire annulé.');p.stock=old?.stock??(inventoryPartDraft?inventoryQuantity($('initial').value):Number($('initial').value||0));if(!Number.isSafeInteger(p.min)||p.min<0||!Number.isSafeInteger(p.stock)||p.stock<0)throw Error('Quantité invalide.');let keys=[norm(p.ref),norm(p.barcode)].filter(Boolean);if(db.parts.some(x=>x.id!==p.id&&[norm(x.ref),norm(x.barcode)].filter(Boolean).some(k=>keys.includes(k))))throw Error('Cette référence ou ce code existe déjà.');const {id:partId,stock,...fields}=p;const sid=sharedPartSession;if(sid&&getActiveInventory()?.id!==sid)throw Error('Inventaire fermé. Revenez à l’onglet Inventaire.');const saved=await sendCommand(old?{type:'edit',partId:old.id,part:fields}:sid?{type:'inventory-create',inventoryId:sid,part:{...fields,stock}}:{type:'create',part:{...fields,stock}});p=saved;const inv=inventoryPartDraft;inventoryPartDraft=false;sharedPartSession=null;$('partDialog').close();if(sid){sharedMessage('Nouvelle référence comptée : '+p.ref,true);openScan('sharedInventory')}else if(inv&&$('inventoryDialog').open){recordInventory(p,'new');openScan('inventory')}else toast(old?'Fiche modifiée':'Pièce enregistrée')}catch(err){$('partError').textContent=err.message}});
$('deletePart').onclick=async()=>{if(writing||account?.role!=='admin')return;let p=db.parts.find(p=>p.id===editing);if(!p)return;if(p.stock!==0){$('partError').textContent='Le stock doit être à zéro avant suppression.';return}if(!confirm('Supprimer cette fiche ? Son historique sera conservé.'))return;try{await sendCommand({type:'delete',partId:p.id});$('partDialog').close();toast('Fiche supprimée')}catch(e){$('partError').textContent=e.message}};
function openMove(pid,dir){let p=db.parts.find(x=>x.id===pid);if(!p)return;moveId=pid;direction=dir;$('movementForm').reset();$('movementTitle').textContent=dir===1?'Entrée de stock':'Sortie de stock';$('movementPart').textContent=`${p.name} · ${p.stock} en stock`;$('moveQty').value=1;$('moveQty').max=dir===-1?p.stock:1000000000;$('movementError').classList.remove('success');$('movementError').textContent='';$('moveRefresh').hidden=true;$('moveValidate').disabled=false;prepareMoveLocation(p,dir);$('movementDialog').showModal()}
$('movementForm').addEventListener('submit',async e=>{e.preventDefault();if(writing)return;try{let p=db.parts.find(x=>x.id===moveId),qty=Number($('moveQty').value);if(!p||!Number.isSafeInteger(qty)||qty<1)throw Error('Quantité invalide.');let delta=direction*qty,stock=p.stock+delta;if(stock<0)throw Error('Stock insuffisant.');if(!Number.isSafeInteger(stock))throw Error('Quantité trop grande.');await sendCommand({type:'move',partId:p.id,delta,who:$('moveWho').value.trim(),note:$('moveNote').value.trim(),...moveLocationFields(p,delta)});$('movementDialog').close();toast('Mouvement enregistré')}catch(err){if(!account)return;$('movementError').classList.remove('success');$('movementError').textContent=err.message;if(err.status===409){$('movementError').textContent='Le stock a changé ou la quantité disponible est insuffisante. Actualisez le stock, vérifiez votre quantité, puis validez à nouveau.';$('moveRefresh').hidden=false;$('moveValidate').disabled=true}}});
$('moveRefresh').onclick=async()=>{
 if(!account||writing||refreshing)return;
 $('movementError').classList.remove('success');
 const epoch=authEpoch;writing=true;
 try{
  const data=await requestApi('stock');if(epoch!==authEpoch)return;
  adoptStock(data);const p=db.parts.find(x=>x.id===moveId);
  if(!p){$('movementError').textContent='La fiche a été supprimée. Fermez cette fenêtre.';$('moveRefresh').hidden=true;return}
  $('movementPart').textContent=p.name+' · '+p.stock+' en stock';
  $('moveQty').max=direction===-1?p.stock:1000000000;prepareMoveLocation(p,direction);
  $('moveRefresh').hidden=true;$('moveValidate').disabled=false;
  const insufficient=direction===-1&&Number($('moveQty').value)>p.stock;
  $('movementError').classList.toggle('success',!insufficient);
  $('movementError').textContent=insufficient?'Quantité insuffisante : réduisez la quantité avant de valider.':'Stock actualisé. Vérifiez votre quantité puis validez si vous souhaitez maintenir le mouvement.';
 }catch(e){if(epoch!==authEpoch)return;if(e.status===401)lockApp('Session expirée.');else $('movementError').textContent='Actualisation impossible. Réessayez.'}
 finally{if(epoch===authEpoch)writing=false}
};
$('parts').onclick=e=>{let b=e.target.closest('button[data-action]');if(!b)return;let a=b.dataset.action;if(a==='new')openPart();if(a==='edit')openPart(b.dataset.id);if(a==='label')openLabel(b.dataset.id);if(a==='location')openLocationAssign(b.dataset.id);if(a==='in')openMove(b.dataset.id,1);if(a==='out')openMove(b.dataset.id,-1)};document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());$('add').onclick=()=>openPart();for(let k of ['search','histSearch'])$(k).oninput=render;$('filter').onchange=render;
function download(name,data,type){let url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
$('backup').onclick=async()=>{if(account?.role!=='admin')return;try{const data=await requestApi('backup');download('pieces-stock-'+day()+'.json',JSON.stringify(data,null,2),'application/json')}catch(e){if(e.status===401)lockApp('Session expirée.');else alert('Export impossible : '+e.message)}};
function cell(x){let s=String(x??'');if(/^[=+\-@\t\r\n]/.test(s)&&typeof x!=='number')s="'"+s;return '"'+s.replaceAll('"','""')+'"'}function csv(name,rows){download(name,'\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n'),'text/csv;charset=utf-8')}
$('exportStock').onclick=()=>csv(`stock-${day()}.csv`,[['Référence','Code-barres','Désignation','Marque','Modèles compatibles','Catégorie','Emplacement','Fournisseur','Prix achat HTVA','Stock','Seuil','Stock cible','À commander','Notes'],...db.parts.map(p=>[p.ref,p.barcode,p.name,p.brand,p.model,p.category,p.location,p.supplier,p.purchase===null?'':p.purchase.toFixed(2).replace('.',','),p.stock,p.min,p.target??'',p.stock<=p.min?'Oui':'Non',p.notes])]);$('orderExport').onclick=()=>csv(`a-commander-${day()}.csv`,[['Fournisseur','Référence','Désignation','Marque','Stock','Seuil'],...db.parts.filter(p=>p.stock<=p.min).slice().sort(supplierCompare).map(p=>[supplierLabel(p),p.ref,p.name,p.brand,p.stock,p.min])]);
/* Purchasing preparation: local, unsent draft; recheck stock revision before exporting. */
let orderGroups=[],orderRevision=null,orderToken=0,orderBusy=false,orderStale=false,orderOpening=false;
function selectedOrderGroups(){
 const v=$('orderSupplier').value;return v==='all'?orderGroups:orderGroups.filter((g,i)=>String(i)===v);
}
function orderAmount(row){
 if(!Orders.validQuantity(row.qty,row))return 'Quantité invalide';
 if(!row.qty)return Orders.money(0n);
 const c=Orders.lineCents(row);return c===null?'Prix manquant':Orders.money(c);
}
function orderSummaryText(s){
 return s.lines+' référence(s) · '+s.units+' pièce(s) · '+Orders.money(s.cents)+' HTVA'+(s.missing?' connus — '+s.missing+' prix manquant(s)':'')+(s.invalid?' — '+s.invalid+' quantité(s) invalide(s)':'');
}
function updateOrderTotals(){
 const groups=selectedOrderGroups(),s=Orders.summarize(groups.flatMap(g=>g.rows));
 $('orderSummary').textContent=orderSummaryText(s);
 $('orderSummary').dataset.state=s.invalid||s.missing?'warning':'';
 for(const g of groups){
  const i=orderGroups.indexOf(g),el=$('order-group-'+i);
  if(el)el.textContent=orderSummaryText(Orders.summarize(g.rows));
 }
 $('orderXlsx').disabled=orderBusy||orderStale||!s.exportable;
 if(s.lines&&!s.invalid&&!s.exportable&&!orderStale&&!orderBusy){
  $('orderStatus').dataset.state='error';$('orderStatus').textContent='Montant ou quantité totale trop élevé pour Excel.';
 }
}
function renderOrderDraft(){
 const groups=selectedOrderGroups();
 $('orderRows').innerHTML=groups.length?groups.map(g=>{
  const gi=orderGroups.indexOf(g);
  return '<section class="order-group"><h3>'+esc(g.label)+'</h3>'+g.rows.map((r,ri)=>{
   const key=gi+'-'+ri,qty=Orders.validQuantity(r.qty,r)?String(r.qty):'',p=r.price===null?'Prix non renseigné':Orders.money(BigInt(Math.round(r.price*100)))+' HTVA';
   return '<div class="order-row"><div class="order-part"><strong>'+esc(r.name)+'</strong><div class="sub">'+esc([r.ref,r.brand].filter(Boolean).join(' · '))+'</div><div class="note">Stock '+r.stock+' · Seuil '+r.min+' · Cible '+r.target+(r.defaultTarget?' (auto)':'')+' · Conseil '+r.suggested+'</div></div><div><label for="order-qty-'+key+'">Qté à commander</label><input id="order-qty-'+key+'" data-order-group="'+gi+'" data-order-row="'+ri+'" type="number" inputmode="numeric" min="0" max="'+(Orders.MAX-r.stock)+'" step="1" value="'+qty+'"'+(qty===''?' aria-invalid="true"':'')+'></div><div class="order-price"><span class="note">'+esc(p)+'</span><strong id="order-amount-'+key+'">'+esc(orderAmount(r))+'</strong></div></div>';
  }).join('')+'<p class="order-subtotal" id="order-group-'+gi+'"></p></section>';
 }).join(''):'<p class="note">Aucune pièce à commander.</p>';
 updateOrderTotals();
}
$('orderRows').addEventListener('input',e=>{
 const el=e.target.closest('input[data-order-group]');if(!el||orderBusy||orderStale)return;
 const gi=Number(el.dataset.orderGroup),ri=Number(el.dataset.orderRow),r=orderGroups[gi]?.rows[ri];if(!r)return;
 const raw=el.value.trim(),n=Number(raw);
 r.qty=raw!==''&&/^\d+$/.test(raw)&&Orders.validQuantity(n,r)?n:null;
 el.setAttribute('aria-invalid',r.qty===null?'true':'false');
 $('order-amount-'+gi+'-'+ri).textContent=orderAmount(r);
 $('orderStatus').dataset.state='';$('orderStatus').textContent='';
 updateOrderTotals();
});
$('orderSupplier').onchange=()=>{
 if(orderBusy||orderStale)return;
 $('orderStatus').dataset.state='';$('orderStatus').textContent='';
 renderOrderDraft();
};
$('orderOpen').onclick=async()=>{
 if(!account||writing||refreshing||orderOpening||openDialogs()){toast('Synchronisation en cours. Réessayez.');return}
 orderOpening=true;$('orderOpen').disabled=true;const epoch=authEpoch;
 try{
  await refreshShared();
  if(epoch!==authEpoch||!account)return;
  if(!persistent||needsRefresh||revision===null||openDialogs()){toast('Stock non synchronisé. Actualisez avant de préparer une commande.');return}
  orderToken++;orderRevision=revision;orderGroups=Orders.makeDraft(db.parts);orderStale=false;orderBusy=false;
  $('orderSupplier').replaceChildren(new Option('Tous les fournisseurs','all'),...orderGroups.map((g,i)=>new Option(g.label,String(i))));
  $('orderSupplier').disabled=false;$('orderStatus').dataset.state='';$('orderStatus').textContent='';
  $('orderPreparedAt').textContent='Stock vérifié à '+new Date().toLocaleString('fr-BE');
  renderOrderDraft();$('orderDialog').showModal();
 }finally{orderOpening=false;$('orderOpen').disabled=false}
};
$('orderDialog').addEventListener('close',()=>{
 orderToken++;orderGroups=[];orderRevision=null;orderStale=false;orderBusy=false;
 $('orderRows').replaceChildren();$('orderSupplier').replaceChildren();$('orderStatus').textContent='';$('orderSummary').textContent='';$('orderXlsx').disabled=true;
});
function orderFreeze(frozen){
 $('orderSupplier').disabled=frozen;$('orderRows').querySelectorAll('input').forEach(el=>el.disabled=frozen);
}
$('orderXlsx').onclick=async()=>{
 if(!account||orderBusy||orderStale||!$('orderDialog').open)return;
 const groups=selectedOrderGroups(),summary=Orders.summarize(groups.flatMap(g=>g.rows));
 if(!summary.exportable)return;
 const token=orderToken,epoch=authEpoch,active=()=>token===orderToken&&epoch===authEpoch&&$('orderDialog').open;
 orderBusy=true;orderFreeze(true);updateOrderTotals();
 $('orderStatus').dataset.state='';$('orderStatus').textContent='Vérification du stock et préparation du fichier Excel…';
 try{
  await loadExcelImport();if(!active())return;
  const data=await requestApi('stock');if(!active())return;
  if(data.revision!==orderRevision){
   adoptStock(data);orderStale=true;$('orderStatus').dataset.state='error';
   $('orderStatus').textContent='Le stock a changé depuis la préparation. Fermez et rouvrez ce brouillon pour recalculer les suggestions. Aucun fichier ni mouvement créé.';return;
  }
  validate(data.state);
  const book=Orders.buildWorkbook(window.XLSX,groups),bytes=window.XLSX.write(book,{bookType:'xlsx',type:'array',compression:true});
  if(!active())return;
  download('commande-pieces-'+day()+'.xlsx',bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  $('orderStatus').dataset.state='ok';$('orderStatus').textContent='Fichier Excel préparé. Aucune commande envoyée, aucun mouvement de stock.';
 }catch(e){if(!active())return;if(e.status===401)lockApp('Session expirée.');else{$('orderStatus').dataset.state='error';$('orderStatus').textContent=e.message||'Export impossible.'}}
 finally{if(active()){orderBusy=false;orderFreeze(orderStale);updateOrderTotals()}}
};

function exportMoves(){csv(`mouvements-${day()}.csv`,[['Date','Référence','Désignation','Mouvement','Quantité','Client / fournisseur / intervention','Note','Date de saisie','Heure de saisie','Collaborateur'],...db.moves.map(m=>[m.date,m.ref,m.name,m.delta>0?'Entrée':'Sortie',Math.abs(m.delta),m.who,m.note,createdDate(m),createdTime(m),m.actorName||''])])}$('exportHistory').onclick=exportMoves;$('exportHistory2').onclick=exportMoves;
const QR_PREFIX='PIECES-STOCK:1:';
function isInternalQR(code){return String(code??'').toUpperCase().startsWith(QR_PREFIX)}
function qrPayload(p){const code=QR_PREFIX+encodeURIComponent(p.id);if(code.length>500)throw Error('Identifiant trop long pour une étiquette.');return code}
function lookupScannedPart(code,parts){if(isInternalQR(code)){let partId;try{partId=decodeURIComponent(code.slice(QR_PREFIX.length))}catch(e){return null}return parts.find(p=>p.id===partId)||null}return parts.find(p=>[norm(p.ref),norm(p.barcode)].filter(Boolean).includes(norm(code)))||null}
let qrLoading=null,labelToken=0,labelPng='',labelRef='',labelPartId='';
function loadQR(){if(typeof window.qrcode==='function')return Promise.resolve();if(!qrLoading)qrLoading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/vendor/qrcode.js';script.crossOrigin='anonymous';let timeout;const fail=()=>{clearTimeout(timeout);script.remove();qrLoading=null;reject(Error('Générateur QR indisponible. Vérifiez la connexion au serveur et réessayez.'))};script.onload=()=>{if(typeof window.qrcode!=='function'){fail();return}clearTimeout(timeout);resolve()};script.onerror=fail;timeout=setTimeout(fail,15000);document.head.appendChild(script)});return qrLoading}
function fitLabelText(ctx,value,x,y,width,size,weight){const str=String(value??'');if(!str)return;ctx.font=weight+' '+size+'px Arial, sans-serif';let out=str;while(out.length&&ctx.measureText(out+(out===str?'':'…')).width>width)out=out.slice(0,-1);ctx.fillText(out+(out===str?'':'…'),x,y)}
function drawLabel(p,qr){const c=$('labelCanvas'),ctx=c.getContext('2d');if(!ctx)throw Error('Aperçu indisponible.');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#111';const count=qr.getModuleCount(),cell=Math.floor(445/(count+8)),side=(count+8)*cell;if(cell<3)throw Error('Identifiant trop long pour cette taille d’étiquette.');const left=24+Math.floor((445-side)/2),top=Math.floor((600-side)/2);for(let y=0;y<count;y++)for(let x=0;x<count;x++)if(qr.isDark(y,x))ctx.fillRect(left+(x+4)*cell,top+(y+4)*cell,cell,cell);ctx.strokeStyle='#d5d5d5';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(476,80);ctx.lineTo(476,520);ctx.stroke();ctx.fillStyle='#111';fitLabelText(ctx,'PIÈCES STOCK',500,118,375,26,'bold');fitLabelText(ctx,p.ref,500,206,375,42,'bold');fitLabelText(ctx,p.name,500,280,375,33,'bold');fitLabelText(ctx,[p.brand,p.model].filter(Boolean).join(' · '),500,342,375,27,'normal');fitLabelText(ctx,p.location,500,415,375,27,'normal');fitLabelText(ctx,'Scanner pour consulter le stock',500,505,375,21,'normal');return c.toDataURL('image/png')}
function stockDisplay(p){return {number:String(p.stock),level:p.stock===0?'empty':p.stock<=p.min?'low':'ok',caption:p.stock===1?'Pièce en stock':'Pièces en stock',detail:p.stock===0?'Stock épuisé':p.stock<=p.min?'À commander · seuil '+p.min:'Stock disponible'}}
function showStockResult(element,p){const data=stockDisplay(p),number=document.createElement('span'),copy=document.createElement('span'),detail=document.createElement('small');element.dataset.level=data.level;number.className='stock-result-number';number.textContent=data.number;copy.className='stock-result-copy';copy.textContent=data.caption;detail.textContent=data.detail;copy.appendChild(detail);element.replaceChildren(number,copy);element.hidden=false}
function clearLabelPrint(){
 $('labelPrintBtn').disabled=true;$('labelPrint').hidden=true;$('labelPrintImg').removeAttribute('src');
}
async function prepareLabelPrint(png,token){
 const image=$('labelPrintImg');
 image.src=png;
 try{
  await image.decode();
  if(token!==labelToken||!$('labelDialog').open)return;
  if(image.naturalWidth!==900||image.naturalHeight!==600||image.src!==png)throw Error('Image non valide.');
  $('labelPrint').hidden=false;
  $('labelPrintBtn').disabled=false;
 }catch(e){
  if(token!==labelToken||!$('labelDialog').open)return;
  clearLabelPrint();
  $('labelStatus').dataset.state='error';
  $('labelStatus').textContent='Impression indisponible. Téléchargez le PNG ou rouvrez l’étiquette.';
 }
}
function printPreparedLabel(){
 const image=$('labelPrintImg');
 if(!labelPng||!$('labelDialog').open||$('labelPrintBtn').disabled||$('labelPrint').hidden||image.src!==labelPng||!image.complete||image.naturalWidth!==900||image.naturalHeight!==600)return;
 // The image was decoded before enabling the print button.
 // Keep it available until the dialog closes, including after print preview.
 window.print();
}
async function openLabel(pid){const p=db.parts.find(x=>x.id===pid);if(!p)return;const token=++labelToken;labelPng='';clearLabelPrint();labelRef=p.ref;labelPartId=p.id;showStockResult($('labelStock'),p);$('labelTest').disabled=true;$('labelTest').textContent='Tester le QR';$('labelStatus').dataset.state='';$('labelCanvas').hidden=true;$('labelDownload').disabled=true;$('labelPrintBtn').disabled=true;$('labelStatus').textContent='Préparation de l’étiquette…';$('labelDialog').showModal();try{const payload=qrPayload(p);await loadQR();if(token!==labelToken||!$('labelDialog').open)return;const qr=window.qrcode(0,'M');qr.addData(payload,'Byte');qr.make();labelPng=drawLabel(p,qr);$('labelCanvas').hidden=false;$('labelStatus').textContent='Étiquette prête — '+p.ref;$('labelDownload').disabled=false;$('labelTest').disabled=false;void prepareLabelPrint(labelPng,token)}catch(e){if(token===labelToken&&$('labelDialog').open){$('labelStatus').dataset.state='error';$('labelStatus').textContent=e.message}}}
$('labelDialog').addEventListener('close',()=>{labelToken++;labelPng='';labelPartId='';clearLabelPrint()});
function labelImageBytes(){return Uint8Array.from(atob(labelPng.split(',')[1]),ch=>ch.charCodeAt(0))}
$('labelTest').onclick=async()=>{if(!labelPng)return;const token=labelToken,pid=labelPartId;$('labelTest').disabled=true;$('labelStatus').dataset.state='';$('labelTest').textContent='Vérification…';$('labelStatus').textContent='Vérification du QR sur l’image générée…';try{const file=new Blob([labelImageBytes()],{type:'image/png'});const code=await decodePhotoQR(file,()=>token===labelToken&&$('labelDialog').open);if(token!==labelToken||!$('labelDialog').open)return;const p=lookupScannedPart(code,db.parts);if(!p||p.id!==pid||code!==qrPayload(p))throw Error('Le QR ne correspond pas à cette fiche. Ne pas imprimer.');$('labelStatus').dataset.state='ok';$('labelStatus').textContent='✓ QR vérifié : '+p.ref;$('labelTest').textContent='✓ QR vérifié';showStockResult($('labelStock'),p)}catch(e){if(token===labelToken&&$('labelDialog').open){$('labelStatus').dataset.state='error';$('labelStatus').textContent='Vérification impossible : '+e.message;$('labelTest').textContent='Retester le QR'}}finally{if(token===labelToken&&$('labelDialog').open)$('labelTest').disabled=false}};
$('labelDownload').onclick=()=>{if(!labelPng)return;const bytes=labelImageBytes();const safe=labelRef.replace(/[^A-Za-z0-9._-]/g,'-').slice(0,80)||'piece';download('etiquette-'+safe+'.png',bytes,'image/png')};
$('labelPrintBtn').onclick=printPreparedLabel;
// Catalogue A4 : lecture seule, QR identique à l'étiquette de bac.
const CATALOG_LIMIT=120;
function cataloguePages(parts,selected,sort,perPage){
 if(![4,6].includes(perPage)||!['brand','category','location','name'].includes(sort))throw Error('Mise en page invalide.');
 const compare=(a,b)=>String(a??'').localeCompare(String(b??''),'fr',{numeric:true,sensitivity:'base'});
 const rows=parts.filter(p=>selected.has(p.id)).slice().sort((a,b)=>compare(a[sort],b[sort])||compare(a.name,b.name)||compare(a.ref,b.ref)||compare(a.id,b.id));
 if(!rows.length||rows.length>CATALOG_LIMIT)throw Error('Sélectionnez de 1 à '+CATALOG_LIMIT+' références par impression.');
 const pages=[];for(let i=0;i<rows.length;i+=perPage)pages.push(rows.slice(i,i+perPage));return pages;
}
function catalogueQrImage(p,makeQR=window.qrcode,newCanvas=()=>document.createElement('canvas')){
 const qr=makeQR(0,'M');qr.addData(qrPayload(p),'Byte');qr.make();
 const count=qr.getModuleCount(),cell=Math.floor(600/(count+8));
 if(cell<3)throw Error('QR trop dense : '+p.ref);
 const canvas=newCanvas();canvas.width=canvas.height=(count+8)*cell;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Génération du QR impossible.');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000';
 for(let y=0;y<count;y++)for(let x=0;x<count;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*cell,(y+4)*cell,cell,cell);
 return canvas.toDataURL('image/png');
}
let catalogueParts=[],catalogueSelected=new Set(),catalogueToken=0,catalogueReady=false;
function catalogueEl(tag,cls='',value=''){const el=document.createElement(tag);if(cls)el.className=cls;if(value)el.textContent=value;return el}
function clearCataloguePrint(){
 catalogueToken++;catalogueReady=false;$('catalogPrint').hidden=true;$('catalogPrint').replaceChildren();$('catalogPrintBtn').disabled=true;
}
function catalogueSummary(){
 const n=catalogueSelected.size,per=Number($('catalogFormat').value);
 $('catalogCount').textContent=n+' référence(s) sélectionnée(s) · '+Math.ceil(n/per)+' page(s) A4';
 $('catalogPrepare').disabled=n===0||n>CATALOG_LIMIT;
 $('catalogStatus').dataset.state=n>CATALOG_LIMIT?'error':'';
 $('catalogStatus').textContent=n>CATALOG_LIMIT?'Maximum '+CATALOG_LIMIT+' références par impression. Affinez la recherche du stock ou réduisez la sélection.':'';
}
function invalidateCatalogue(){clearCataloguePrint();catalogueSummary()}
function renderCatalogueList(){
 const list=$('catalogList'),frag=document.createDocumentFragment();
 for(const p of catalogueParts){
  const row=catalogueEl('label','catalog-choice'),check=catalogueEl('input');check.type='checkbox';check.checked=catalogueSelected.has(p.id);
  check.addEventListener('change',()=>{if(check.checked)catalogueSelected.add(p.id);else catalogueSelected.delete(p.id);invalidateCatalogue()});
  const copy=catalogueEl('span');copy.append(catalogueEl('strong','',p.name),catalogueEl('small','',[p.ref,p.brand,p.location].filter(Boolean).join(' · ')));row.append(check,copy);frag.append(row);
 }
 list.replaceChildren(frag);
}
function openCatalogue(){
 if(!account||!persistent||needsRefresh){toast('Actualisez le stock avant de préparer le catalogue.');return}
 if(openDialogs())return;
 clearCataloguePrint();
 const q=norm($('search').value),f=$('filter').value;
 catalogueParts=db.parts.filter(p=>(!q||norm([p.ref,p.barcode,p.name,p.brand,p.model,p.category,p.location,p.supplier].join(' ')).includes(q))&&(f==='all'||(f==='low'&&p.stock<=p.min)||(f==='out'&&p.stock===0))).slice().sort((a,b)=>a.name.localeCompare(b.name,'fr'));
 catalogueSelected=new Set(catalogueParts.length<=CATALOG_LIMIT?catalogueParts.map(p=>p.id):[]);
 $('catalogScope').textContent=catalogueParts.length+' référence(s) dans la liste actuelle du stock. Pour sélectionner une autre marque ou un autre emplacement, fermez cette fenêtre et utilisez la recherche du stock.';
 renderCatalogueList();catalogueSummary();$('catalogDialog').showModal();
}
async function catalogueCard(p,includePhoto){
 const card=catalogueEl('article','catalog-card');
 const ref=catalogueEl('div','catalog-ref'+(p.ref.length>40?' catalog-long':''),p.ref);
 const name=catalogueEl('div','catalog-name',p.name);
 const visual=catalogueEl('div','catalog-visual'),qr=catalogueEl('img','catalog-qr');qr.alt='QR '+p.ref;qr.loading='eager';qr.src=catalogueQrImage(p);visual.append(qr);
 await qr.decode();if(!qr.naturalWidth||!qr.naturalHeight)throw Error('QR illisible : '+p.ref);
 if(includePhoto&&validPhoto(p.photo)){
  const photo=catalogueEl('img','catalog-photo');photo.alt='Photo de la pièce';photo.loading='eager';photo.src=p.photo;
  try{await photo.decode();if(photo.naturalWidth&&photo.naturalHeight)visual.append(photo)}catch(e){/* Une photo facultative illisible ne bloque pas le QR. */ }
 }
 const details=catalogueEl('div','catalog-details');
 details.append(catalogueEl('div','catalog-model',[p.brand,p.model].filter(Boolean).join(' · ')||'Marque / modèle non renseignés'),catalogueEl('div','catalog-location','Emplacement : '+(p.location||'non renseigné')));
 card.append(ref,name,visual,details);return card;
}
async function prepareCatalogue(){
 if(!account||!$('catalogDialog').open)return;
 clearCataloguePrint();const token=catalogueToken;
 const active=()=>token===catalogueToken&&!!account&&$('catalogDialog').open;
 const per=Number($('catalogFormat').value),sort=$('catalogSort').value,photos=$('catalogPhotos').checked;
 $('catalogPrepare').disabled=true;$('catalogStatus').dataset.state='';$('catalogStatus').textContent='Préparation des fiches et des QR…';
 try{
  const pages=cataloguePages(catalogueParts,catalogueSelected,sort,per);await loadQR();if(!active())return;
  const frag=document.createDocumentFragment(),date=new Date().toLocaleDateString('fr-BE');let done=0;
  for(let i=0;i<pages.length;i++){
   const page=catalogueEl('section','catalog-page');page.dataset.per=String(per);
   const heading=catalogueEl('div','catalog-page-head');heading.append(catalogueEl('strong','','Catalogue · Pièces Stock'),catalogueEl('span','',date+' · '+(i+1)+'/'+pages.length));
   const grid=catalogueEl('div','catalog-grid');
   for(const p of pages[i]){
    const card=await catalogueCard(p,photos);if(!active())return;grid.append(card);
    $('catalogStatus').textContent='Préparation : '+(++done)+' / '+catalogueSelected.size+' références…';
   }
   page.append(heading,grid,catalogueEl('div','catalog-page-foot','Scanner avec Pièces Stock pour consulter le stock actuel.'));frag.append(page);
  }
  if(!active())return;
  $('catalogPrint').replaceChildren(frag);$('catalogPrint').hidden=false;catalogueReady=true;$('catalogPrintBtn').disabled=false;
  $('catalogStatus').dataset.state='ok';$('catalogStatus').textContent='Catalogue prêt : '+done+' référence(s), '+pages.length+' page(s). Cliquez sur Imprimer le catalogue.';
 }catch(e){if(active()){$('catalogPrint').hidden=true;$('catalogPrint').replaceChildren();catalogueReady=false;$('catalogPrintBtn').disabled=true;$('catalogStatus').dataset.state='error';$('catalogStatus').textContent=e.message||'Préparation impossible.'}}
 finally{if(active())$('catalogPrepare').disabled=false}
}
function printPreparedCatalogue(){
 if(!account||!$('catalogDialog').open||!catalogueReady||$('catalogPrintBtn').disabled||$('catalogPrint').hidden)return;
 if([...$('catalogPrint').querySelectorAll('img')].some(img=>!img.complete||!img.naturalWidth)){ $('catalogStatus').dataset.state='error';$('catalogStatus').textContent='Une image est indisponible. Préparez à nouveau le catalogue.';return}
 window.print();
}
$('catalogOpen').onclick=openCatalogue;
$('catalogAll').onclick=()=>{catalogueSelected=new Set(catalogueParts.map(p=>p.id));renderCatalogueList();invalidateCatalogue()};
$('catalogNone').onclick=()=>{catalogueSelected.clear();renderCatalogueList();invalidateCatalogue()};
for(const key of ['catalogFormat','catalogSort','catalogPhotos'])$(key).onchange=invalidateCatalogue;
$('catalogPrepare').onclick=prepareCatalogue;$('catalogPrintBtn').onclick=printPreparedCatalogue;
$('catalogDialog').addEventListener('close',()=>{clearCataloguePrint();catalogueParts=[];catalogueSelected.clear();$('catalogList').replaceChildren();$('catalogStatus').textContent=''});

let scanConsensus={code:'',count:0,last:0},unknownCode='',scanHandling=false;
function checkedCode(raw){const code=String(raw??'').trim();if(!code)return {error:'Saisissez un code avant de valider, ou utilisez Activer la caméra.'};if(code.length>500)return {error:'Code trop long (500 caractères maximum).'};if(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufffd\ufffe\uffff]/u.test(code))return {error:'Lecture incorrecte : caractères illisibles. Recentrez le code-barres et réessayez.'};return {code}}
function resetConsensus(){scanConsensus={code:'',count:0,last:0}}
function observeCode(raw,now){const v=checkedCode(raw);if(v.error){resetConsensus();return v}if(scanConsensus.code!==v.code||now-scanConsensus.last>2500){scanConsensus={code:v.code,count:1,last:now}}else if(now-scanConsensus.last>=100){scanConsensus.count++;scanConsensus.last=now}return {code:v.code,count:scanConsensus.count,ready:scanConsensus.count>=3}}
function hideUnknown(){unknownCode='';$('unknownScan').hidden=true;$('unknownValue').textContent=''}
function openScan(mode){$('scanTitle').textContent=locationScanMode(mode)?'Scanner un emplacement':'Scanner une référence';scanMode=mode;scanSession++;scanHandling=false;resetConsensus();hideUnknown();$('scanError').textContent='';$('manualCode').value='';$('cameraBtn').disabled=false;$('photoBtn').disabled=false;$('scanDialog').showModal()}
async function loadScanner(){if(window.Html5Qrcode)return;if(!scannerLoading)scannerLoading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/vendor/html5-qrcode.min.js';let timer;const fail=()=>{clearTimeout(timer);scannerLoading=null;script.remove();reject(Error('Bibliothèque de scan indisponible. Vérifiez la connexion au serveur.'))};script.onload=()=>{if(!window.Html5Qrcode){fail();return}clearTimeout(timer);resolve()};script.onerror=fail;timer=setTimeout(fail,15000);document.head.appendChild(script)});return scannerLoading}
async function stopScan(){scanSession++;scanning=false;cancelAnimationFrame(animation);if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}let s=scanner;scanner=null;if(s){try{if(s.isScanning)await s.stop()}catch(e){}try{s.clear()}catch(e){}}$('reader').replaceChildren();$('cameraBtn').disabled=false;$('photoBtn').disabled=false}
async function handleCode(raw){if(scanHandling)return;const v=checkedCode(raw);if(v.error){$('scanError').textContent=v.error;return}const code=v.code,mode=scanMode;scanHandling=true;try{await stopScan();if(!$('scanDialog').open)return;hideUnknown();$('scanError').textContent='';if(handleLocationScan(code,mode))return;if(mode==='field'){if(isInternalQR(code)){$('scanError').textContent='Ce QR identifie une fiche de Pièces Stock. Utilisez le scanner principal pour la retrouver, ou scannez le code-barres d’origine ici.';return}$('scanDialog').close();$('barcode').value=code;return}const p=lookupScannedPart(code,db.parts);if(!p){if(isInternalQR(code)){$('scanError').textContent='Cette étiquette correspond à une fiche absente de ce stock. Vérifiez la sauvegarde ou recherchez la pièce manuellement.';return}const scanAt=scanSession,epoch=authEpoch;try{const result=await makerSearch(code,true);if(scanAt!==scanSession||epoch!==authEpoch||!$('scanDialog').open)return;if(result.matched){$('scanDialog').close();openPart(null,code,mode==='sharedInventory'?'shared':mode==='inventory');presentMakerMatches(result,true);return}}catch(e){if(epoch!==authEpoch||scanAt!==scanSession||!$('scanDialog').open)return;if(e.status===401){lockApp('Session expirée. Reconnectez-vous.');return}$('scanError').textContent='Catalogue constructeur non vérifié : '+e.message}unknownCode=code;$('manualCode').value=code;$('unknownValue').textContent=code;$('unknownScan').hidden=false;return}$('scanDialog').close();if(mode==='inventory'||mode==='sharedInventory'){openInventoryCount(p.id,mode==='sharedInventory');return}foundId=p.id;$('foundName').textContent=p.name;$('foundDetails').textContent=[p.ref,p.brand,p.model,p.location].filter(Boolean).join(' · ');showStockResult($('foundStock'),p);setImage($('foundPhoto'),p.photo);$('foundOut').disabled=p.stock===0;$('foundDialog').showModal()}finally{scanHandling=false}}
function cameraReading(raw){const v=observeCode(raw,performance.now());if(v.error){$('scanError').textContent=v.error;return false}if(!v.ready){$('scanError').textContent='Lecture en cours : gardez le code stable ('+v.count+'/3).';return false}scanning=false;void handleCode(v.code);return true}
$('createUnknown').onclick=()=>{if(!unknownCode||scanHandling)return;const code=unknownCode,mode=scanMode;hideUnknown();$('scanDialog').close();openPart(null,code,mode==='sharedInventory'?'shared':mode==='inventory')};$('retryScan').onclick=()=>{$('cameraBtn').click()};$('manualCode').oninput=()=>{hideUnknown();$('scanError').textContent=''};
$('headScan').onclick=()=>openScan('lookup');$('partScan').onclick=()=>openScan('field');$('manualSubmit').onclick=()=>handleCode($('manualCode').value);$('manualCode').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();handleCode(e.target.value)}};$('scanClose').onclick=async()=>{await stopScan();$('scanDialog').close()};$('scanDialog').addEventListener('cancel',e=>{e.preventDefault();$('scanClose').click()});for(let [k,d] of [['foundIn',1],['foundOut',-1]])$(k).onclick=()=>{$('foundDialog').close();openMove(foundId,d)};$('foundEdit').onclick=()=>{$('foundDialog').close();openPart(foundId)};
function nativeDetector(){if(!('BarcodeDetector' in window))return null;try{return new BarcodeDetector()}catch(e){return null}}
$('cameraBtn').onclick=async()=>{if(scanHandling)return;hideUnknown();resetConsensus();if(!navigator.mediaDevices?.getUserMedia){$('scanError').textContent='La caméra nécessite un navigateur compatible et une adresse HTTPS. Essayez une photo ou la saisie manuelle.';return}const session=scanSession;$('cameraBtn').disabled=true;$('photoBtn').disabled=true;$('scanError').textContent='';try{let detector=nativeDetector();if(detector){let st=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(session!==scanSession){st.getTracks().forEach(t=>t.stop());return}stream=st;let v=document.createElement('video');v.playsInline=true;v.muted=true;v.autoplay=true;$('reader').appendChild(v);v.srcObject=stream;await v.play();if(session!==scanSession)return;scanning=true;let loop=async()=>{if(!scanning||session!==scanSession)return;try{let r=await detector.detect(v);if(r.length&&session===scanSession&&cameraReading(r[0].rawValue))return}catch(e){}if(session===scanSession)animation=requestAnimationFrame(loop)};loop()}else{await loadScanner();if(session!==scanSession)return;let s=new Html5Qrcode('reader');scanner=s;scanning=true;await s.start({facingMode:'environment'},{fps:8},decoded=>{if(scanning&&session===scanSession)cameraReading(decoded)},()=>{});if(session!==scanSession){try{await s.stop()}catch(e){}try{s.clear()}catch(e){}}}}catch(e){if(session!==scanSession)return;await stopScan();$('scanError').textContent='Caméra indisponible : '+(e.message||e)+'. Vous pouvez saisir le code à la main.'}};
let photoQRLoading=null;
function loadPhotoQR(){
 if(typeof window.jsQR==='function')return Promise.resolve();
 if(!photoQRLoading)photoQRLoading=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='/vendor/jsQR.js';script.crossOrigin='anonymous';let timer;
  const fail=()=>{clearTimeout(timer);script.remove();photoQRLoading=null;reject(Error('Lecteur QR photo indisponible. Vérifiez la connexion Internet.'))};
  script.onload=()=>{if(typeof window.jsQR!=='function'){fail();return}clearTimeout(timer);resolve()};script.onerror=fail;timer=setTimeout(fail,10000);document.head.appendChild(script);
 });return photoQRLoading;
}
function photoRegions(w,h){
 const box=(x,y,bw,bh,max)=>({x:Math.floor(w*x),y:Math.floor(h*y),w:Math.max(1,Math.floor(w*bw)),h:Math.max(1,Math.floor(h*bh)),max});
 return [box(0,0,1,1,1800),box(0,0,1,1,1000),box(0,0,.60,1,1200),box(.05,.15,.90,.70,1500),box(0,.15,.60,.70,1200),box(.20,.20,.60,.60,1400)];
}
async function decodePhotoQR(file,active=()=>true){
 if(!file||file.size>30*1024*1024)throw Error('Choisissez une image de moins de 30 Mo.');
 await loadPhotoQR();if(!active())throw Error('Lecture annulée.');
 const url=URL.createObjectURL(file);let canvas;
 try{
  const img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Image illisible. Essayez un PNG ou JPEG.'));i.src=url});
  if(!active())throw Error('Lecture annulée.');
  const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h)throw Error('Image vide.');
  canvas=document.createElement('canvas');const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Lecture d’image indisponible.');
  for(const area of photoRegions(w,h)){
   if(!active())throw Error('Lecture annulée.');
   const scale=Math.min(1,area.max/Math.max(area.w,area.h));const dw=Math.max(1,Math.round(area.w*scale)),dh=Math.max(1,Math.round(area.h*scale)),pad=12;
   canvas.width=dw+2*pad;canvas.height=dh+2*pad;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;ctx.drawImage(img,area.x,area.y,area.w,area.h,pad,pad,dw,dh);
   const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);const found=window.jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'attemptBoth'});
   if(found){const result=checkedCode(found.data);if(!result.error)return result.code}
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  throw Error('Aucun QR lisible dans cette image.');
 }finally{URL.revokeObjectURL(url);if(canvas){canvas.width=1;canvas.height=1}}
}
async function decodePhotoFallback(file,session){
 const detector=nativeDetector();if(detector&&typeof createImageBitmap==='function'){
  let bitmap;try{bitmap=await createImageBitmap(file);if(session!==scanSession)return null;const matches=await detector.detect(bitmap);for(const match of matches){const v=checkedCode(match.rawValue);if(!v.error)return v.code}}catch(e){}finally{if(bitmap)bitmap.close()}
 }
 if(session!==scanSession)return null;
 await loadScanner();if(session!==scanSession)return null;
 let reader=new Html5Qrcode('reader');scanner=reader;const decoded=await reader.scanFile(file,false);const v=checkedCode(decoded);if(v.error)throw Error(v.error);return v.code;
}
$('photoBtn').onclick=()=>$('photoFile').click();
$('photoFile').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file||scanHandling)return;
 if(file.size>30*1024*1024){$('scanError').textContent='Choisissez une image de moins de 30 Mo.';return}
 const session=scanSession;hideUnknown();resetConsensus();$('photoBtn').disabled=true;$('cameraBtn').disabled=true;$('scanError').textContent='Recherche du QR dans la photo…';
 try{
  let decoded;try{decoded=await decodePhotoQR(file,()=>session===scanSession&&$('scanDialog').open)}catch(e){if(session!==scanSession)return;$('scanError').textContent='Essai du lecteur de codes-barres…';decoded=await decodePhotoFallback(file,session)}
  if(session!==scanSession||!$('scanDialog').open)return;
  if(!decoded)throw Error('Aucun code lisible.');
  await handleCode(decoded);
 }catch(e){if(session!==scanSession)return;await stopScan();$('scanError').textContent='Code non lu. Essayez le PNG téléchargé depuis Étiquette QR ou recadrez la photo autour du vrai QR.'}
 finally{if(session===scanSession){$('photoBtn').disabled=false;$('cameraBtn').disabled=false}}
};

/* Import CSV / XLSX, aperçu et ajout atomique */
const IMPORT_FIELDS=[
 ['ref','Référence',['reference','ref','reference article','reference piece','code article','sku','article']],
 ['name','Désignation',['designation','nom','nom piece','description','libelle','piece','produit']],
 ['barcode','Code-barres',['code barres','codebarres','barcode','ean','ean13','gtin','qr','qr code','code barre']],
 ['brand','Marque',['marque','fabricant','brand']],
 ['model','Modèles compatibles',['modeles compatibles','modele compatible','modele','modeles','compatibilite','model']],
 ['category','Catégorie',['categorie','category','famille','type']],
 ['location','Emplacement',['emplacement','localisation','location','bac','etagere']],
 ['supplier','Fournisseur',['fournisseur','supplier']],
 ['purchase','Prix achat HTVA',['prix achat htva','prix d achat htva','prix achat','prix d achat','prix unitaire htva','cout','purchase','prix achat htva eur','prix d achat htva eur']],
 ['stock','Stock initial',['stock initial','stock','quantite','qte','quantite initiale','quantite en stock','stock disponible']],
 ['min','Seuil',['seuil','stock minimum','stock min','minimum','seuil de reapprovisionnement','seuil minimum']],
 ['target','Stock cible',['stock cible','cible','stock souhaite','stock objectif','objectif de stock','target']],
 ['notes','Notes',['notes','note','commentaire','commentaires','remarques']]
];
const IMPORT_LIMITS={ref:100,name:200,barcode:500,brand:100,model:2000,category:100,location:100,supplier:150,notes:4000};
const MAX_IMPORT_ROWS=2000,MAX_IMPORT_COLS=100;
let importRows=[],importHeaders=[],importLineOffset=1,importBook=null,importToken=0,excelLoading=null;
const cleanHeader=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const strCell=v=>String(v??'').trim();
function csvDelimiter(text){
 let counts={';':0,',':0,'\t':0},quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){i++;continue}quoted=!quoted;continue}if(!quoted){if(c==='\r'||c==='\n')break;if(Object.prototype.hasOwnProperty.call(counts,c))counts[c]++}}
 return [';',',','\t'].sort((a,b)=>counts[b]-counts[a])[0];
}
function parseImportCSV(text){
 text=text.replace(/^\uFEFF/,'').replace(/^(?:[ \t]*\r?\n)+/,'');
 const sep=csvDelimiter(text),rows=[];let row=[],value='',quoted=false,closed=false;
 const field=()=>{row.push(value);value='';closed=false;if(row.length>MAX_IMPORT_COLS)throw Error('Plus de 100 colonnes : simplifiez le fichier.')};
 const line=()=>{field();rows.push(row);row=[];if(rows.length>MAX_IMPORT_ROWS+1)throw Error('Plus de 2 000 lignes : divisez le fichier.')};
 for(let i=0;i<text.length;i++){
  const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++}else{quoted=false;closed=true}}else value+=c;continue}
  if(c===sep){field();continue}if(c==='\r'||c==='\n'){line();if(c==='\r'&&text[i+1]==='\n')i++;continue}
  if(closed){if(c===' ')continue;throw Error('CSV mal formé : texte après un guillemet fermant.')}
  if(c==='"'){if(value!=='')throw Error('CSV mal formé : guillemet inattendu.');quoted=true;continue}value+=c;
 }
 if(quoted)throw Error('CSV mal formé : guillemet non fermé.');
 if(value!==''||row.length||closed)line();
 return rows;
}
function decodeImportCSV(buffer){
 const bytes=new Uint8Array(buffer);if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le').decode(bytes);if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be').decode(bytes);
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch(e){return new TextDecoder('windows-1252').decode(bytes)}
}
function autoImportMap(headers){
 const names=headers.map(cleanHeader),m={};
 for(const [key,label,aliases] of IMPORT_FIELDS){const hits=names.map((n,i)=>aliases.includes(n)?i:-1).filter(i=>i>=0);m[key]=hits.length===1?hits[0]:-1}return m;
}
function importInteger(value,fallback,label){const t=strCell(value);if(!t)return fallback;if(!/^\d+$/.test(t))throw Error(label+' : nombre entier positif ou nul attendu.');const n=Number(t);if(!Number.isSafeInteger(n)||n>1000000000)throw Error(label+' : quantité trop grande.');return n}
function importPrice(value){const t=strCell(value);if(!t)return null;if(!/^\d+(?:[.,]\d{1,2})?$/.test(t))throw Error('Prix : nombre positif ou nul, maximum 2 décimales.');const n=Number(t.replace(',','.'));if(!Number.isFinite(n))throw Error('Prix invalide.');return n}
function planImport(rows,map,parts,lineOffset=1){
 const errors=[],ready=[],used=new Set();
 if(!(map.ref>=0)||!(map.name>=0))return {ready,errors:['Associez les colonnes Référence et Désignation.'],count:0};
 const mapped=Object.values(map).filter(n=>n>=0);if(new Set(mapped).size!==mapped.length)return {ready,errors:['Une colonne ne peut pas être associée à plusieurs champs.'],count:0};
 for(const p of parts)for(const k of [norm(p.ref),norm(p.barcode)].filter(Boolean))used.add(k);
 let count=0;
 for(let i=0;i<rows.length;i++){
  const row=rows[i];if(!row.some(v=>strCell(v)!==''))continue;count++;
  try{
   const get=k=>map[k]>=0?strCell(row[map[k]]):'';
   const p={};for(const k of Object.keys(IMPORT_LIMITS)){p[k]=get(k);if(p[k].length>IMPORT_LIMITS[k])throw Error(k+' : texte trop long.')}
   if(!p.ref||!p.name)throw Error('Référence et désignation obligatoires.');
   for(const k of ['ref','barcode'])if(p[k]){const v=checkedCode(p[k]);if(v.error)throw Error('Code invalide : '+v.error);if(isInternalQR(p[k]))throw Error('Préfixe QR interne réservé.')}
   p.stock=importInteger(get('stock'),0,'Stock');p.min=importInteger(get('min'),1,'Seuil');p.target=importInteger(get('target'),null,'Stock cible');if(!Orders.validTarget(p.target,p.min))throw Error('Le stock cible doit être supérieur au seuil.');p.purchase=importPrice(get('purchase'));
   const keys=[...new Set([norm(p.ref),norm(p.barcode)].filter(Boolean))];if(keys.some(k=>used.has(k)))throw Error('Référence ou code-barres déjà présent dans le stock ou le fichier : '+p.ref);
   for(const k of keys)used.add(k);ready.push(p);
  }catch(e){errors.push('Ligne '+(i+lineOffset+1)+' : '+e.message)}
 }
 if(!count)errors.push('Aucune pièce à importer.');
 return {ready,errors,count};
}
function loadExcelImport(){
 if(window.XLSX)return Promise.resolve();
 if(!excelLoading)excelLoading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/vendor/xlsx.full.min.js';let timer;const fail=()=>{clearTimeout(timer);script.remove();excelLoading=null;reject(Error('Lecteur Excel indisponible. Vérifiez la connexion au serveur ou utilisez un fichier CSV UTF-8.'))};script.onload=()=>{if(!window.XLSX){fail();return}clearTimeout(timer);resolve()};script.onerror=fail;timer=setTimeout(fail,15000);document.head.appendChild(script)});
 return excelLoading;
}
function mappingValue(){return Object.fromEntries(IMPORT_FIELDS.map(([key])=>[key,Number($('map_'+key).value)]))}
function renderImportPreview(){
 const plan=planImport(importRows,mappingValue(),db.parts,importLineOffset);
 $('importSummary').textContent=plan.ready.length+' référence(s) prête(s) · '+plan.errors.length+' erreur(s) · '+plan.count+' ligne(s) de pièces';
 $('importErrors').classList.toggle('success',!plan.errors.length&&plan.ready.length>0);
 $('importErrors').textContent=plan.errors.length?plan.errors.slice(0,15).join('\n')+(plan.errors.length>15?'\n… autres erreurs non affichées.':'')+'\nCorrigez les erreurs avant de confirmer.':'Aucune erreur détectée. Aucune fiche existante ne sera modifiée.';
 $('importPreview').innerHTML=plan.ready.length?'<table class="import-table"><thead><tr><th>Référence</th><th>Désignation</th><th>Code-barres</th><th>Stock</th><th>Seuil</th><th>Stock cible</th></tr></thead><tbody>'+plan.ready.slice(0,25).map(p=>'<tr><td>'+esc(p.ref)+'</td><td>'+esc(p.name)+'</td><td>'+esc(p.barcode)+'</td><td>'+p.stock+'</td><td>' +p.min+'</td><td>'+(p.target??'Auto : '+Orders.effectiveTarget(p))+'</td></tr>').join('')+'</tbody></table>'+(plan.ready.length>25?'<p class="note">25 premières pièces affichées.</p>':''):'';
 $('importConfirm').disabled=!!plan.errors.length||!plan.ready.length;
 return plan;
}
function prepareImportRows(rows){
 if(!Array.isArray(rows)||rows.length>MAX_IMPORT_ROWS+1)throw Error('Maximum 2 000 lignes de pièces par import.');
 let start=rows.findIndex(row=>Array.isArray(row)&&row.some(v=>strCell(v)!==''));if(start<0)throw Error('Fichier vide.');
 let header=rows[start].map(strCell);let width=Math.max(header.length,...rows.slice(start+1).map(row=>row.length));if(width>MAX_IMPORT_COLS)throw Error('Maximum 100 colonnes.');
 importHeaders=Array.from({length:width},(_,i)=>header[i]||'Colonne '+(i+1)+' (sans titre)');importRows=rows.slice(start+1);importLineOffset=start+1;
 const map=autoImportMap(header);
 $('importMapping').innerHTML=IMPORT_FIELDS.map(([key,label])=>'<div><label for="map_'+key+'">'+esc(label)+(['ref','name'].includes(key)?' *':'')+'</label><select id="map_'+key+'"><option value="-1">Non importé</option>'+importHeaders.map((v,i)=>'<option value="'+i+'"'+(map[key]===i?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select></div>').join('');
 if(account?.role!=='admin'){$('map_purchase').value='-1';$('map_purchase').disabled=true;}$('importMapping').querySelectorAll('select').forEach(el=>el.onchange=renderImportPreview);$('importConfig').hidden=false;renderImportPreview();
}
function resetImport(){importToken++;importRows=[];importHeaders=[];importBook=null;$('importConfig').hidden=true;$('importSheetWrap').hidden=true;$('importConfirm').disabled=true;$('importInfo').textContent='';$('importFile').value='';$('importChoose').disabled=false;$('importExample').disabled=false}
function readImportSheet(){
 const name=$('importSheet').value,ws=importBook?.Sheets[name];if(!ws||!ws['!ref'])throw Error('Feuille vide.');
 const range=window.XLSX.utils.decode_range(ws['!fullref']||ws['!ref']);if(range.e.r>=MAX_IMPORT_ROWS+1||range.e.c>=MAX_IMPORT_COLS)throw Error('Maximum 2 000 lignes de pièces et 100 colonnes.');
 for(const k of Object.keys(ws))if(k[0]!=='!'&&(ws[k]?.f||ws[k]?.t==='e'))throw Error('Cette feuille contient des formules ou des erreurs. Copiez-collez les valeurs dans une feuille vide avant l’import.');
 prepareImportRows(window.XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:'',blankrows:true,range:0}));
}
$('openImport').onclick=()=>{resetImport();$('importDialog').showModal()};
$('importDialog').addEventListener('close',resetImport);
$('importChoose').onclick=()=>$('importFile').click();
$('templateStock').onclick=()=>csv('modele-stock-vierge.csv',[IMPORT_FIELDS.map(f=>f[1])]);
$('importExample').onclick=()=>{
 resetImport();$('importInfo').textContent='Exemple fictif — aucune donnée ajoutée avant confirmation.';
 prepareImportRows([IMPORT_FIELDS.map(f=>f[1]),['DEMO-IMPORT-01','Joint de porte test','DEMOQR0001','Test','Modèle A','Joints','Bac 01','Fournisseur test','12,50','4','2','5','Exemple'],['DEMO-IMPORT-02','Bougie test','','Test','Modèle B','Allumage','Bac 02','Fournisseur test','25,00','2','2','4','Exemple']]);
};
$('importSheet').onchange=()=>{try{$('importConfig').hidden=true;$('importConfirm').disabled=true;readImportSheet();$('importInfo').textContent='Feuille : '+$('importSheet').value+' — vérifiez l’aperçu.'}catch(e){$('importInfo').textContent=e.message}};
$('importFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;resetImport();const token=importToken;$('importChoose').disabled=true;$('importExample').disabled=true;$('importInfo').textContent='Lecture de '+file.name+'…';
 try{
  if(file.size>8*1024*1024)throw Error('Fichier trop volumineux (8 Mo maximum).');
  const buf=await file.arrayBuffer();if(token!==importToken)return;
  if(/\.xlsx$/i.test(file.name)){await loadExcelImport();if(token!==importToken)return;importBook=window.XLSX.read(buf,{type:'array',sheetRows:MAX_IMPORT_ROWS+2,cellFormula:true,cellText:true,cellDates:false});if(!importBook.SheetNames.length)throw Error('Classeur vide.');$('importSheet').replaceChildren(...importBook.SheetNames.map(name=>{const el=document.createElement('option');el.value=name;el.textContent=name;return el}));$('importSheetWrap').hidden=importBook.SheetNames.length<2;readImportSheet()}
  else if(/\.(csv|tsv)$/i.test(file.name)){prepareImportRows(parseImportCSV(decodeImportCSV(buf)))}
  else throw Error('Format non accepté. Choisissez un fichier .xlsx ou .csv.');
  $('importInfo').textContent='Fichier : '+file.name+' — vérifiez l’aperçu.';
 }catch(e){if(token===importToken){$('importConfig').hidden=true;$('importConfirm').disabled=true;$('importInfo').textContent=e.message}}
 finally{if(token===importToken){$('importChoose').disabled=false;$('importExample').disabled=false}}
};
$('importConfirm').onclick=async()=>{if(writing)return;
 if(!persistent){$('importInfo').textContent='Connexion au serveur indisponible. Import annulé pour éviter de perdre des données.';return}
 try{
 const plan=renderImportPreview();if(plan.errors.length||!plan.ready.length)return;
 if(!confirm('Ajouter '+plan.ready.length+' nouvelle(s) référence(s) ? Les pièces existantes restent inchangées.'))return;
 const parts=plan.ready;await sendCommand({type:'import',parts});$('importDialog').close();$('search').value='';$('filter').value='all';setTab('stock');toast(parts.length+' pièce(s) importée(s)');
 }catch(e){$('importInfo').textContent='Import annulé : '+e.message}
};


/* Inventaire rapide : aucun comptage implicite ni stock écrasé sans confirmation. */
let inventoryPartDraft=false,inventoryCountId=null,inventoryExpected=null,inventorySeen=new Map(),sharedPartSession=null,sharedCountSession=null;
function nextInventoryRef(parts,moves){
 const used=new Set();let max=0;
 for(const raw of [...parts.flatMap(p=>[p.ref,p.barcode]),...moves.map(m=>m.ref)]){const k=norm(raw);if(!k)continue;used.add(k);const m=/^int-(\d{1,12})$/.exec(k);if(m)max=Math.max(max,Number(m[1]))}
 let n=max+1,ref;do{ref='INT-'+String(n++).padStart(6,'0')}while(used.has(norm(ref)));return ref
}
function inventoryQuantity(raw){const text=String(raw??'').trim();if(!/^\d+$/.test(text))throw Error('Saisissez une quantité entière, y compris 0 si le stock est vide.');const n=Number(text);if(!Number.isSafeInteger(n)||n>1000000000)throw Error('Quantité trop grande.');return n}
function planInventoryCount(p,expected,raw){if(!p)throw Error('Cette pièce n’existe plus.');if(p.stock!==expected)throw Error('Le stock a changé depuis l’ouverture. Fermez puis recommencez le comptage.');const qty=inventoryQuantity(raw);return {qty,delta:qty-p.stock}}
function recordInventory(p,kind){
 const previous=inventorySeen.get(p.id);inventorySeen.set(p.id,{id:p.id,ref:p.ref,name:p.name,stock:p.stock,kind:previous?.kind==='new'?'new':kind,at:Date.now()});renderInventory();
}
function renderInventory(){
 const recent=[...inventorySeen.values()].sort((a,b)=>b.at-a.at);const created=recent.filter(p=>p.kind==='new').length;$('inventoryTotal').textContent=recent.length;$('inventoryBreakdown').textContent=created+' nouvelle(s) · '+(recent.length-created)+' recomptée(s)';
 $('inventoryRecent').innerHTML=recent.length?recent.slice(0,15).map(p=>'<div class="inventory-row"><div><strong>'+esc(p.ref)+'</strong><div class="sub">'+esc(p.name)+'</div></div><strong>'+p.stock+'</strong></div>').join(''):'<p class="note">Aucune pièce traitée.</p>';
 if(!$('inventorySearchWrap').hidden)renderInventorySearch();
}
function renderInventorySearch(){
 const q=norm($('inventorySearch').value);const matches=db.parts.filter(p=>!q||norm([p.ref,p.barcode,p.name,p.brand,p.model,p.location].join(' ')).includes(q)).sort((a,b)=>a.name.localeCompare(b.name,'fr'));
 $('inventoryMatches').innerHTML=matches.length?matches.slice(0,30).map(p=>'<div class="inventory-row"><div><strong>'+esc(p.name)+'</strong><div class="sub">'+esc(p.ref)+' · '+p.stock+' en stock'+(inventorySeen.has(p.id)?' · déjà comptée':'')+'</div></div><button type="button" data-count-id="'+esc(p.id)+'">Compter</button></div>').join('')+(matches.length>30?'<p class="note">Affinez la recherche (30 premiers résultats).</p>':''):'<p class="note">Aucune pièce trouvée.</p>';
}
function startInventory(){
 if(getActiveInventory()){setTab('sharedInventory');sharedMessage('Un inventaire partagé est en cours. Utilisez cet onglet pour comptabiliser vos références.');return}
 if(!persistent){alert('Connexion au serveur indisponible. Exportez une sauvegarde avant de commencer.');return}
 inventorySeen=new Map();$('inventorySearchWrap').hidden=true;$('inventorySearch').value='';renderInventory();$('inventoryDialog').showModal();
}
function openInventoryCount(pid,shared=false){
 const p=db.parts.find(x=>x.id===pid);if(!p)return;
 const s=shared?getActiveInventory():null;
 if(shared){
  if(!s){sharedMessage('Aucun inventaire ouvert. Actualisez.');return}
  if(s.entries.some(e=>e.partId===pid&&!e.reopened)){sharedMessage('Déjà comptée : '+p.ref+' — '+p.name+'. Aucun mouvement enregistré.');return}
 }else if(!$('inventoryDialog').open)return;
 sharedCountSession=s?.id??null;inventoryCountId=p.id;inventoryExpected=p.stock;$('inventoryCountForm').reset();$('inventoryName').textContent=p.name;$('inventoryDetails').textContent=[p.ref,p.brand,p.model,p.location].filter(Boolean).join(' · ');setImage($('inventoryPhoto'),p.photo);showStockResult($('inventoryCurrent'),p);$('inventoryRepeat').hidden=shared||!inventorySeen.has(pid);$('inventoryActual').value='';$('inventoryError').textContent='';updateInventoryDelta();$('inventoryCountDialog').showModal()
}
function updateInventoryDelta(){
 const el=$('inventoryDelta');el.dataset.change='no';
 try{const p=db.parts.find(x=>x.id===inventoryCountId);const result=planInventoryCount(p,inventoryExpected,$('inventoryActual').value);el.dataset.change=result.delta?'yes':'no';el.textContent=result.delta?'Ajustement de stock : '+(result.delta>0?'+':'')+result.delta+' → '+result.qty+' en stock.':'Quantité conforme. Aucun mouvement de stock.'}catch(e){el.textContent=$('inventoryActual').value?e.message:'Indiquez le nombre de pièces présentes.'}
}
$('inventoryStart').onclick=startInventory;
$('inventoryScan').onclick=()=>openScan('inventory');
$('inventoryNew').onclick=()=>openPart(null,'',true);
$('inventoryFind').onclick=()=>{$('inventorySearchWrap').hidden=false;renderInventorySearch();$('inventorySearch').focus()};
$('inventorySearch').oninput=renderInventorySearch;
$('inventoryMatches').onclick=e=>{const b=e.target.closest('button[data-count-id]');if(b)openInventoryCount(b.dataset.countId)};
$('inventoryActual').oninput=updateInventoryDelta;
$('inventoryCountForm').addEventListener('submit',async e=>{
 e.preventDefault();if(writing)return;try{
 if(!persistent)throw Error('Connexion au serveur indisponible : inventaire annulé.');
 const p=db.parts.find(x=>x.id===inventoryCountId),result=planInventoryCount(p,inventoryExpected,$('inventoryActual').value);
 if(result.delta){
 if(!confirm('Remplacer le stock de '+p.stock+' par '+result.qty+' pièce(s) ? Ajustement : '+(result.delta>0?'+':'')+result.delta+'.'))return;
 }
 const sid=sharedCountSession;
 if(sid&&getActiveInventory()?.id!==sid)throw Error('Inventaire fermé. Revenez à l’onglet Inventaire.');
 await sendCommand({type:sid?'inventory-count':'count',...(sid?{inventoryId:sid}:{}),partId:p.id,expectedStock:inventoryExpected,actual:result.qty,note:$('inventoryNote').value.trim()});
 const updated=db.parts.find(x=>x.id===p.id);sharedCountSession=null;$('inventoryCountDialog').close();
 if(sid){sharedMessage('Comptage enregistré : '+updated.ref+' · '+updated.stock+' pièce(s).',true);openScan('sharedInventory')}
 else{recordInventory(updated,'count');openScan('inventory')}
 }catch(err){$('inventoryError').textContent=err.message}
});


/* Inventaire partagé : suivi durable dans la même transaction que le stock. */
function getActiveInventory(){return (db.inventories??[]).find(s=>s.status==='open')??null}
function sharedMessage(message,ok=false){$('sharedStatus').textContent=message;$('sharedStatus').classList.toggle('success',ok)}
let sharedExportBusy=false;
function clearSharedInventoryUI(){
 sharedExportBusy=false;$('sharedExport').disabled=false;$('sharedExportCsv').disabled=false;
 $('sharedSearch').value='';$('sharedFilter').value='pending';$('sharedReportChoice').replaceChildren();$('sharedRows').replaceChildren();$('sharedReportSummary').textContent='';sharedMessage('');
}
function inventoryDone(s){return new Map(s.entries.filter(e=>!e.reopened).map(e=>[e.partId,e]))}
function inventoryReportRows(s,parts){
 const counted=inventoryDone(s);
 const pending=s.status==='open'?parts.filter(p=>!counted.has(p.id)).map(p=>({...p,partId:p.id})):s.remaining;
 const rows=[['Inventaire','Statut','Référence','Désignation','Marque','Emplacement','Type','Stock avant comptage','Quantité comptée','Écart','Compté par','Date / heure','Commentaire','Remis à compter par','Motif recomptage','Date recomptage','Motif arrêt']];
 for(const e of s.entries)rows.push([s.name,s.status,e.ref,e.name,e.brand,e.location,e.reopened?'Recomptage demandé':e.kind==='new'?'Nouvelle référence':'Comptage',e.before,e.actual,e.delta,e.actorName,e.at,e.note,e.reopened?.actorName??'',e.reopened?.reason??'',e.reopened?.at??'',s.closed?.reason??'']);
 for(const p of pending)rows.push([s.name,s.status,p.ref,p.name,p.brand,p.location,'Non comptée',p.stock,'','','','','','','','',s.closed?.reason??'']);
 return rows;
}
// Read-only inventory export. Excel wall-clock serials in Europe/Brussels; UTC retained for audit.
const inventoryReportStatus=s=>({open:'En cours',completed:'Terminé',stopped:'Arrêté incomplet'}[s]??'Inconnu');
const inventoryExcelDateFormat='dd/mm/yyyy hh:mm:ss';
function inventoryExcelDate(iso){
 if(!iso)return null;
 const d=new Date(iso);if(!Number.isFinite(d.getTime()))throw Error('Date d’inventaire invalide.');
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value]));
 return (Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second,d.getUTCMilliseconds())-Date.UTC(1899,11,30))/86400000;
}
function inventoryReportData(s,parts){
 const valid=s.entries.filter(e=>!e.reopened),counted=new Set(valid.map(e=>e.partId));
 const pending=s.status==='open'?parts.filter(p=>!counted.has(p.id)):s.remaining;
 function sum(rows,key){
  const n=rows.reduce((a,e)=>a+e[key],0);
  if(!Number.isSafeInteger(n)||Math.abs(n)>999999999999999)throw Error('Total trop élevé pour Excel.');
  return n;
 }
 const current={before:sum(valid,'before'),actual:sum(valid,'actual'),delta:sum(valid,'delta')};
 const corrections=s.entries.filter(e=>e.kind==='count'),newEntries=s.entries.filter(e=>e.kind==='new');
 return {valid,pending,current,adjusted:corrections.filter(e=>e.delta!==0).length,reopened:s.entries.length-valid.length,correctionDelta:sum(corrections,'delta'),newUnits:sum(newEntries,'actual'),allDelta:sum(s.entries,'delta'),newCount:newEntries.length};
}
function inventoryReportWidths(rows,minimum,maximum){
 return minimum.map((n,i)=>({wch:Math.max(n,Math.min(maximum[i]??48,rows.reduce((m,r)=>Math.max(m,String(r[i]??'').split('\n').reduce((a,b)=>Math.max(a,b.length),0)+2),n)))}));
}
function buildInventoryWorkbook(XLSX,s,parts,exportedAt){
 const data=inventoryReportData(s,parts),status=inventoryReportStatus(s.status);
 const rows=[['Inventaire','Statut','Référence','Désignation','Marque','Emplacement','Type','Stock avant / relevé','Quantité comptée','Écart','Compté par','Date / heure belge','Commentaire','Remis à compter par','Motif recomptage','Date recomptage (BE)','Motif arrêt','Comptage UTC','Recomptage UTC']];
 for(const e of s.entries){
  const kind=e.kind==='new'?'Nouvelle référence':'Comptage';
  rows.push([s.name,status,String(e.ref),e.name,e.brand,e.location,e.reopened?kind+' — recomptage demandé':kind,e.before,e.actual,e.delta,e.actorName,inventoryExcelDate(e.at),e.note,e.reopened?.actorName??'',e.reopened?.reason??'',inventoryExcelDate(e.reopened?.at),s.closed?.reason??'',e.at,e.reopened?.at??'']);
 }
 for(const p of data.pending)rows.push([s.name,status,String(p.ref),p.name,p.brand,p.location,'Non comptée',p.stock,null,null,'',null,'','','',null,s.closed?.reason??'','','']);
 const ws=XLSX.utils.aoa_to_sheet(rows),end=rows.length;
 for(let n=2;n<=end;n++){
  for(const col of ['L','P'])if(ws[col+n]?.t==='n')ws[col+n].z=inventoryExcelDateFormat;
  if(ws['J'+n]?.t==='n')ws['J'+n].z='+0;-0;0';
 }
 ws['!autofilter']={ref:'A1:S'+end};
 XLSX.utils.sheet_add_aoa(ws,[['','','','Totaux — derniers comptages validés','','','Hors recomptages et non comptées',data.current.before,data.current.actual,data.current.delta]],{origin:'A'+(end+2)});
 ws['J'+(end+2)].z='+0;-0;0';
 ws['!cols']=inventoryReportWidths(rows,[25,19,18,30,15,20,26,22,20,10,20,23,24,24,26,23,22,28,28],[48,24,45,58,27,42,45,26,24,12,35,25,60,35,60,25,50,31,31]);
 const summary=[
  ['Indicateur','Valeur','Précision'],
  ['Inventaire',s.name],
  ['Statut',status],
  ['Ouvert par',s.opened.actorName],
  ['Ouvert le (heure belge)',inventoryExcelDate(s.opened.at)],
  ['Clôturé / arrêté par',s.closed?.actorName??''],
  ['Clôturé / arrêté le (heure belge)',inventoryExcelDate(s.closed?.at)],
  ['Motif arrêt',s.closed?.reason??''],
  ['Rapport établi le (heure belge)',inventoryExcelDate(exportedAt)],
  ['Références dans le périmètre',data.valid.length+data.pending.length],
  ['Références comptées',data.valid.length],
  ['Références non comptées',data.pending.length],
  ['Progression',data.valid.length+data.pending.length?data.valid.length/(data.valid.length+data.pending.length):null],
  ['Stock avant les derniers comptages',data.current.before,'Dernier comptage valide par référence ; hors non comptées.'],
  ['Quantité des derniers comptages',data.current.actual,'Dernier comptage valide par référence ; ce n’est pas le stock actuel.'],
  ['Écart des derniers comptages',data.current.delta,'Quantité comptée moins stock avant ce comptage.'],
  ['Corrections de comptage enregistrées',data.adjusted,'Nombre de corrections non nulles, y compris les recomptages.'],
  ['Comptages remis à compter',data.reopened,'Les anciens comptages restent visibles dans Comptages.'],
  ['Nouvelles références enregistrées',data.newCount],
  ['Écart cumulé des corrections',data.correctionDelta,'Toutes les corrections de comptage, hors créations.'],
  ['Stock initial des nouvelles références',data.newUnits,'Quantités lors de leur création en inventaire.'],
  ['Variation totale liée à l’inventaire',data.allDelta,'Corrections cumulées + stock initial des créations.'],
  ['Fuseau horaire','Europe/Brussels','Les horodatages UTC d’origine sont conservés dans Comptages.'],
  ['Lecture du rapport','Instantané','Les mouvements ordinaires ultérieurs ne modifient pas les comptages archivés.'],
  ['Références non comptées','Sans correction','Le stock relevé est celui de l’export (inventaire ouvert) ou de l’arrêt incomplet.']
 ];
 const ss=XLSX.utils.aoa_to_sheet(summary);
 for(const n of [5,7,9])if(ss['B'+n]?.t==='n')ss['B'+n].z=inventoryExcelDateFormat;
 if(ss.B13?.t==='n')ss.B13.z='0%';
 for(const n of [16,20,22])ss['B'+n].z='+0;-0;0';
 ss['!cols']=[{wch:44},{wch:42},{wch:82}];
 const book=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book,ss,'Synthèse');
 XLSX.utils.book_append_sheet(book,ws,'Comptages');
 return book;
}

function renderSharedInventory(){
 const s=getActiveInventory();$('sharedQuickNote').textContent=s?'Un inventaire partagé est en cours. Pour un comptage, utilisez son onglet.':'';
 if($('sharedInventory').hidden)return;
 const isAdmin=account?.role==='admin',done=s?inventoryDone(s):new Map();
 $('sharedNoActive').hidden=!!s;$('sharedActive').hidden=!s;$('sharedStart').hidden=!isAdmin;$('sharedAdmin').hidden=!isAdmin;
 if(s){
  const remaining=db.parts.length-done.size;
  $('sharedName').textContent=s.name;$('sharedProgress').textContent=done.size+' / '+db.parts.length+' références comptées · '+remaining+' restantes';
  $('sharedProgressBar').max=Math.max(1,db.parts.length);$('sharedProgressBar').value=done.size;
  $('sharedClose').disabled=remaining!==0;$('sharedClose').title=remaining?'Toutes les références doivent être comptées.':'';
  $('sharedStarted').textContent='Ouvert par '+s.opened.actorName+' · '+new Date(s.opened.at).toLocaleString('fr-BE');
  const q=norm($('sharedSearch').value),f=$('sharedFilter').value;
  const rows=db.parts.filter(p=>(f==='all'||(f==='counted'?done.has(p.id):!done.has(p.id)))&&(!q||norm([p.ref,p.barcode,p.name,p.brand,p.model,p.category,p.location].join(' ')).includes(q))).slice().sort((a,b)=>a.location.localeCompare(b.location,'fr',{numeric:true})||a.name.localeCompare(b.name,'fr'));
  $('sharedRows').innerHTML=rows.length?rows.map(p=>{
   const e=done.get(p.id),sign=e&&e.delta>0?'+':'';
   return '<div class="inventory-row shared-row"><div class="partinfo"><strong>'+esc(p.name)+'</strong><div class="sub">'+esc([p.ref,p.brand,p.location].filter(Boolean).join(' · '))+'</div><div class="sub">'+(e?'Comptée : '+e.actual+' · '+esc(e.actorName)+' · Écart '+sign+e.delta:'À compter')+'</div></div>'+(e?(isAdmin?'<button class="outline" type="button" data-shared-reopen="'+esc(p.id)+'">Recompter</button>':'<span class="shared-ok">Comptée</span>'):'<button type="button" class="primary" data-shared-count="'+esc(p.id)+'">Compter</button>')+'</div>';
  }).join(''):'<p class="note">Aucune référence dans cette liste.</p>';
 }else{$('sharedRows').replaceChildren()}
 const select=$('sharedReportChoice'),previous=select.value,sessions=(db.inventories??[]).slice().reverse();
 const opts=sessions.map(x=>{const el=document.createElement('option');el.value=x.id;el.textContent=x.name+' — '+({open:'En cours',completed:'Terminé',stopped:'Arrêté incomplet'}[x.status]);return el});
 select.replaceChildren(...opts);
 if(sessions.some(x=>x.id===previous))select.value=previous;
 $('sharedReport').hidden=!sessions.length;
 updateSharedReportSummary();
}
function updateSharedReportSummary(){
 const s=(db.inventories??[]).find(x=>x.id===$('sharedReportChoice').value);
 if(!s){$('sharedReportSummary').textContent='';return}
 const done=inventoryDone(s),pending=s.status==='open'?db.parts.length-done.size:s.remaining.length,adjusted=s.entries.filter(e=>e.delta!==0).length;
 $('sharedReportSummary').textContent=done.size+' référence(s) comptée(s) · '+pending+' non comptée(s) · '+adjusted+' ajustement(s)'+(s.closed?.reason?' · Motif arrêt : '+s.closed.reason:'');
}
function readyShared(){
 if(!account||!persistent||needsRefresh||revision===null||writing||refreshing){sharedMessage('Actualisez le stock ou réessayez après la synchronisation.');return false}return true;
}
async function runShared(command,message){
 if(!readyShared())return;
 try{await sendCommand(command);sharedMessage(message,true)}catch(e){if(account)sharedMessage(e.message)}
}
$('sharedStart').onclick=()=>{
 if(account?.role!=='admin'||getActiveInventory()||!readyShared())return;
 const name=prompt('Nom de l’inventaire','Inventaire magasin '+new Date().toLocaleDateString('fr-BE'));
 if(name===null||!name.trim())return;
 void runShared({type:'inventory-open',name:name.trim()},'Inventaire ouvert pour tous les utilisateurs.');
};
$('sharedScan').onclick=()=>{if(getActiveInventory()&&readyShared())openScan('sharedInventory')};
$('sharedNew').onclick=()=>{if(getActiveInventory()&&readyShared())openPart(null,'','shared')};
$('sharedSearch').oninput=renderSharedInventory;$('sharedFilter').onchange=renderSharedInventory;
$('sharedRows').onclick=e=>{
 const b=e.target.closest('button'),s=getActiveInventory();if(!b||!s||!readyShared())return;
 if(b.dataset.sharedCount)openInventoryCount(b.dataset.sharedCount,true);
 else if(b.dataset.sharedReopen&&account?.role==='admin'){
  const reason=prompt('Motif du recomptage (obligatoire). Le stock déjà ajusté n’est pas annulé.');
  if(reason===null||!reason.trim())return;
  void runShared({type:'inventory-reopen',inventoryId:s.id,partId:b.dataset.sharedReopen,reason:reason.trim()},'Référence remise à compter. Les mouvements précédents sont conservés.');
 }
};
$('sharedClose').onclick=()=>{
 const s=getActiveInventory();if(!s||account?.role!=='admin'||!readyShared()||inventoryDone(s).size!==db.parts.length)return;
 if(confirm('Clôturer définitivement cet inventaire complet ? Les comptages et le rapport seront conservés.'))void runShared({type:'inventory-close',inventoryId:s.id},'Inventaire terminé. Le rapport est disponible.');
};
$('sharedStop').onclick=()=>{
 const s=getActiveInventory();if(!s||account?.role!=='admin'||!readyShared())return;
 const reason=prompt('Arrêt définitif sans terminer : les corrections déjà enregistrées ne seront PAS annulées. Motif obligatoire :');
 if(reason===null||!reason.trim())return;
 if(confirm('Confirmer l’arrêt incomplet ? Les références non comptées apparaîtront dans le rapport.'))void runShared({type:'inventory-stop',inventoryId:s.id,reason:reason.trim()},'Inventaire arrêté incomplet. Les comptages sont conservés.');
};
$('sharedReportChoice').onchange=updateSharedReportSummary;
async function exportInventoryReport(format){
 const id=$('sharedReportChoice').value;
 if(!id||sharedExportBusy||!readyShared())return;
 const epoch=authEpoch,active=()=>epoch===authEpoch&&!!account&&!$('sharedInventory').hidden&&$('sharedReportChoice').value===id;
 sharedExportBusy=true;$('sharedExport').disabled=true;$('sharedExportCsv').disabled=true;
 sharedMessage('Préparation du rapport…',true);
 try{
  if(format==='xlsx')await loadExcelImport();
  if(!active())return;
  const snapshot=await requestApi('stock');if(!active())return;
  const state=validate(snapshot.state),s=(state.inventories??[]).find(x=>x.id===id);
  if(!s)throw Error('Inventaire indisponible. Actualisez la liste.');
  const at=new Date().toISOString();
  if(format==='xlsx'){
   const book=buildInventoryWorkbook(window.XLSX,s,state.parts,at),bytes=window.XLSX.write(book,{bookType:'xlsx',type:'array',compression:true});
   if(!active())return;
   download('inventaire-'+day()+'.xlsx',bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }else csv('inventaire-'+day()+'.csv',inventoryReportRows(s,state.parts));
  sharedMessage('Rapport préparé. Aucun mouvement de stock créé.',true);
 }catch(e){if(epoch!==authEpoch||!account)return;if(e.status===401)lockApp('Session expirée.');else if(active())sharedMessage(e.message||'Export impossible.')}
 finally{if(epoch===authEpoch){sharedExportBusy=false;$('sharedExport').disabled=false;$('sharedExportCsv').disabled=false}}
}
$('sharedExport').onclick=()=>exportInventoryReport('xlsx');
$('sharedExportCsv').onclick=()=>exportInventoryReport('csv');

function showUsers(){
 const panel=$('usersList');panel.replaceChildren();
 for(const user of usersCache){
  const line=document.createElement('div');line.style.cssText='display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px;border-bottom:1px solid var(--line);flex-wrap:wrap';
  const info=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('p');
  name.textContent=user.name+(user.id===account?.id?' (vous)':'');meta.className='note';meta.textContent=user.login+' · '+(user.role==='admin'?'Administrateur':'Collaborateur')+' · '+(user.active?'Actif':'Désactivé');
  info.append(name,meta);line.append(info);
  if(user.id!==account?.id){const button=document.createElement('button');button.type='button';button.textContent='Modifier';button.className='outline';button.onclick=()=>openUser(user);line.append(button)}
  panel.append(line);
 }
}
async function loadUsers(){
 if(account?.role!=='admin'||loadingUsers)return;
 const epoch=authEpoch;loadingUsers=true;$('usersStatus').textContent='Chargement…';
 try{const data=await requestApi('users');if(epoch!==authEpoch||account?.role!=='admin')return;if(!Array.isArray(data.users))throw Error('Liste invalide.');usersCache=data.users;showUsers();$('usersStatus').textContent=''}
 catch(e){if(epoch!==authEpoch)return;if(e.status===401)lockApp('Session expirée.');else{$('usersStatus').textContent=e.message;usersCache=[];showUsers()}}
 finally{if(epoch===authEpoch)loadingUsers=false}
}
function openUser(user=null){
 if(account?.role!=='admin'||writing||user?.id===account.id)return;
 editingUser=user?.id??null;$('userForm').reset();$('userError').textContent='';
 $('userTitle').textContent=user?'Modifier le compte':'Nouvel utilisateur';
 $('userLogin').value=user?.login??'';$('userLogin').readOnly=!!user;$('userName').value=user?.name??'';
 $('userRole').value=user?.role??'collaborator';$('userActive').value=user?.active===false?'no':'yes';$('userActive').disabled=!user;
 $('userPassword').required=!user;$('userPasswordLabel').textContent=user?'Nouveau mot de passe (facultatif)':'Mot de passe initial *';$('userDialog').showModal();
}
$('newUser').onclick=()=>openUser();$('reloadUsers').onclick=loadUsers;
$('userDialog').addEventListener('close',()=>{$('userPassword').value='';editingUser=null});
$('userForm').addEventListener('submit',async e=>{
 e.preventDefault();if(writing||account?.role!=='admin')return;
 const user=editingUser?usersCache.find(u=>u.id===editingUser):null;
 if(editingUser&&!user){$('userError').textContent='Actualisez la liste des utilisateurs.';return}
 const cmd={type:user?'update':'create',id:user?.id,login:$('userLogin').value.trim(),name:$('userName').value.trim(),role:$('userRole').value,active:$('userActive').value==='yes',password:$('userPassword').value};
 if(user&&((user.active&&!cmd.active)||user.role!==cmd.role||cmd.password)&&!confirm('Confirmer la modification ? Les sessions de ce compte peuvent être déconnectées.'))return;
 const epoch=authEpoch;writing=true;$('userError').textContent='Enregistrement…';
 try{await requestApi('users',cmd);if(epoch!==authEpoch)return;$('userDialog').close();toast(user?'Compte modifié':'Compte créé');await loadUsers()}
 catch(err){if(epoch!==authEpoch)return;if(err.status===401)lockApp('Session expirée.');else $('userError').textContent=err.message||'Enregistrement non confirmé. Actualisez la liste. '}
 finally{$('userPassword').value='';if(epoch===authEpoch)writing=false}
});
$('ownPasswordOpen').onclick=()=>{if(!account||writing)return;$('ownPasswordForm').reset();$('ownPasswordError').textContent='';$('ownPasswordDialog').showModal()};
$('ownPasswordDialog').addEventListener('close',()=>$('ownPasswordForm').reset());
$('ownPasswordForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!account||writing)return;
 if($('ownNew').value!==$('ownConfirm').value){$('ownPasswordError').textContent='Les mots de passe ne correspondent pas.';return}
 writing=true;const epoch=authEpoch;
 try{await requestApi('password',{current:$('ownCurrent').value,password:$('ownNew').value});if(epoch===authEpoch)lockApp('Mot de passe modifié. Reconnectez-vous.')}
 catch(err){if(epoch!==authEpoch)return;if(err.status===401)lockApp('Session expirée.');else $('ownPasswordError').textContent=err.message||'Modification non confirmée.'}
 finally{$('ownPasswordForm').reset();if(epoch===authEpoch)writing=false}
});
function showBackups(){
 const panel=$('backupList');panel.replaceChildren();
 const labels={daily:'Quotidienne',monthly:'Mensuelle',manual:'Manuelle',safety:'Avant restauration'};
 for(const item of backupCache){
  const row=document.createElement('div');row.style.cssText='display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #d5e0e0;flex-wrap:wrap';
  const info=document.createElement('div'),title=document.createElement('strong'),meta=document.createElement('p');
  title.textContent=labels[item.kind]||item.kind;meta.className='note';meta.textContent=item.name+' · '+new Date(item.createdAt).toLocaleString('fr-BE')+' · '+Math.max(1,Math.ceil(item.bytes/1024))+' Ko';info.append(title,meta);row.append(info);
  const buttons=document.createElement('div');buttons.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
  const downloadButton=document.createElement('button');downloadButton.type='button';downloadButton.className='outline';downloadButton.textContent='Télécharger';downloadButton.onclick=()=>{if(account?.role!=='admin')return;const a=document.createElement('a');a.href='/api/backups/file?name='+encodeURIComponent(item.name);a.download=item.name;document.body.appendChild(a);a.click();a.remove()};
  const restore=document.createElement('button');restore.type='button';restore.className='outline';restore.textContent='Restaurer';restore.onclick=()=>{if(account?.role!=='admin'||writing)return;restoreSelection=item.name;$('restoreBackupForm').reset();$('restoreBackupName').textContent=item.name;$('restoreBackupError').textContent='';$('restoreBackupDialog').showModal()};
  buttons.append(downloadButton,restore);row.append(buttons);panel.append(row);
 }
}
async function loadBackups(){
 if(account?.role!=='admin'||loadingBackups)return;
 const epoch=authEpoch;loadingBackups=true;$('backupStatus').textContent='Chargement…';
 try{
  const data=await requestApi('backups');if(epoch!==authEpoch||account?.role!=='admin')return;
  if(!Array.isArray(data.backups))throw Error('Liste invalide.');
  backupCache=data.backups;showBackups();$('backupStatus').textContent=(data.lastError?data.lastError+' — ':'')+backupCache.length+' sauvegarde(s) disponible(s).';
  const fmt=v=>v?.at?' · '+new Date(v.at).toLocaleString('fr-BE'):'';
  $('localBackupStatus').textContent='Locale (dernière vérification) : '+(data.local?(data.local.state==='ok'?'OK — ':'Échec — ')+(data.local.message||'')+fmt(data.local):'première exécution planifiée à 02:00.');
  $('nasBackupStatus').textContent='NAS (dernière exécution) : '+(data.nas?(data.nas.state==='ok'?'OK — ':'Échec — ')+(data.nas.message||'')+fmt(data.nas):'non configuré ou aucune copie encore exécutée.');
 }catch(e){if(epoch!==authEpoch)return;if(e.status===401)lockApp('Session expirée.');else{$('backupStatus').textContent=e.message;$('localBackupStatus').textContent='État local indisponible.';$('nasBackupStatus').textContent='État NAS indisponible.';backupCache=[];showBackups()}}
 finally{if(epoch===authEpoch)loadingBackups=false}
}
$('backupRefresh').onclick=loadBackups;
$('fullBackup').onclick=async()=>{
 if(account?.role!=='admin'||writing)return;const epoch=authEpoch;writing=true;$('backupStatus').textContent='Création et vérification de la sauvegarde…';
 try{await requestApi('backups',{});if(epoch!==authEpoch)return;toast('Sauvegarde vérifiée');await loadBackups()}
 catch(e){if(epoch!==authEpoch)return;if(e.status===401)lockApp('Session expirée.');else $('backupStatus').textContent=e.message||'Sauvegarde non confirmée. Actualisez la liste.'}
 finally{if(epoch===authEpoch)writing=false}
};
$('restoreBackupDialog').addEventListener('close',()=>{$('restoreBackupForm').reset();restoreSelection=null});
$('restoreBackupForm').addEventListener('submit',async e=>{
 e.preventDefault();if(account?.role!=='admin'||writing||!restoreSelection)return;
 if($('restoreConfirm').value!=='RESTAURER'){$('restoreBackupError').textContent='Écrivez RESTAURER.';return}
 const epoch=authEpoch;writing=true;$('restoreBackupError').textContent='Vérification et restauration…';
 try{const r=await requestApi('backups/restore',{name:restoreSelection,password:$('restorePassword').value,confirmation:$('restoreConfirm').value});if(epoch!==authEpoch)return;lockApp('Restauration réussie. Reconnectez-vous. Copie de sécurité : '+r.safety)}
 catch(err){if(epoch!==authEpoch)return;if(err.status===401)lockApp('Session expirée. Reconnectez-vous et vérifiez le stock.');else $('restoreBackupError').textContent=err.message||'Restauration non confirmée. Ne recommencez pas avant vérification.'}
 finally{$('restorePassword').value='';if(epoch===authEpoch)writing=false}
});

/* Catalogue constructeurs — indépendant du stock réel. */
let makerFieldToken=0,makerQueryToken=0,makerImportToken=0,makerBook=null,makerPlan=null;
const makerFields=['name','brand','model','category','notes'];
const makerEl=(tag,value='',cls='')=>{const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;return el};
function makerButton(label,action){const b=makerEl('button',label,'outline');b.type='button';b.onclick=action;return b}
function makerSearch(query,exact=false){return requestApi('manufacturers?q='+encodeURIComponent(query)+(exact?'&exact=1':''))}
function resetMakerPart(isEdit){makerFieldToken++;$('makerPartArea').hidden=isEdit;$('makerPartStatus').textContent='';$('makerPartChoices').replaceChildren()}
function makerStockMatch(p){const keys=[p.ref,p.barcode].filter(Boolean).map(norm);return db.parts.find(x=>[x.ref,x.barcode].filter(Boolean).some(c=>keys.includes(norm(c))))??null}
function openMakerExisting(p){
 const inv=inventoryPartDraft,shared=!!sharedPartSession;
 if($('partDialog').open){if(!confirm('Ouvrir la fiche existante '+p.ref+' ? Le brouillon de nouvelle fiche sera abandonné.'))return;$('partDialog').close()}
 if(inv){openInventoryCount(p.id,shared);return}openPart(p.id);
}
function chooseMaker(p,automatic=false){
 if(!$('partDialog').open||editing)return;
 const existing=makerStockMatch(p);
 if(existing){
  if(norm(existing.brand)&&norm(existing.brand)!==norm(p.brand)){$('makerPartStatus').textContent='Ce code est déjà utilisé en stock par une autre marque ('+existing.brand+'). Vérifiez les références : aucune fiche ne sera remplacée.';return}
  $('makerPartStatus').textContent='Cette référence existe déjà dans le stock.';$('makerPartChoices').replaceChildren(makerButton('Ouvrir la fiche '+existing.ref,()=>openMakerExisting(existing)));return;
 }
 const conflicts=makerFields.some(k=>$(k).value.trim()&&norm($(k).value)!==norm(p[k]));
 if(automatic&&conflicts)return;
 if(conflicts&&!confirm('Remplacer uniquement la désignation, la marque, les modèles, la catégorie et les notes par les informations constructeur ?'))return;
 $('ref').value=p.ref;if(p.barcode&&!$('barcode').value.trim())$('barcode').value=p.barcode;
 for(const k of makerFields)$(k).value=p[k]??'';
 $('makerPartStatus').textContent='Référence constructeur trouvée. Vérifiez le modèle et la série, puis indiquez la quantité réelle et l’emplacement. Prix facultatif.';$('makerPartChoices').replaceChildren();
}
function presentMakerMatches(result,allowAuto){
 $('makerPartChoices').replaceChildren();
 if(!result.matched){$('makerPartStatus').textContent='Référence absente du catalogue. Vous pouvez compléter la fiche manuellement.';return}
 $('makerPartStatus').textContent=result.matched+' référence(s) constructeur trouvée(s).';
 if(result.matched===1&&allowAuto&&!makerFields.some(k=>$(k).value.trim()&&norm($(k).value)!==norm(result.items[0][k]))){chooseMaker(result.items[0],true);return}
 for(const p of result.items){const row=makerEl('div','','photo-box');row.append(makerEl('strong',p.brand+' · '+p.ref+' — '+p.name));if(p.model)row.append(makerEl('p',p.model,'note'));row.append(makerButton('Utiliser cette référence',()=>chooseMaker(p)));$('makerPartChoices').append(row)}
 if(result.matched>result.items.length)$('makerPartStatus').textContent+=' Affinez la recherche dans le catalogue.';
}
async function lookupMakerPart(field='ref'){
 if(editing||!account||!$('partDialog').open)return;const code=$(field).value.trim();if(!code){$('makerPartStatus').textContent='Saisissez une référence ou un code-barres.';return}
 const existing=lookupScannedPart(code,db.parts);
 if(existing){makerFieldToken++;$('makerPartStatus').textContent='Référence déjà présente : '+existing.brand+' · '+existing.name;$('makerPartChoices').replaceChildren(makerButton('Ouvrir la fiche existante',()=>openMakerExisting(existing)));return}
 const token=++makerFieldToken,epoch=authEpoch;$('makerPartChoices').replaceChildren();$('makerPartStatus').textContent='Recherche constructeur…';
 try{const result=await makerSearch(code,true);if(token!==makerFieldToken||epoch!==authEpoch||!$('partDialog').open||editing||$(field).value.trim()!==code)return;presentMakerMatches(result,true)}
 catch(e){if(token!==makerFieldToken||epoch!==authEpoch||!$('partDialog').open)return;if(e.status===401){lockApp('Session expirée. Reconnectez-vous.');return}$('makerPartStatus').textContent='Catalogue indisponible : '+e.message}
}
for(const field of ['ref','barcode']){
 $(field).addEventListener('input',()=>{if(editing)return;makerFieldToken++;$('makerPartChoices').replaceChildren();$('makerPartStatus').textContent=''});
 $(field).addEventListener('change',()=>{if(!editing&&$(field).value.trim())void lookupMakerPart(field)});
 $(field).addEventListener('keydown',e=>{if(e.key==='Enter'&&!editing){e.preventDefault();void lookupMakerPart(field)}});
}
$('makerPartLookup').onclick=()=>void lookupMakerPart($('ref').value.trim()&&!/^INT-\d+$/i.test($('ref').value.trim())?'ref':$('barcode').value.trim()?'barcode':'ref');
$('partDialog').addEventListener('close',()=>{makerFieldToken++;if(!$('partDialog').open){$('makerPartChoices').replaceChildren();$('makerPartStatus').textContent=''}});
function selectMakerFromList(p){
 if(!persistent||needsRefresh){$('makerSearchStatus').textContent='Actualisez le stock avant de créer une fiche.';return}
 const existing=makerStockMatch(p);
 if(existing&&norm(existing.brand)&&norm(existing.brand)!==norm(p.brand)){$('makerSearchStatus').textContent='Ce code est déjà utilisé en stock par une autre marque ('+existing.brand+'). Vérifiez avant de créer une fiche.';return}
 $('makerDialog').close();if(existing){openPart(existing.id);return}openPart();chooseMaker(p);
}
async function loadMakerResults(){
 const epoch=authEpoch,token=++makerQueryToken,q=$('makerQuery').value.trim();$('makerResults').replaceChildren();$('makerSearchStatus').textContent='Recherche…';
 try{
  const result=await makerSearch(q);if(epoch!==authEpoch||token!==makerQueryToken||!$('makerDialog').open)return;
  $('makerSearchStatus').textContent=result.total+' références dans le catalogue · '+result.matched+' résultat(s)'+(result.matched>result.items.length?' · 50 premiers affichés, affinez la recherche.':'');
  for(const p of result.items){const row=makerEl('div','','photo-box');row.append(makerEl('strong',p.brand+' · '+p.ref+' — '+p.name),makerEl('p',[p.family,p.category].filter(Boolean).join(' · '),'note'));const details=makerEl('details');details.append(makerEl('summary','Compatibilités et sources'));for(const v of [p.model,p.notes,p.source,p.sourceType].filter(Boolean)){const para=makerEl('p',v,'note');para.style.overflowWrap='anywhere';details.append(para)}row.append(details,makerButton(makerStockMatch(p)?'Ouvrir la fiche du stock':'Préremplir une nouvelle fiche',()=>selectMakerFromList(p)));$('makerResults').append(row)}
 }catch(e){if(epoch!==authEpoch||token!==makerQueryToken||!$('makerDialog').open)return;if(e.status===401){lockApp('Session expirée. Reconnectez-vous.');return}$('makerSearchStatus').textContent=e.message}
}
function resetMakerImport(){makerImportToken++;makerBook=null;makerPlan=null;$('makerFile').value='';$('makerSheetWrap').hidden=true;$('makerPreview').replaceChildren();$('makerImportStatus').textContent='';$('makerChoose').disabled=false;$('makerImportConfirm').disabled=true}
$('makerOpen').onclick=()=>{if(!account)return;resetMakerImport();$('makerAdmin').hidden=account.role!=='admin';$('makerQuery').value='';$('makerDialog').showModal();void loadMakerResults()};
$('makerSearchForm').onsubmit=e=>{e.preventDefault();void loadMakerResults()};
$('makerDialog').addEventListener('close',()=>{makerQueryToken++;resetMakerImport();$('makerResults').replaceChildren();$('makerSearchStatus').textContent=''});
function readMakerSheet(){
 makerPlan=null;$('makerImportConfirm').disabled=true;$('makerPreview').replaceChildren();const XLSX=window.XLSX,name=$('makerSheet').value,ws=makerBook?.Sheets[name];if(!ws||!ws['!ref'])throw Error('Feuille vide.');
 const range=XLSX.utils.decode_range(ws['!fullref']||ws['!ref']);if(range.e.r>=Makers.MAX_ROWS+1||range.e.c>=Makers.MAX_COLS)throw Error('Maximum '+Makers.MAX_ROWS+' références et '+Makers.MAX_COLS+' colonnes.');
 for(const k of Object.keys(ws))if(k[0]!=='!'&&(ws[k]?.f||ws[k]?.t==='e'))throw Error('Cette feuille contient des formules ou des erreurs. Importez des valeurs seules.');
 makerPlan=Makers.planRows(XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:'',blankrows:true,range:0}));
 $('makerImportStatus').textContent='Feuille : '+name+' · '+makerPlan.entries.length+' référence(s) lue(s) · '+makerPlan.errors.length+' erreur(s).';
 if(makerPlan.errors.length){for(const e of makerPlan.errors.slice(0,15))$('makerPreview').append(makerEl('p',e,'error'));return}
 $('makerPreview').append(makerEl('p','Aperçu (10 premières références) :','note'));for(const item of makerPlan.entries.slice(0,10))$('makerPreview').append(makerEl('p',item.brand+' · '+item.ref+' — '+item.name,'note'));
 $('makerImportConfirm').disabled=!makerPlan.entries.length;
}
$('makerChoose').onclick=()=>{if(account?.role==='admin')$('makerFile').click()};
$('makerSheet').onchange=()=>{try{readMakerSheet()}catch(e){$('makerImportStatus').textContent=e.message}};
$('makerFile').onchange=async e=>{
 const file=e.target.files[0];if(!file||account?.role!=='admin')return;resetMakerImport();const token=makerImportToken,epoch=authEpoch,active=()=>token===makerImportToken&&epoch===authEpoch&&$('makerDialog').open&&account?.role==='admin';
 $('makerChoose').disabled=true;$('makerImportStatus').textContent='Lecture de '+file.name+'…';
 try{if(!/\.xlsx$/i.test(file.name)||file.size>8*1024*1024)throw Error('Choisissez un fichier .xlsx de 8 Mo maximum.');const buf=await file.arrayBuffer();await loadExcelImport();if(!active())return;makerBook=window.XLSX.read(buf,{type:'array',sheetRows:Makers.MAX_ROWS+2,cellFormula:true,cellText:true,cellDates:false});if(!makerBook.SheetNames.length)throw Error('Classeur vide.');$('makerSheet').replaceChildren(...makerBook.SheetNames.map(n=>{const opt=makerEl('option',n);opt.value=n;return opt}));const main=makerBook.SheetNames.find(n=>/^catalogue(?: |$)/i.test(n));if(main)$('makerSheet').value=main;$('makerSheetWrap').hidden=makerBook.SheetNames.length<2;readMakerSheet()}
 catch(e){if(active()){$('makerImportConfirm').disabled=true;$('makerImportStatus').textContent=e.message}}finally{if(active())$('makerChoose').disabled=false}
};
$('makerImportConfirm').onclick=async()=>{
 if(account?.role!=='admin'||writing||!makerPlan||makerPlan.errors.length||!makerPlan.entries.length)return;const entries=makerPlan.entries;
 if(!confirm('Importer ou actualiser '+entries.length+' références constructeur ? Aucun stock, prix, seuil ni emplacement ne sera modifié.'))return;
 try{const result=await sendCommand({type:'manufacturer-import',entries});resetMakerImport();$('makerImportStatus').textContent='Import réussi : '+result.created+' ajoutée(s), '+result.updated+' actualisée(s), '+result.unchanged+' inchangée(s). Total : '+result.total+'.';void loadMakerResults()}
 catch(e){$('makerImportStatus').textContent='Import non confirmé : '+e.message}
};

/* STOCK_REPORT_MODEL_START — read-only snapshot, exact cents. */
function stockReportData(parts,filter={},priced=false){
 const key=v=>String(v??'').trim().toLocaleLowerCase('fr');
 const field=(p,k)=>String(p[k]??'').trim();
 const matches=(p,k,v)=>!v||(v==='missing:'?!field(p,k):v==='value:'+field(p,k));
 const sort=['brand','ref','name','location','supplier'].includes(filter.sort)?filter.sort:'brand';
 const cmp=(a,b)=>String(a??'').localeCompare(String(b??''),'fr-BE',{numeric:true,sensitivity:'base'});
 const result=parts.filter(p=>
  matches(p,'brand',filter.brand)&&matches(p,'location',filter.location)&&matches(p,'supplier',filter.supplier)&&
  (filter.scope==='all'||(filter.scope==='low'?p.stock<=p.min:filter.scope==='out'?p.stock===0:p.stock>0)))
 .slice().sort((a,b)=>cmp(a[sort],b[sort])||cmp(a.brand,b.brand)||cmp(a.ref,b.ref)||cmp(a.name,b.name)||cmp(a.id,b.id))
 .map(p=>{
  const r={ref:String(p.ref),name:String(p.name),brand:field(p,'brand'),location:field(p,'location'),supplier:field(p,'supplier'),stock:p.stock,min:p.min};
  if(priced){r.price=typeof p.purchase==='number'&&Number.isFinite(p.purchase)&&p.purchase>=0?p.purchase:null;r.cents=r.price===null?null:BigInt(Math.round(r.price*100))*BigInt(r.stock)}
  return r;
 });
 function summarize(rows){
  const s={lines:rows.length,units:0n,low:0,missing:0,missingUnits:0n,cents:0n};
  for(const r of rows){s.units+=BigInt(r.stock);if(r.stock<=r.min)s.low++;if(priced){if(r.cents===null){if(r.stock>0){s.missing++;s.missingUnits+=BigInt(r.stock)}}else s.cents+=r.cents}}
  return s;
 }
 const brands=new Map();
 for(const r of result){const k=key(r.brand);if(!brands.has(k))brands.set(k,{label:r.brand||'Marque non renseignée',rows:[]});brands.get(k).rows.push(r)}
 return {rows:result,summary:summarize(result),brands:[...brands.values()].map(g=>({label:g.label,...summarize(g.rows)})).sort((a,b)=>cmp(a.label,b.label)),priced};
}
function stockReportHeaders(priced){return ['Marque','Référence','Désignation','Emplacement','Fournisseur','Stock','Seuil',...(priced?['Achat unitaire HTVA (EUR)','Valeur HTVA connue (EUR)']:[])]}
function stockReportInteger(v){if(v>999999999999999n)throw Error('Quantité trop grande pour un export Excel exact. Réduisez le périmètre.');return Number(v)}
function stockReportEuro(v){if(v>999999999999999n)throw Error('Montant trop grand pour un export Excel exact. Réduisez le périmètre.');return Number(v)/100}
function stockReportWorkbook(XLSX,report,meta){
 const {rows,summary,brands,priced}=report;
 const book=XLSX.utils.book_new();
 const table=[stockReportHeaders(priced),...rows.map(r=>[r.brand,r.ref,r.name,r.location,r.supplier,r.stock,r.min,...(priced?[r.price,r.cents===null?null:stockReportEuro(r.cents)]:[])])];
 const ws=XLSX.utils.aoa_to_sheet(table);
 ws['!cols']=[{wch:18},{wch:20},{wch:44},{wch:20},{wch:24},{wch:10},{wch:10},...(priced?[{wch:24},{wch:26}]:[])];
 ws['!autofilter']={ref:'A1:'+(priced?'I':'G')+table.length};
 if(priced)for(let n=2;n<=table.length;n++)for(const c of ['H','I'])if(ws[c+n])ws[c+n].z='#,##0.00';
 const sums=[['État du stock — instantané',meta.at],['Révision serveur',meta.revision],['Périmètre',meta.label],['Références',summary.lines],['Pièces en stock',stockReportInteger(summary.units)],['Références à commander',summary.low]];
 if(priced)sums.push(['Valeur connue HTVA (EUR)',stockReportEuro(summary.cents)],['Références en stock sans prix',summary.missing],['Pièces en stock sans prix',stockReportInteger(summary.missingUnits)],['Note','Valeur partielle si un prix manque. Les prix saisis ne constituent pas une valorisation comptable FIFO/CMP.']);
 sums.push(['Source','Stock enregistré — aucun comptage ni mouvement créé.']);
 const ss=XLSX.utils.aoa_to_sheet(sums);ss['!cols']=[{wch:43},{wch:110}];if(priced)ss.B7.z='#,##0.00';
 const groupRows=[['Marque','Références','Pièces en stock','À commander',...(priced?['Valeur connue HTVA (EUR)','Références sans prix en stock','Pièces sans prix en stock']:[])]];
 for(const g of brands)groupRows.push([g.label,g.lines,stockReportInteger(g.units),g.low,...(priced?[stockReportEuro(g.cents),g.missing,stockReportInteger(g.missingUnits)]:[])]);
 const gs=XLSX.utils.aoa_to_sheet(groupRows);gs['!cols']=[{wch:28},{wch:15},{wch:18},{wch:15},...(priced?[{wch:27},{wch:30},{wch:26}]:[])];if(priced)for(let n=2;n<=groupRows.length;n++)gs['E'+n].z='#,##0.00';
 XLSX.utils.book_append_sheet(book,ss,'Synthèse');XLSX.utils.book_append_sheet(book,ws,'État du stock');XLSX.utils.book_append_sheet(book,gs,'Totaux marques');return book;
}
/* STOCK_REPORT_MODEL_END */

let stockReportSnapshot=null,stockReportEpoch=0,stockReportBusy=false,stockReportView=null,stockReportMeta=null;
const reportInputs=['stockReportScope','stockReportBrand','stockReportLocation','stockReportSupplier','stockReportSort','stockReportPrices'];
function stockReportClearPrint(){$('stockReportPrint').hidden=true;$('stockReportPrint').replaceChildren()}
function stockReportOptions(id,parts,key,label){
 const select=$(id),old=select.value;
 const values=[...new Set(parts.map(p=>String(p[key]??'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr-BE',{numeric:true,sensitivity:'base'}));
 const options=[['',label],['missing:','Non renseigné'],...values.map(v=>['value:'+v,v])];
 if(old&&!options.some(o=>o[0]===old))options.push([old,old.slice(6)+' (absent du stock actuel)']);
 select.replaceChildren(...options.map(([value,name])=>{const el=document.createElement('option');el.value=value;el.textContent=name;return el}));select.value=old||'';
}
function stockReportButtons(){
 $('stockReportRefresh').disabled=stockReportBusy;
 $('stockReportPrintBtn').disabled=stockReportBusy||!stockReportView?.rows.length;
 $('stockReportXlsx').disabled=stockReportBusy||!stockReportView?.rows.length;
 reportInputs.forEach(id=>$(id).disabled=stockReportBusy||(id==='stockReportPrices'&&account?.role!=='admin'));
}
function stockReportRender(){
 stockReportClearPrint();stockReportView=null;stockReportMeta=null;
 if(!account||!stockReportSnapshot){stockReportButtons();return}
 const filter={scope:$('stockReportScope').value,brand:$('stockReportBrand').value,location:$('stockReportLocation').value,supplier:$('stockReportSupplier').value,sort:$('stockReportSort').value};
 const priced=account.role==='admin'&&$('stockReportPrices').checked;
 stockReportView=stockReportData(stockReportSnapshot.state.parts,filter,priced);
 const selected=id=>$(id).selectedOptions[0]?.textContent??'';
 stockReportMeta={at:new Date(stockReportSnapshot.at).toLocaleString('fr-BE',{timeZone:'Europe/Brussels'}),revision:stockReportSnapshot.revision,label:[selected('stockReportScope'),selected('stockReportBrand'),selected('stockReportLocation'),selected('stockReportSupplier'),'Tri : '+selected('stockReportSort')].join(' · ')};
 const s=stockReportView.summary;
 $('stockReportSummary').textContent=s.lines+' référence(s) · '+s.units.toLocaleString('fr-BE')+' pièce(s) · '+s.low+' à commander'+(priced?' · Valeur connue : '+Orders.money(s.cents)+' HTVA'+(s.missing?' — valeur incomplète : '+s.missing+' référence(s) en stock sans prix ('+s.missingUnits.toLocaleString('fr-BE')+' pièce(s))':''):'');
 $('stockReportStatus').textContent='Instantané serveur du '+stockReportMeta.at+' (révision '+stockReportMeta.revision+'). '+(!s.lines?'Aucune pièce pour ces filtres.':'Aucun inventaire ni mouvement créé.');
 stockReportButtons();
}
async function stockReportRefresh(){
 if(!account||stockReportBusy||!$('stockReportDialog').open)return;
 const token=++stockReportEpoch,epoch=authEpoch,active=()=>token===stockReportEpoch&&epoch===authEpoch&&!!account&&$('stockReportDialog').open;
 stockReportBusy=true;stockReportSnapshot=null;stockReportView=null;stockReportMeta=null;stockReportClearPrint();$('stockReportSummary').textContent='';$('stockReportStatus').textContent='Lecture du stock sur le serveur…';stockReportButtons();
 try{
  const snapshot=await requestApi('stock');if(!active())return;
  if(!Number.isSafeInteger(snapshot.revision)||snapshot.revision<0)throw Error('Révision serveur invalide.');
  const state=validate(snapshot.state);stockReportSnapshot={state,revision:snapshot.revision,at:new Date().toISOString()};
  stockReportOptions('stockReportBrand',state.parts,'brand','Toutes les marques');
  stockReportOptions('stockReportLocation',state.parts,'location','Tous les emplacements');
  stockReportOptions('stockReportSupplier',state.parts,'supplier','Tous les fournisseurs');
  stockReportRender();
 }catch(e){if(!active())return;if(e.status===401)lockApp('Session expirée.');else $('stockReportStatus').textContent='Lecture impossible : '+e.message+'. Actualisez avant de produire un état.'}
 finally{if(active()){stockReportBusy=false;stockReportButtons()}}
}
function openStockReport(){
 if(!account||openDialogs()||writing||refreshing)return;
 stockReportSnapshot=null;stockReportView=null;stockReportMeta=null;stockReportBusy=false;
 $('stockReportScope').value='positive';$('stockReportSort').value='brand';
 for(const id of ['stockReportBrand','stockReportLocation','stockReportSupplier'])$(id).replaceChildren(new Option('Tous',''));
 $('stockReportPriceWrap').hidden=account.role!=='admin';$('stockReportPrices').checked=false;
 $('stockReportDialog').showModal();void stockReportRefresh();
}
function stockReportPrint(){
 if(!account||stockReportBusy||!$('stockReportDialog').open||!stockReportView?.rows.length)return;
 const {rows,summary:s,brands,priced}=stockReportView,m=stockReportMeta;
 if(priced&&account.role!=='admin')return;
 const td=(value,cls='')=>'<td'+(cls?' class="'+cls+'"':'')+'>'+esc(value)+'</td>';
 const table='<table><thead><tr>'+stockReportHeaders(priced).map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+[td(r.brand||'—'),td(r.ref),td(r.name),td(r.location||'—'),td(r.supplier||'—'),td(r.stock,'num'),td(r.min,'num'),...(priced?[td(r.price===null?'Non renseigné':Orders.money(BigInt(Math.round(r.price*100))),'num'),td(r.cents===null?'—':Orders.money(r.cents),'num')]:[])].join('')+'</tr>').join('')+'</tbody></table>';
 const groups='<h2>Totaux par marque</h2><table><thead><tr><th>Marque</th><th>Références</th><th>Pièces</th><th>À commander</th>'+(priced?'<th>Valeur connue HTVA</th><th>Références sans prix en stock</th>':'')+'</tr></thead><tbody>'+brands.map(g=>'<tr>'+[td(g.label),td(g.lines,'num'),td(g.units.toLocaleString('fr-BE'),'num'),td(g.low,'num'),...(priced?[td(Orders.money(g.cents),'num'),td(g.missing,'num')]:[])].join('')+'</tr>').join('')+'</tbody></table>';
 const total='<p class="stock-report-total">'+esc(s.lines+' référence(s) · '+s.units.toLocaleString('fr-BE')+' pièce(s) · '+s.low+' à commander'+(priced?' · Valeur connue HTVA : '+Orders.money(s.cents):''))+'</p>'+(priced?'<p>'+esc(s.missing?'Valeur incomplète : '+s.missing+' référence(s) en stock sans prix, '+s.missingUnits.toLocaleString('fr-BE')+' pièce(s) non valorisée(s).':'Toutes les pièces en stock de cette sélection ont un prix renseigné.')+'</p><p>Valorisation indicative au prix d’achat saisi, hors TVA ; ne remplace pas une valorisation comptable.</p>':'');
 const print=$('stockReportPrint');print.innerHTML='<h1>Pièces Stock — État du stock</h1><p>'+esc(m.at+' · Révision '+m.revision)+'</p><p>'+esc(m.label)+'</p>'+total+table+groups+'<p>Instantané des quantités enregistrées. Aucun inventaire physique ni mouvement de stock créé.</p>';print.hidden=false;
 window.print();
}
async function stockReportExport(){
 if(!account||stockReportBusy||!$('stockReportDialog').open||!stockReportView?.rows.length)return;
 const token=stockReportEpoch,epoch=authEpoch,view=stockReportView,meta=stockReportMeta,active=()=>token===stockReportEpoch&&epoch===authEpoch&&!!account&&$('stockReportDialog').open;
 if(view.priced&&account.role!=='admin')return;
 stockReportBusy=true;stockReportButtons();$('stockReportStatus').textContent='Préparation Excel de l’instantané…';
 try{
  await loadExcelImport();if(!active())return;
  const book=stockReportWorkbook(window.XLSX,view,meta),bytes=window.XLSX.write(book,{bookType:'xlsx',type:'array',compression:true});
  if(!active())return;
  download('etat-du-stock-'+day()+'.xlsx',bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');$('stockReportStatus').textContent='Excel prêt — instantané du '+meta.at+'. Aucun mouvement créé.';
 }catch(e){if(active())$('stockReportStatus').textContent=e.message||'Export Excel impossible.'}
 finally{if(active()){stockReportBusy=false;stockReportButtons()}}
}
$('stockReportOpen').onclick=openStockReport;
$('stockReportRefresh').onclick=stockReportRefresh;
$('stockReportPrintBtn').onclick=stockReportPrint;
$('stockReportXlsx').onclick=stockReportExport;
for(const id of reportInputs)$(id).onchange=stockReportRender;
$('stockReportDialog').addEventListener('close',()=>{stockReportEpoch++;stockReportBusy=false;stockReportSnapshot=null;stockReportView=null;stockReportMeta=null;stockReportClearPrint();$('stockReportSummary').textContent='';$('stockReportStatus').textContent='';$('stockReportPrices').checked=false;stockReportButtons()});


/* LOCATION_UI_START */
const LOCATION_QR_PREFIX='PIECES-STOCK:1:LOC:';
const LOCATION_FORMAT=/^[A-Z]{1,3}-(?:0[1-9]|[1-9][0-9]{1,2})-(?:0[1-9]|[1-9][0-9]{1,2})$/;
function locationIdentifier(shelf,level,position){
 const a=String(shelf??'').trim().toUpperCase(),nums=[level,position].map(v=>String(v??'').trim());
 if(!/^[A-Z]{1,3}$/.test(a)||nums.some(v=>!(/^[0-9]{1,3}$/.test(v)&&Number(v)>0)))throw Error('Indiquez une étagère (A à ZZZ), un niveau et un emplacement de 1 à 999.');
 return a+'-'+nums.map(v=>String(Number(v)).padStart(2,'0')).join('-');
}
function locationScanMode(mode){return ['locationLookup','locationPart','locationMove','locationAssign'].includes(mode)}
function locationScanRoute(code,mode,locations){
 const dedicated=locationScanMode(mode);
 const isLocation=String(code).toUpperCase().startsWith(LOCATION_QR_PREFIX);
 if(!isLocation&&!dedicated)return null;
 if(!dedicated&&mode!=='lookup')return {error:'Ce QR identifie un emplacement, pas une pièce.'};
 let loc=isLocation?String(code).slice(LOCATION_QR_PREFIX.length).toUpperCase():String(code).trim().toUpperCase();
 if(!LOCATION_FORMAT.test(loc))return {error:'Scannez une étiquette d’emplacement valide, par exemple A-01-02.'};
 if(!locations.includes(loc))return {error:'Emplacement '+loc+' non créé dans Pièces Stock.'};
 return {location:loc,mode};
}
function locationMoveFields(p,delta,loc,locations){
 if(delta<=0||!loc)return {};
 if(!locations.includes(loc))throw Error('Emplacement inconnu. Créez-le dans l’onglet Emplacements.');
 if(p.stock>0&&p.location!==loc)throw Error('Du stock existe déjà. Utilisez Ranger / déplacer pour attribuer ou transférer tout le stock avant cette réception.');
 return {location:loc,expectedLocation:p.location};
}
function locationSort(a,b){return a.localeCompare(b,'fr',{numeric:true})}
function locationCount(parts,loc){const list=parts.filter(p=>p.location===loc);return {refs:list.length,units:list.reduce((n,p)=>n+p.stock,0),parts:list}}
/* LOCATION_UI_MODEL_END */
let selectedLocation='',assignPartId=null,assignExpected='',locationLabelBusy=false;
const locationsList=()=>Array.isArray(db.locations)?db.locations.slice().sort(locationSort):[];
function locNode(tag,text,cls=''){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e}
function locButton(label,action){const b=locNode('button',label,'outline');b.type='button';b.onclick=action;return b}
function locationOptions(select,placeholder,value=''){
 const ids=locationsList();select.replaceChildren(new Option(placeholder,''),...ids.map(loc=>new Option(loc,loc)));
 select.value=ids.includes(value)?value:'';
}
function resetLocationsUI(){
 selectedLocation='';assignPartId=null;assignExpected='';locationLabelBusy=false;
 $('locationCreateForm').reset();$('locationAssignForm').reset();$('locSearch').value='';$('locationStatus').textContent='';$('locCode').hidden=true;$('locCode').textContent='';$('locPreview').textContent='—';$('locDownload').disabled=false;resetLocationLabelFormat();
}
function updateLocationPreview(){
 try{$('locPreview').textContent=locationIdentifier($('locShelf').value,$('locLevel').value,$('locPosition').value)}
 catch(e){$('locPreview').textContent='—'}
}
function renderLocations(){
 const ids=locationsList(),isAdmin=account?.role==='admin';
 $('locationCreateForm').hidden=!isAdmin;$('locCreate').disabled=!isAdmin;
 $('locationOptions').replaceChildren(...ids.map(loc=>{const el=locNode('option');el.value=loc;return el}));
 const query=String($('locSearch').value).trim().toUpperCase();
 const rows=ids.filter(loc=>!query||loc.includes(query)).map(loc=>{
  const count=locationCount(db.parts,loc),row=locNode('div',undefined,'location-row'),info=locNode('div');
  info.append(locNode('strong',loc),locNode('div',count.refs+' référence(s) · '+count.units+' pièce(s)','note'));
  row.append(info,locButton('Voir / étiquette',()=>showLocation(loc)));return row;
 });
 $('locList').replaceChildren(...(rows.length?rows:[locNode('p',ids.length?'Aucun emplacement correspondant.':'Aucun emplacement créé.','note')]));
 if(!ids.includes(selectedLocation)){if(selectedLocation)clearLocationLabelPreview();selectedLocation='';$('locDetails').hidden=true;$('locParts').replaceChildren();$('locHistory').replaceChildren();return}
 const summary=locationCount(db.parts,selectedLocation);
 $('locDetails').hidden=false;$('locDetailTitle').textContent='Emplacement '+selectedLocation;
 $('locDetailSummary').textContent=summary.refs+' référence(s) · '+summary.units+' pièce(s) en stock';
 $('locParts').replaceChildren(...(summary.parts.length?summary.parts.slice().sort((a,b)=>a.name.localeCompare(b.name,'fr')).map(p=>{
  const row=locNode('div',undefined,'location-row'),info=locNode('div');
  info.append(locNode('strong',p.name),locNode('div',[p.ref,p.brand,p.stock+' en stock'].filter(Boolean).join(' · '),'note'));row.append(info,locButton('Fiche',()=>openPart(p.id)),locButton('Déplacer',()=>openLocationAssign(p.id)));return row;
 }):[locNode('p','Aucune référence rangée ici.','note')]));
 const history=(db.locationHistory??[]).filter(h=>h.from===selectedLocation||h.to===selectedLocation).slice().reverse().slice(0,50);
 $('locHistory').replaceChildren(...(history.length?history.map(h=>locNode('p',h.ref+' · '+(h.from||'Non renseigné')+' → '+(h.to||'Non renseigné')+' · '+h.actorName+' · '+new Date(h.at).toLocaleString('fr-BE',{timeZone:'Europe/Brussels'}),'note')):[locNode('p','Aucun rangement enregistré.','note')]));
 $('locDownload').disabled=locationLabelBusy;
}
function showLocation(loc){
 if(!locationsList().includes(loc))return;
 selectedLocation=loc;$('locCode').hidden=true;$('locCode').textContent='';$('locLabelStatus').textContent='';setTab('locations');$('locDetails').scrollIntoView?.({block:'nearest'});void refreshLocationLabelPreview();
}
for(const k of ['locShelf','locLevel','locPosition'])$(k).oninput=updateLocationPreview;
$('locSearch').oninput=renderLocations;
$('locationCreateForm').addEventListener('submit',async e=>{
 e.preventDefault();if(writing||account?.role!=='admin')return;
 try{const loc=locationIdentifier($('locShelf').value,$('locLevel').value,$('locPosition').value);
 if(locationsList().includes(loc))throw Error('Cet emplacement existe déjà.');
 await sendCommand({type:'location-create',location:loc});$('locationStatus').textContent='Emplacement '+loc+' créé.';showLocation(loc);
 const next=Number($('locPosition').value)+1;if(next<=999)$('locPosition').value=String(next);updateLocationPreview();
 }catch(e){if(account)$('locationStatus').textContent=e.message}
});
$('locScan').onclick=()=>openScan('locationLookup');
$('locCopyCode').onclick=()=>{if(!selectedLocation)return;$('locCode').textContent=LOCATION_QR_PREFIX+selectedLocation;$('locCode').hidden=false};
$('locDownload').onclick=()=>void downloadLocationLabel();
function openLocationAssign(pid){
 if(writing||!account)return;const p=db.parts.find(x=>x.id===pid);if(!p)return;
 assignPartId=p.id;assignExpected=p.location;$('locationAssignForm').reset();$('assignPart').textContent=p.name+' · '+p.ref;$('assignCurrent').textContent='Emplacement actuel : '+(p.location||'non renseigné')+' · '+p.stock+' pièce(s) en stock';
 locationOptions($('assignLocation'),'Choisir un emplacement',p.location);$('assignError').textContent='';updateAssignWarning();$('locationAssignDialog').showModal();
}
function updateAssignWarning(){
 const p=db.parts.find(x=>x.id===assignPartId),loc=$('assignLocation').value;
 const confirm=!!(p&&loc&&loc!==p.location&&p.stock>0);$('assignConfirmWrap').hidden=!confirm;$('assignConfirm').checked=false;
 $('assignWarning').textContent=!locationsList().length?'Créez d’abord un emplacement dans l’onglet Emplacements.':confirm?'Cette version utilise un seul emplacement par référence. Le rangement concerne toutes les pièces déjà en stock.':'Aucune quantité ne sera modifiée.';
}
$('assignLocation').onchange=updateAssignWarning;
$('assignLocationScan').onclick=()=>openScan('locationAssign');
$('locationAssignDialog').addEventListener('close',()=>{assignPartId=null;assignExpected=''});
$('locationAssignForm').addEventListener('submit',async e=>{
 e.preventDefault();if(writing||!account)return;
 try{const p=db.parts.find(x=>x.id===assignPartId),loc=$('assignLocation').value;if(!p||!locationsList().includes(loc))throw Error('Choisissez un emplacement créé.');
 if(p.location===loc){$('locationAssignDialog').close();return}
 if(p.stock>0&&!$('assignConfirm').checked)throw Error('Confirmez le rangement de tout le stock.');
 await sendCommand({type:'location-assign',partId:p.id,location:loc,expectedLocation:assignExpected,confirmTransfer:$('assignConfirm').checked});
 $('locationAssignDialog').close();toast('Rangement enregistré : '+loc);
 }catch(e){if(account)$('assignError').textContent=e.message}
});
$('foundLocation').onclick=()=>{$('foundDialog').close();openLocationAssign(foundId)};
$('partLocationScan').onclick=()=>openScan('locationPart');
$('moveLocationScan').onclick=()=>openScan('locationMove');
function prepareMoveLocation(p,dir){
 $('moveLocationWrap').hidden=dir!==1;locationOptions($('moveLocation'),'Sans changement',dir===1?p.location:'');
 $('moveLocationHint').textContent=dir===1?'Emplacement actuel : '+(p.location||'non renseigné')+'. Scannez le rangement ou conservez l’emplacement.':'';
}
function moveLocationFields(p,delta){return locationMoveFields(p,delta,$('moveLocation').value,locationsList())}
function handleLocationScan(code,mode){
 const result=locationScanRoute(code,mode,locationsList());if(!result)return false;
 if(result.error){$('scanError').textContent=result.error;return true}
 const loc=result.location;
 if(mode==='locationPart'){
  if(!$('partDialog').open||editing!==null){$('scanError').textContent='Ouvrez une nouvelle fiche avant de scanner.';return true}
  $('location').value=loc;
 }else if(mode==='locationMove'){
  if(!$('movementDialog').open||direction!==1){$('scanError').textContent='Ouvrez une entrée de stock avant de scanner.';return true}
  const p=db.parts.find(x=>x.id===moveId);
  try{if(!p)throw Error('Pièce introuvable.');locationMoveFields(p,1,loc,locationsList())}catch(e){$('scanError').textContent=e.message;return true}
  $('moveLocation').value=loc;
 }else if(mode==='locationAssign'){
  if(!$('locationAssignDialog').open||!assignPartId){$('scanError').textContent='Ouvrez Ranger / déplacer avant de scanner.';return true}
  $('assignLocation').value=loc;updateAssignWarning();
 }
 $('scanDialog').close();
 if(mode==='lookup'||mode==='locationLookup')showLocation(loc);
 return true;
}
/* LOCATION_UI_END */


/* CLABEL_LOCATION_START */
function clabelNativeXml(loc,preview,fontsize=17){
 if(!LOCATION_FORMAT.test(loc))throw Error('Identifiant invalide.');
 if(typeof preview!=='string'||!/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(preview))throw Error('Aperçu PNG invalide.');
 const size=Math.max(9,Math.min(17,Math.floor(fontsize)));
 const textData=(v)=>'<textlist><text currentdata="" minute="0" dateformat="3" promptname="" keyinput="0" memory="0" year="0" month="0" timeformat="0" value="'+v+'" second="0" sharefieldname="" hour="0" day="0" interval="1" promptindex="0" repeat="1" addorsub="0" datasource="0" /></textlist>';
 const textObj=(v,w,h,l,t,fs,bold,z)=>'<drawobj currentdata="" w="'+w+'" rotate="0" minute="0" dateformat="3" t="'+t+'" fontunderline="false" fontletterspacing="0" h="'+h+'" fontfamily="Arial" linespacing="0" memory="0" year="0" fontbold="'+bold+'" lock="false" month="0" timeformat="0" second="0" fontsize="'+fs+'" itemtype="5" fontstrikeout="false" zvalue="'+z+'" textlength="0" startposition="0" l="'+l+'" blackground="false" hour="0" ellipse="false" day="0" stretch="100" alignment="4" interval="1" fontitalic="false" hormirror="false" addorsub="0" repeat="1" datasource="0">'+textData(v)+'</drawobj>';
 const qr='<drawobj currentdata="" w="18.144817" rotate="0" level="Q" addbarcode="false" minute="0" dateformat="0" t="5.927592" characterset="0" addtype="0" h="18.144817" memory="0" year="0" maskcontent="" lock="false" month="0" timeformat="0" encodemode="ANSI" second="0" itemtype="8" zvalue="4" ucc="false" l="3.000000" hour="0" maskcharacter="" hidelanding="false" day="0" density="0.625683" interval="1" addorsub="0" repeat="1" symbolversion="0" datasource="0" barcodetype="QR_CODE"><textlist><text currentdata="" minute="0" dateformat="0" promptname="" keyinput="0" memory="0" year="0" month="0" timeformat="0" value="'+LOCATION_QR_PREFIX+loc+'" second="0" sharefieldname="" hour="0" day="0" interval="1" promptindex="0" repeat="1" addorsub="0" datasource="0" /></textlist></drawobj>';
 return "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>\n"+'<DLabel previewimage="'+preview+'" source="pc" version="3.2.5"><paper w="50" excelurl="" rotate="0" shapeindex="1" horoffset="0" colcount="1" bgurl="" h="30" excelid="" background="" printerdpi="203" bgcolor="" veroffset="0" excelhash="" databasefile="" excelpath="" moreselect="true" colspacing="2" zoomfactor="4.656612873077393" datasource=""><labelobjects>'+textObj('EMPLACEMENT','21.923438','3.386676','25.238281','4.800000',8,true,1)+textObj(loc,'21.976562',(7.196686*size/17).toFixed(6),'25.211719',(11.1+(7.196686-7.196686*size/17)/2).toFixed(6),size,true,2)+textObj('PIÈCES STOCK','18.364062','2.963341','27.017969','22.000000',7,false,3)+qr+'</labelobjects><sharedfields><fieldlist /></sharedfields></paper></DLabel>';
}
function clabelLocationPreview(loc,makeQR,newCanvas){
 const canvas=newCanvas();canvas.width=1000;canvas.height=599;const ctx=canvas.getContext('2d');if(!ctx)throw Error('Aperçu indisponible.');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,1000,599);ctx.fillStyle='#000';
 const qr=makeQR(0,'Q');qr.addData(LOCATION_QR_PREFIX+loc);qr.make();const count=qr.getModuleCount(),cell=Math.floor(360/(count+8)),side=cell*(count+8);if(cell<4)throw Error('QR trop dense.');
 const x=60+Math.floor((363-side)/2)+4*cell,y=Math.floor((599-side)/2)+4*cell;
 for(let r=0;r<count;r++)for(let c=0;c<count;c++)if(qr.isDark(r,c))ctx.fillRect(x+c*cell,y+r*cell,cell,cell);
 ctx.textAlign='center';ctx.textBaseline='middle';
 const font=(size,bold=true)=>{ctx.font=(bold?'bold ':'')+(size*20*25.4/72)+'px Arial, sans-serif'};
 font(8);ctx.fillText('EMPLACEMENT',724,129);
 let size=17;font(size);while(size>9&&ctx.measureText(loc).width>430){size--;font(size)}
 ctx.fillText(loc,724,294);font(7,false);ctx.fillText('PIÈCES STOCK',724,469);
 return {preview:canvas.toDataURL('image/png').split(',')[1],fontsize:size};
}

/* CLABEL_FORMAT_MODEL_START */
const CLABEL_FORMATS=Object.freeze(['50x30','50x40','40x60','50x60','50x80','50x100']);
function locationLabelDimensions(format,width,height){
 let w,h;
 if(format==='custom'){
  if(!/^\d{2,3}$/.test(String(width).trim())||!/^\d{2,3}$/.test(String(height).trim()))throw Error('Indiquez des dimensions entières en millimètres.');
  w=Number(width);h=Number(height);
 }else{
  if(!CLABEL_FORMATS.includes(format))throw Error('Choisissez un format d’étiquette.');
  [w,h]=format.split('x').map(Number);
 }
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<40||w>50||h<30||h>120)throw Error('Dimensions admises pour ce modèle : largeur 40 à 50 mm, longueur 30 à 120 mm.');
 return {width:w,height:h,key:w+'x'+h};
}
function clabelLayout(loc,format,count,measure){
 if(!LOCATION_FORMAT.test(loc)||!Number.isInteger(count)||count<21||count>177)throw Error('Étiquette ou QR invalide.');
 const {width:w,height:h}=locationLabelDimensions('custom',format.width,format.height);
 const area=Math.min(48,w-2),left=(w-area)/2;
 const text=(value,maxWidth,maxFont,bold,z)=>{
  let size=maxFont;
  while(size>=6&&measure(value,size,bold)>maxWidth-1.2)size--;
  if(size<6)throw Error('Texte trop long pour ce format.');
  const inkWidth=measure(value,size,bold);
  if(!Number.isFinite(inkWidth)||inkWidth<=0)throw Error('Mesure du texte indisponible.');
  return {value,w:maxWidth,h:size*7.196686/17,fs:size,bold,z,inkWidth};
 };
 // Clabel Trade draws the native text at its left origin. Center its measured
 // text rather than relying on an undocumented alignment attribute.
 const centerText=(o,zoneLeft,y)=>{
  const zoneWidth=o.w;
  o.centerX=zoneLeft+zoneWidth/2;
  o.l=o.centerX-o.inkWidth/2;
  o.t=y;
  // Retain spare width to the right for the native font renderer.
  o.w=zoneLeft+zoneWidth-o.l;
 };
 const qr=(limit)=>{
  const dots=Math.floor(limit*8/(count+8));
  if(dots<3)throw Error('Le QR serait trop petit pour une lecture fiable.');
  const density=dots/8,outer=(count+8)*density,body=count*density;
  return {w:body,h:body,density,outer,quiet:4*density,z:4};
 };
 let header,identifier,footer,code;
 if(h<=45){
  const zone=Math.min(area*.50,h-4),textWidth=area-zone-1;
  code=qr(zone);
  code.l=left+(zone-code.outer)/2+code.quiet;code.t=(h-code.outer)/2+code.quiet;
  header=text('EMPLACEMENT',textWidth,10,true,1);
  identifier=text(loc,textWidth,22,true,2);
  footer=text('PIÈCES STOCK',textWidth,9,false,3);
  const stack=[header,identifier,footer],total=stack.reduce((sum,o)=>sum+o.h,0);
  const gap=Math.min(3,(h-4-total)/2);if(gap<0)throw Error('Hauteur insuffisante.');
  let y=(h-total-2*gap)/2;
  for(const o of stack){centerText(o,left+zone+1,y);y+=o.h+gap}
 }else{
  header=text('EMPLACEMENT',area,12,true,1);
  identifier=text(loc,area,28,true,2);
  footer=text('PIÈCES STOCK',area,10,false,3);
  const total=header.h+identifier.h+footer.h,gap=1.5;
  code=qr(Math.min(area,h-4-total-3*gap));
  let y=(h-total-code.outer-3*gap)/2;
  for(const o of [header,identifier]){centerText(o,left,y);y+=o.h+gap}
  code.l=(w-code.outer)/2+code.quiet;code.t=y+code.quiet;
  centerText(footer,left,y+code.outer+gap);
 }
 const objects=[header,identifier,footer,code];
 for(const o of objects)if(o.l<0||o.t<0||o.l+o.w>w+1e-8||o.t+o.h>h+1e-8)throw Error('Un objet dépasse les dimensions de l’étiquette.');
 return {width:w,height:h,objects};
}
function clabelFormattedXml(loc,preview,layout){
 // Keep the validated native object structure; only change the paper and geometry.
 let xml=clabelNativeXml(loc,preview,17),n=0;
 const attr=(s,key,val)=>{
  const re=new RegExp('\\b'+key+'="[^"]*"');
  if(!re.test(s))throw Error('Attribut Clabel absent : '+key);
  return s.replace(re,key+'="'+val+'"');
 };
 const mm=v=>Number(v).toFixed(6);
 xml=xml.replace(/<paper\b[^>]*>/,s=>attr(attr(s,'w',layout.width),'h',layout.height));
 xml=xml.replace(/<drawobj\b[^>]*>/g,s=>{
  const o=layout.objects[n++];if(!o)throw Error('Objet Clabel inattendu.');
  for(const k of ['w','h','l','t'])s=attr(s,k,mm(o[k]));
  if(o.z===4)s=attr(s,'density',mm(o.density));else s=attr(s,'fontsize',o.fs);
  return s;
 });
 if(n!==4)throw Error('Modèle Clabel incomplet.');
 return xml;
}
function buildLocationLabel(loc,format,makeQR,newCanvas){
 const dims=locationLabelDimensions('custom',format.width,format.height);
 if(!LOCATION_FORMAT.test(loc))throw Error('Identifiant invalide.');
 if(dims.key==='50x30'){
  const {preview,fontsize}=clabelLocationPreview(loc,makeQR,newCanvas);
  return {xml:clabelNativeXml(loc,preview,fontsize),key:dims.key};
 }
 const canvas=newCanvas(),scale=16;
 canvas.width=dims.width*scale;canvas.height=dims.height*scale;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Aperçu indisponible.');
 const font=(size,bold)=>{ctx.font=(bold?'bold ':'')+(size*scale*25.4/72)+'px Arial, sans-serif'};
 const qr=makeQR(0,'Q');qr.addData(LOCATION_QR_PREFIX+loc);qr.make();
 const count=qr.getModuleCount(),layout=clabelLayout(loc,dims,count,(value,size,bold)=>{font(size,bold);return ctx.measureText(value).width/scale});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000';ctx.textAlign='center';ctx.textBaseline='middle';
 for(const o of layout.objects){
  if(o.z!==4){font(o.fs,o.bold);ctx.fillText(o.value,o.centerX*scale,(o.t+o.h/2)*scale);continue}
  const cell=Math.round(o.density*scale),x=Math.round(o.l*scale),y=Math.round(o.t*scale);
  for(let r=0;r<count;r++)for(let c=0;c<count;c++)if(qr.isDark(r,c))ctx.fillRect(x+c*cell,y+r*cell,cell,cell);
 }
 const preview=canvas.toDataURL('image/png').split(',')[1];
 return {xml:clabelFormattedXml(loc,preview,layout),key:dims.key,layout};
}
/* CLABEL_FORMAT_MODEL_END */
let locPreviewRevision=0;
function clearLocationLabelPreview(){
 locPreviewRevision++;$('locLabelPreviewWrap').hidden=true;$('locLabelCanvas').hidden=true;$('locLabelPreviewNote').textContent='';
}
async function refreshLocationLabelPreview(){
 const seq=++locPreviewRevision,loc=selectedLocation,epoch=authEpoch;
 const wrap=$('locLabelPreviewWrap'),canvas=$('locLabelCanvas'),note=$('locLabelPreviewNote');
 canvas.hidden=true;
 if(!account||!locationsList().includes(loc)){clearLocationLabelPreview();return;}
 wrap.hidden=false;note.textContent='Chargement de l’aperçu…';
 const current=()=>seq===locPreviewRevision&&epoch===authEpoch&&!!account&&selectedLocation===loc;
 try{
  const format=locationLabelDimensions($('locLabelFormat').value,$('locLabelWidth').value,$('locLabelHeight').value);
  await loadQR();if(!current())return;
  buildLocationLabel(loc,format,window.qrcode,()=>canvas);
  if(!current())return;
  note.textContent=format.width+' × '+format.height+' mm — '+loc;canvas.hidden=false;
 }catch(e){if(current()){canvas.hidden=true;note.textContent=e.message||'Aperçu indisponible.'}}
}
function resetLocationLabelFormat(){
 clearLocationLabelPreview();
 $('locLabelFormat').value='50x30';$('locLabelWidth').value='50';$('locLabelHeight').value='60';
 $('locLabelCustom').hidden=true;$('locLabelStatus').textContent='';
}
$('locLabelFormat').onchange=()=>{
 $('locLabelCustom').hidden=$('locLabelFormat').value!=='custom';$('locLabelStatus').textContent='';void refreshLocationLabelPreview();
};
for(const k of ['locLabelWidth','locLabelHeight'])$(k).oninput=()=>{$('locLabelStatus').textContent='';void refreshLocationLabelPreview()};

async function downloadLocationLabel(){
 if(!account||!locationsList().includes(selectedLocation)||locationLabelBusy)return;
 const loc=selectedLocation,epoch=authEpoch;locationLabelBusy=true;$('locDownload').disabled=true;
 try{
  const format=locationLabelDimensions($('locLabelFormat').value,$('locLabelWidth').value,$('locLabelHeight').value);
  await loadQR();if(epoch!==authEpoch||!account||selectedLocation!==loc)return;
  const {xml,key}=buildLocationLabel(loc,format,window.qrcode,()=>document.createElement('canvas'));
  download('Emplacement-'+loc+'-'+key+'.ddl',xml,'application/xml;charset=utf-8');
  $('locLabelStatus').textContent='Étiquette '+loc+' ('+format.width+' × '+format.height+' mm) téléchargée. Ouvrez-la dans Clabel Trade.';
 }catch(e){if(epoch===authEpoch&&account)$('locLabelStatus').textContent=e.message}
 finally{if(epoch===authEpoch){locationLabelBusy=false;$('locDownload').disabled=false}}
}
/* CLABEL_LOCATION_END */

resetLocationLabelFormat();
render();
void bootShared();
