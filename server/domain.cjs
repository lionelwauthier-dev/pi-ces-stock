'use strict';
const {validTarget}=require('./web/orders.js');
const Makers=require('./web/manufacturers.js');
const Locations=require('./locations.cjs');
class StockError extends Error{constructor(message,status=400){super(message);this.status=status}}
const fail=(m,s=400)=>{throw new StockError(m,s)};
const norm=s=>String(s??'').trim().toLowerCase();
const MAX=1000000000;
const empty=()=>({version:1,parts:[],moves:[]});
function text(v,label,max,required=false){
 if(typeof v!=='string')fail(label+' : texte attendu.');
 const s=v.trim();if(s.length>max||(required&&!s))fail(label+' : longueur ou valeur invalide.');return s;
}
function code(v,label,max,required=false){
 const s=text(v,label,max,required);
 if(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufffd]/u.test(s)||/^pieces-stock:1:/i.test(s))fail(label+' : code interdit.');return s;
}
function qty(v,label='Quantité'){if(!Number.isSafeInteger(v)||v<0||v>MAX)fail(label+' : entier de 0 à '+MAX+' attendu.');return v}
function price(v){if(v===null||v===undefined)return null;if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>MAX||Math.abs(v*100-Math.round(v*100))>1e-4)fail('Prix invalide.');return v}
function photo(v){if(v===undefined||v==='')return '';if(typeof v!=='string'||v.length>120000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v))fail('Photo JPEG invalide.');return v}
function fields(raw,old,actor){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('Fiche invalide.');
 const f=(k,d='')=>Object.hasOwn(raw,k)?raw[k]:old?.[k]??d;
 const p={ref:code(f('ref'),'Référence',100,true),barcode:code(f('barcode'),'Code-barres',500),name:text(f('name'),'Désignation',200,true)};
 for(const [k,max] of Object.entries({brand:100,model:2000,category:100,location:100,supplier:150,notes:4000}))p[k]=text(f(k),k,max);
 p.min=qty(f('min',1),'Seuil');p.target=f('target',null);if(!validTarget(p.target,p.min))fail('Le stock cible doit être supérieur au seuil et inférieur ou égal à '+MAX+'.');if(actor.role!=='admin'&&raw.purchase!=null)fail('Prix d’achat réservé à un administrateur.',403);p.purchase=actor.role==='admin'?price(f('purchase',null)):old?.purchase??null;p.photo=photo(f('photo'));return p;
}
function unique(p,parts){
 const keys=[norm(p.ref),norm(p.barcode)].filter(Boolean);
 if(parts.some(x=>x.id!==p.id&&[norm(x.ref),norm(x.barcode)].filter(Boolean).some(k=>keys.includes(k))))fail('Référence ou code-barres déjà utilisé.',409);
}
function brusselsDay(now){
 const f=new Intl.DateTimeFormat('fr-BE',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=Object.fromEntries(f.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
}
// Optional inventory history in the existing transactional stock payload.
const inventoryTypes=['inventory-open','inventory-count','inventory-create','inventory-reopen','inventory-close','inventory-stop'];
const activeInventory=state=>(state.inventories??[]).find(x=>x.status==='open')??null;
const countedIds=session=>new Set(session.entries.filter(e=>!e.reopened).map(e=>e.partId));
const inventoryIdentity=p=>({partId:p.id,ref:p.ref,name:p.name,location:p.location,brand:p.brand});
function validateInventories(state){
 if(!Object.hasOwn(state,'inventories'))return;
 const bad=()=>fail('Historique d’inventaire invalide.');
 const list=state.inventories;if(!Array.isArray(list))bad();
 const str=(v,max,required=false)=>typeof v==='string'&&v.length<=max&&(!required||!!v.trim());
 const stamp=v=>typeof v==='string'&&v.length===24&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
 const q=v=>Number.isSafeInteger(v)&&v>=0&&v<=MAX;
 const ident=e=>e&&str(e.partId,100,true)&&str(e.ref,100,true)&&str(e.name,200,true)&&str(e.location,100)&&str(e.brand,100);
 const person=(o)=>o&&str(o.actorId,100,true)&&str(o.actorName,100,true)&&stamp(o.at);
 const ids=new Set(),live=new Set(state.parts.map(p=>p.id));let open=0;
 for(const s of list){
  if(!s||!str(s.id,100,true)||ids.has(s.id)||!str(s.name,120,true)||!person(s.opened)||!['open','completed','stopped'].includes(s.status)||!Array.isArray(s.entries)||!Array.isArray(s.remaining))bad();
  ids.add(s.id);
  if(s.status==='open'){if(++open>1||s.closed!==null||s.remaining.length)bad()}
  else if(!person(s.closed)||!str(s.closed.reason,500,s.status==='stopped')||s.status==='completed'&&s.remaining.length)bad();
  const counted=new Set();
  for(const e of s.entries){
   if(!ident(e)||!person(e)||!['count','new'].includes(e.kind)||!q(e.before)||!q(e.actual)||e.delta!==e.actual-e.before||!str(e.note,500)||e.kind==='new'&&e.before!==0)bad();
   if(s.status==='open'&&!live.has(e.partId))bad();
   if(e.reopened!==null){if(!person(e.reopened)||!str(e.reopened.reason,500,true)||e.reopened.at<e.at)bad()}
   else {if(counted.has(e.partId))bad();counted.add(e.partId)}
  }
  const pending=new Set();for(const e of s.remaining){if(!ident(e)||!q(e.stock)||counted.has(e.partId)||pending.has(e.partId))bad();pending.add(e.partId)}
 }
}

function locationCall(fn){
 try{return fn()}catch(e){if(e instanceof Locations.LocationError)fail(e.message,e.status);throw e}
}
function validateLocations(state){return locationCall(()=>Locations.validate(state))}
function manualLocation(state,old,value){
 if(old===value)return value;
 if(/^pieces-stock:1:/i.test(value))fail('Scannez l’étiquette dans le champ Emplacement.');
 const id=value.toUpperCase();
 if(Locations.isId(id))value=locationCall(()=>Locations.requireKnown(state,id));
 locationCall(()=>Locations.checkManual(state,old,value));
 return value;
}
function apply(state,cmd,actor,ctx){
 if(!actor||!['admin','collaborator'].includes(actor.role)||!actor.id||!actor.name)fail('Authentification requise.',401);
 if(!cmd||typeof cmd!=='object'||Array.isArray(cmd)||!['create','edit','move','count','delete','import','manufacturer-import','location-create','location-assign',...inventoryTypes].includes(cmd.type))fail('Opération inconnue.');
 if(['delete','manufacturer-import','location-create','inventory-open','inventory-reopen','inventory-close','inventory-stop'].includes(cmd.type)&&actor.role!=='admin')fail('Réservé à un administrateur.',403);
 validateLocations(state);
 const next=JSON.parse(JSON.stringify(state)),now=ctx.now(),stamp=now.toISOString(),date=ctx.day?ctx.day(now):brusselsDay(now);
 function movement(p,delta,note,who=''){
  if(delta)next.moves.push({id:ctx.id(),partId:p.id,ref:p.ref,name:p.name,delta,date,who,note,created:stamp,actorId:actor.id,actorName:actor.name});
 }
 function create(raw,note='Stock initial'){
  const p={...fields(raw,null,actor),id:ctx.id(),stock:qty(raw.stock??0,'Stock initial')};
  p.location=manualLocation(next,'',p.location);
  unique(p,next.parts);next.parts.push(p);movement(p,p.stock,note);
  Locations.record(next,p,'',p.location,actor,stamp);return p;
 }
 const current=activeInventory(next),person=()=>({actorId:actor.id,actorName:actor.name,at:stamp});
 function requireInventory(){
  if(!current||current.id!==cmd.inventoryId)fail('Cet inventaire n’est plus ouvert. Actualisez.',409);
  return current;
 }
 function already(s,pid){if(countedIds(s).has(pid))fail('Cette référence a déjà été comptée dans cet inventaire.',409)}
 function record(s,p,before,actual,note,kind){
  const row={...inventoryIdentity(p),...person(),kind,before,actual,delta:actual-before,note,reopened:null};
  s.entries.push(row);return row;
 }
 let result;
 if(cmd.type==='location-create'){
  result=locationCall(()=>Locations.create(next,cmd.location,actor));
 }else if(cmd.type==='manufacturer-import'){
  let merged;try{merged=Makers.merge(next.manufacturers??[],cmd.entries)}catch(e){fail(e.message)}
  next.manufacturers=merged.entries;result=merged.summary;
 }else if(cmd.type==='inventory-open'){
  if(current)fail('Un inventaire partagé est déjà ouvert.',409);
  const name=text(cmd.name,'Nom de l’inventaire',120,true);
  const s={id:ctx.id(),name,status:'open',opened:person(),closed:null,entries:[],remaining:[]};
  (next.inventories??=[]).push(s);result={inventoryId:s.id};
 }else if(cmd.type==='inventory-create'){
  const s=requireInventory(),p=create(cmd.part,'Stock initial — inventaire '+s.name);
  record(s,p,0,p.stock,'Nouvelle référence','new');result=p;
 }else if(cmd.type==='inventory-count'){
  const s=requireInventory(),p=next.parts.find(p=>p.id===cmd.partId);
  if(!p)fail('Pièce introuvable.',404);already(s,p.id);
  const before=p.stock;
  if(qty(cmd.expectedStock,'Stock attendu')!==before)fail('Le stock a changé. Recomptez la pièce.',409);
  const actual=qty(cmd.actual,'Comptage réel'),note=text(cmd.note??'','Note',500);
  p.stock=actual;movement(p,actual-before,'Inventaire '+s.name+' : '+before+' → '+actual+(note?' — '+note:''));
  record(s,p,before,actual,note,'count');result={inventoryId:s.id,partId:p.id,before,after:actual,delta:actual-before};
 }else if(cmd.type==='inventory-reopen'){
  const s=requireInventory(),entry=s.entries.find(e=>e.partId===cmd.partId&&!e.reopened);
  if(!entry)fail('Cette référence est déjà à compter.',409);
  const reason=text(cmd.reason,'Motif',500,true);
  entry.reopened={...person(),reason};result={inventoryId:s.id,partId:entry.partId};
 }else if(cmd.type==='inventory-close'||cmd.type==='inventory-stop'){
  const s=requireInventory(),done=countedIds(s);
  const pending=next.parts.filter(p=>!done.has(p.id));
  if(cmd.type==='inventory-close'&&pending.length)fail('Il reste '+pending.length+' référence(s) à compter.',409);
  const reason=cmd.type==='inventory-stop'?text(cmd.reason,'Motif',500,true):'';
  s.status=cmd.type==='inventory-close'?'completed':'stopped';
  s.closed={...person(),reason};s.remaining=pending.map(p=>({...inventoryIdentity(p),stock:p.stock}));
  result={inventoryId:s.id,status:s.status,counted:done.size,remaining:pending.length};
 }else if(cmd.type==='create')result=create(cmd.part);
 else if(cmd.type==='import'){
  if(!Array.isArray(cmd.parts)||!cmd.parts.length||cmd.parts.length>2000)fail('Import : 1 à 2000 pièces attendu.');
  result={created:cmd.parts.map(create).map(p=>p.id)};
 }else{
  if(current&&['count','delete'].includes(cmd.type))fail('Inventaire partagé en cours : utilisez son comptage ou clôturez-le avant de supprimer une fiche.',409);
  const i=next.parts.findIndex(p=>p.id===cmd.partId);if(i<0)fail('Pièce introuvable.',404);const p=next.parts[i];
  if(cmd.type==='edit'){
   if(!cmd.part||Object.hasOwn(cmd.part,'stock')||Object.hasOwn(cmd.part,'id'))fail('Le stock ne peut être modifié dans la fiche.');
   result={...p,...fields(cmd.part,p,actor)};
   result.location=manualLocation(next,p.location,result.location);
   unique(result,next.parts);next.parts[i]=result;
   Locations.record(next,result,p.location,result.location,actor,stamp);
  }else if(cmd.type==='location-assign'){
   result=locationCall(()=>Locations.assign(next,p,cmd,actor,stamp));
  }else if(cmd.type==='delete'){
   if(p.stock!==0)fail('Le stock doit être à zéro avant suppression.',409);next.parts.splice(i,1);result={deleted:p.id};
  }else{
   const before=p.stock;let delta;
   if(cmd.type==='move'){if(!Number.isSafeInteger(cmd.delta)||cmd.delta===0||Math.abs(cmd.delta)>MAX)fail('Mouvement invalide.');delta=cmd.delta}
   else{if(qty(cmd.expectedStock,'Stock attendu')!==before)fail('Le stock a changé. Recomptez la pièce.',409);delta=qty(cmd.actual,'Comptage réel')-before}
   const after=before+delta;if(after<0||after>MAX)fail('Stock résultant invalide.',409);
   const note=text(cmd.note??'','Note',500),who=text(cmd.who??'','Tiers',200);
   if(Object.hasOwn(cmd,'location')){
    if(cmd.type!=='move'||delta<=0)fail('Un emplacement de rangement ne peut être indiqué que pour une entrée.');
    locationCall(()=>Locations.receive(next,p,cmd,actor,stamp));
   }
   p.stock=after;movement(p,delta,cmd.type==='count'?'Inventaire : '+before+' → '+after+(note?' — '+note:''):note,who);
   result={partId:p.id,before,after,delta,...(Object.hasOwn(cmd,'location')?{location:p.location}:{})};
  }
 }
 validateInventories(next);
 validateLocations(next);
 return {state:next,result,audit:{type:cmd.type,actorId:actor.id,actorName:actor.name,at:stamp,result}};
}
module.exports={StockError,empty,apply,brusselsDay,validateInventories,validateLocations};
