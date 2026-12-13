/* Catalogue constructeur : aucun prix, seuil, emplacement ou stock. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PiecesManufacturers=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const MAX_ROWS=10000,MAX_COLS=100,MAX_TEXT=8000000;
 const limits=Object.freeze({ref:100,name:200,brand:100,barcode:500,model:2000,category:100,notes:4000,family:150,source:2000,sourceType:150});
 const keys=Object.keys(limits),required=['ref','name','brand'];
 const norm=v=>String(v??'').trim().toLowerCase();
 const header=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const key=p=>JSON.stringify([norm(p.brand),norm(p.ref)]);
 const aliases={
 ref:['reference','ref','reference article','code article','code constructeur','code article constructeur','sku','article'],
 name:['designation','nom','description','libelle','piece','produit'],brand:['marque','fabricant','brand'],
 barcode:['code barres','codebarres','barcode','ean','ean13','gtin'],
 model:['modeles documentes a confirmer','modeles documentes','modeles compatibles','modele compatible','modele','modeles','compatibilite','model'],
 category:['categorie','category','famille de piece'],notes:['vigilance notes','notes','note','remarques','commentaire','commentaires','remarques techniques'],
 family:['type d appareil','type appareil','type de poele','combustible'],source:['source principale url ou fichier','source principale','source','url','notice'],sourceType:['type de source','type source']};
 function entry(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Référence constructeur invalide.');
  const p={};for(const k of keys){const v=raw[k]??'';if(typeof v!=='string')throw Error(k+' : texte attendu.');p[k]=v.trim();if(p[k].length>limits[k]||required.includes(k)&&!p[k])throw Error(k+' : valeur manquante ou trop longue (maximum '+limits[k]+').')}
  for(const k of ['ref','barcode'])if(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufffd\ufffe\uffff]/u.test(p[k])||/^pieces-stock:1:/i.test(p[k]))throw Error('Code constructeur invalide ou préfixe QR réservé.');
  return p;
 }
 function check(list){
  if(!Array.isArray(list)||list.length>MAX_ROWS)throw Error('Maximum '+MAX_ROWS+' références constructeur.');
  const seen=new Set(),codes=new Map();
  for(const p of list){const clean=entry(p);if(keys.some(k=>clean[k]!==p[k])||Object.keys(p).length!==keys.length)throw Error('Données constructeur invalides.');const k=key(p);if(seen.has(k))throw Error('Doublon constructeur : '+p.brand+' / '+p.ref);seen.add(k);
   for(const c of new Set([p.ref,p.barcode].filter(Boolean).map(norm))){const ck=JSON.stringify([norm(p.brand),c]);if(codes.has(ck)&&codes.get(ck)!==k)throw Error('Code ambigu pour '+p.brand+' : '+c);codes.set(ck,k)}
  }
  if(JSON.stringify(list).length>MAX_TEXT)throw Error('Catalogue trop volumineux. Contactez l’administrateur technique.');
  return list;
 }
 function merge(current,incoming){
  check(current);if(!Array.isArray(incoming)||!incoming.length||incoming.length>MAX_ROWS)throw Error('Import constructeur : 1 à '+MAX_ROWS+' références attendues.');
  const rows=incoming.map(entry);check(rows);const all=new Map(current.map(p=>[key(p),p]));let created=0,updated=0,unchanged=0;
  for(const p of rows){const k=key(p),old=all.get(k);if(!old){all.set(k,p);created++;continue}const next={...old};for(const field of keys)if(p[field]&&field!=='ref'&&field!=='brand')next[field]=p[field];if(keys.every(field=>next[field]===old[field]))unchanged++;else{updated++;all.set(k,next)}}
  const entries=[...all.values()];check(entries);return {entries,summary:{created,updated,unchanged,total:entries.length}};
 }
 function search(list,query='',exact=false){
  const q=norm(query);if(q.length>500)throw Error('Recherche trop longue.');const tokens=q.split(/\s+/).filter(Boolean);
  const matches=list.filter(p=>exact?!!q&&[norm(p.ref),norm(p.barcode)].includes(q):tokens.every(t=>norm([p.ref,p.barcode,p.brand,p.name,p.model,p.category,p.family].join(' ')).includes(t)));
  matches.sort((a,b)=>a.brand.localeCompare(b.brand,'fr')||a.ref.localeCompare(b.ref,'fr',{numeric:true}));return {total:list.length,matched:matches.length,items:matches.slice(0,50)};
 }
 function planRows(rows){
  const entries=[],errors=[];if(!Array.isArray(rows)||!rows.length||rows.length>MAX_ROWS+1)return {entries,errors:['Classeur vide ou plus de '+MAX_ROWS+' lignes.']};
  const first=rows.findIndex(r=>Array.isArray(r)&&r.some(v=>String(v??'').trim()));if(first<0)return {entries,errors:['Feuille vide.']};
  const headers=rows[first].map(header),map={};if(headers.length>MAX_COLS)return {entries,errors:['Plus de '+MAX_COLS+' colonnes.']};
  for(const k of keys){const hits=headers.map((h,i)=>aliases[k].includes(h)?i:-1).filter(i=>i>=0);if(hits.length>1)errors.push('Colonnes ambiguës : '+k);map[k]=hits.length===1?hits[0]:-1}
  for(const k of required)if(map[k]<0)errors.push('Colonne obligatoire absente : '+k+' (Référence, Désignation, Marque).');if(errors.length)return {entries,errors};
  for(let i=first+1;i<rows.length;i++){const row=rows[i];if(!row.some(v=>String(v??'').trim()))continue;try{entries.push(entry(Object.fromEntries(keys.map(k=>[k,map[k]<0?'':String(row[map[k]]??'')]))))}catch(e){errors.push('Ligne '+(i+1)+' : '+e.message)}}
  if(!entries.length&&!errors.length)errors.push('Aucune référence.');if(!errors.length)try{check(entries)}catch(e){errors.push(e.message)}return {entries,errors};
 }
 return Object.freeze({MAX_ROWS,MAX_COLS,limits,entry,check,merge,search,planRows});
});
