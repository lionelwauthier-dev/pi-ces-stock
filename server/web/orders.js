/* Shared, deterministic purchasing draft and workbook helpers. No stock writes. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;else root.PiecesOrders=api;
})(globalThis,function(){
 'use strict';
 const MAX=1000000000,EXCEL_CENTS=999999999999999n;
 function validTarget(value,min){return value===undefined||value===null||(Number.isSafeInteger(value)&&value>min&&value<=MAX)}
 function effectiveTarget(p){return p.target??Math.min(MAX,p.min+1)}
 function suggested(p){return Math.max(0,effectiveTarget(p)-(p.available??p.stock))}
 function validQuantity(q,row){return Number.isSafeInteger(q)&&q>=0&&q<=MAX-row.stock}
 const key=v=>String(v??'').trim().toLocaleLowerCase('fr');
 function makeDraft(parts){
  const groups=new Map();
  for(const p of parts){
   if((p.available??p.stock)>p.min)continue;
   const supplier=String(p.supplier??'').trim(),k=key(supplier);
   if(!groups.has(k))groups.set(k,{key:k,label:supplier||'Fournisseur non renseigné',rows:[]});
   const q=Math.min(MAX-p.stock,suggested(p));
   groups.get(k).rows.push({id:p.id,ref:p.ref,name:p.name,brand:p.brand,stock:p.stock,min:p.min,target:effectiveTarget(p),defaultTarget:p.target==null,suggested:q,qty:q,price:p.purchase??null});
  }
  return [...groups.values()].sort((a,b)=>a.label.localeCompare(b.label,'fr',{sensitivity:'base'})||a.key.localeCompare(b.key,'fr')).map(g=>({...g,rows:g.rows.sort((a,b)=>a.name.localeCompare(b.name,'fr')||a.ref.localeCompare(b.ref,'fr'))}));
 }
 function lineCents(row){return row.price===null?null:BigInt(Math.round(row.price*100))*BigInt(row.qty)}
 function summarize(rows){
  let invalid=0,lines=0,units=0,missing=0,cents=0n;
  for(const r of rows){
   if(!validQuantity(r.qty,r)){invalid++;continue}
   if(!r.qty)continue;
   lines++;units+=r.qty;
   const v=lineCents(r);if(v===null)missing++;else cents+=v;
  }
  return {invalid,lines,units,missing,cents,exportable:!invalid&&lines>0&&Number.isSafeInteger(units)&&cents<=EXCEL_CENTS};
 }
 function money(cents){return (cents/100n).toLocaleString('fr-BE')+','+String(cents%100n).padStart(2,'0')+' €'}
 function buildWorkbook(XLSX,groups){
  const total=summarize(groups.flatMap(g=>g.rows));
  if(!total.exportable)throw Error('Quantités invalides, aucune pièce sélectionnée ou montant trop élevé.');
  const headers=['Fournisseur','Référence','Désignation','Marque','Stock','Seuil','Stock cible appliqué','Qté conseillée','Qté à commander','Prix unitaire HTVA (EUR)','Montant HTVA (EUR)'];
  const rows=[headers],ranges=[];
  for(const group of groups){
   const selected=group.rows.filter(r=>r.qty>0);
   if(!selected.length)continue;
   const start=rows.length+1;
   for(const r of selected)rows.push([group.label,String(r.ref),r.name,r.brand,r.stock,r.min,r.target,r.suggested,r.qty,r.price,r.price===null?null:Number(lineCents(r))/100]);
   ranges.push({group,start,end:rows.length,summary:summarize(selected)});
  }
  const ws=XLSX.utils.aoa_to_sheet(rows),fmt='#,##0.00';
  for(let n=2;n<=rows.length;n++){
   const j=ws['J'+n],k='K'+n,f='IF(OR(I'+n+'=0,J'+n+'=""),"",ROUND(I'+n+'*J'+n+',2))';
   if(j){j.z=fmt;ws[k]={t:'n',v:rows[n-1][10],f,z:fmt}}
   else ws[k]={t:'s',v:'',f};
  }
  ws['!cols']=[{wch:28},{wch:23},{wch:38},{wch:20},{wch:10},{wch:10},{wch:23},{wch:17},{wch:20},{wch:25},{wch:24}];
  ws['!autofilter']={ref:'A1:K'+rows.length};
  const sums=[['Fournisseur','Références','Quantité totale','Montant connu HTVA (EUR)','Prix manquants']];
  for(const x of ranges)sums.push([x.group.label,x.summary.lines,x.summary.units,Number(x.summary.cents)/100,x.summary.missing]);
  const ss=XLSX.utils.aoa_to_sheet(sums);
  for(let i=0;i<ranges.length;i++){
   const x=ranges[i],n=i+2,range=col=>'Commande!'+col+x.start+':'+col+x.end;
   ss['B'+n].f='COUNTIF('+range('I')+',">0")';
   ss['C'+n].f='SUM('+range('I')+')';
   ss['D'+n].f='SUM('+range('K')+')';ss['D'+n].z=fmt;
   ss['E'+n].f='COUNTIFS('+range('I')+',">0",'+range('J')+',"")';
  }
  ss['!cols']=[{wch:30},{wch:16},{wch:19},{wch:30},{wch:20}];
  ss['!autofilter']={ref:'A1:E'+sums.length};
  XLSX.utils.sheet_add_aoa(ss,[['Brouillon non envoyé — le stock reste inchangé.'],['Le montant connu exclut les prix manquants.'],['Les stocks, seuils et cibles sont ceux de la préparation.']],{origin:'A'+(sums.length+2)});
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,ws,'Commande');
  XLSX.utils.book_append_sheet(book,ss,'Totaux fournisseurs');
  return book;
 }
 return Object.freeze({MAX,validTarget,effectiveTarget,suggested,validQuantity,makeDraft,lineCents,summarize,money,buildWorkbook});
});
