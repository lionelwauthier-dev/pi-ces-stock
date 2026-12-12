'use strict';
const {validTarget}=require('./web/orders.js');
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
function fields(raw,old){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('Fiche invalide.');
 const f=(k,d='')=>Object.hasOwn(raw,k)?raw[k]:old?.[k]??d;
 const p={ref:code(f('ref'),'Référence',100,true),barcode:code(f('barcode'),'Code-barres',500),name:text(f('name'),'Désignation',200,true)};
 for(const [k,max] of Object.entries({brand:100,model:250,category:100,location:100,supplier:150,notes:1000}))p[k]=text(f(k),k,max);
 p.min=qty(f('min',1),'Seuil');p.target=f('target',null);if(!validTarget(p.target,p.min))fail('Le stock cible doit être supérieur au seuil et inférieur ou égal à '+MAX+'.');p.purchase=price(f('purchase',null));p.photo=photo(f('photo'));return p;
}
function unique(p,parts){
 const keys=[norm(p.ref),norm(p.barcode)].filter(Boolean);
 if(parts.some(x=>x.id!==p.id&&[norm(x.ref),norm(x.barcode)].filter(Boolean).some(k=>keys.includes(k))))fail('Référence ou code-barres déjà utilisé.',409);
}
function brusselsDay(now){
 const f=new Intl.DateTimeFormat('fr-BE',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=Object.fromEntries(f.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
}
function apply(state,cmd,actor,ctx){
 if(!actor||!['admin','collaborator'].includes(actor.role)||!actor.id||!actor.name)fail('Authentification requise.',401);
 if(!cmd||typeof cmd!=='object'||Array.isArray(cmd)||!['create','edit','move','count','delete','import'].includes(cmd.type))fail('Opération inconnue.');
 if(cmd.type==='delete'&&actor.role!=='admin')fail('Réservé à un administrateur.',403);
 const next=JSON.parse(JSON.stringify(state)),now=ctx.now(),stamp=now.toISOString(),date=ctx.day?ctx.day(now):brusselsDay(now);
 function movement(p,delta,note,who=''){
  if(delta)next.moves.push({id:ctx.id(),partId:p.id,ref:p.ref,name:p.name,delta,date,who,note,created:stamp,actorId:actor.id,actorName:actor.name});
 }
 function create(raw){
  const p={...fields(raw),id:ctx.id(),stock:qty(raw.stock??0,'Stock initial')};
  unique(p,next.parts);next.parts.push(p);movement(p,p.stock,'Stock initial');return p;
 }
 let result;
 if(cmd.type==='create')result=create(cmd.part);
 else if(cmd.type==='import'){
  if(!Array.isArray(cmd.parts)||!cmd.parts.length||cmd.parts.length>2000)fail('Import : 1 à 2000 pièces attendu.');
  result={created:cmd.parts.map(create).map(p=>p.id)};
 }else{
  const i=next.parts.findIndex(p=>p.id===cmd.partId);if(i<0)fail('Pièce introuvable.',404);const p=next.parts[i];
  if(cmd.type==='edit'){
   if(!cmd.part||Object.hasOwn(cmd.part,'stock')||Object.hasOwn(cmd.part,'id'))fail('Le stock ne peut être modifié dans la fiche.');
   result={...p,...fields(cmd.part,p)};unique(result,next.parts);next.parts[i]=result;
  }else if(cmd.type==='delete'){
   if(p.stock!==0)fail('Le stock doit être à zéro avant suppression.',409);next.parts.splice(i,1);result={deleted:p.id};
  }else{
   const before=p.stock;let delta;
   if(cmd.type==='move'){if(!Number.isSafeInteger(cmd.delta)||cmd.delta===0||Math.abs(cmd.delta)>MAX)fail('Mouvement invalide.');delta=cmd.delta}
   else{if(qty(cmd.expectedStock,'Stock attendu')!==before)fail('Le stock a changé. Recomptez la pièce.',409);delta=qty(cmd.actual,'Comptage réel')-before}
   const after=before+delta;if(after<0||after>MAX)fail('Stock résultant invalide.',409);
   const note=text(cmd.note??'','Note',500),who=text(cmd.who??'','Tiers',200);
   p.stock=after;movement(p,delta,cmd.type==='count'?'Inventaire : '+before+' → '+after+(note?' — '+note:''):note,who);
   result={partId:p.id,before,after,delta};
  }
 }
 return {state:next,result,audit:{type:cmd.type,actorId:actor.id,actorName:actor.name,at:stamp,result}};
}
module.exports={StockError,empty,apply,brusselsDay};
