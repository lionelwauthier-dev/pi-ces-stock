'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
async function exercise(files, modules){
 const [app,html]=files;
 const {D,orders,makers}=modules;
 const actor={id:"test",name:"Démo",role:"admin"},ctx={id:(()=>{let n=0;return ()=>"id"+(++n)})(),now:()=>new Date("2026-12-24T00:00:00Z")};
 const clone=v=>JSON.parse(JSON.stringify(v));let state=D.empty(),rev=0;
 const commit=cmd=>{const out=D.apply(state,cmd,actor,ctx);state=out.state;rev++;return out.result};
 const p=commit({type:"create",part:{ref:"DEMO1",name:"Bougie",stock:0,barcode:"123456"}});
 const p2=commit({type:"create",part:{ref:"DEMO2",name:"Joint",stock:2}});
 const el={},forms={},tabs=[];
 class El {
  constructor(tag="div",attrs={}){this.tagName=tag.toUpperCase();this.id=attrs.id||"";this.hidden=!!attrs.hidden;this.value=attrs.value||"";this.defaultValue=this.value;this.checked=false;this.disabled=false;this.open=false;this.dataset={};this.style={};this.textContent="";this.children=[];this.handlers={};this.classList={add(){},remove(){},toggle(){},contains(){return false}}}
  addEventListener(type,fn){(this.handlers[type]??=[]).push(fn)}
  async emit(type,e={}){for(const fn of this.handlers[type]??[])await fn({preventDefault(){},stopImmediatePropagation(){},target:this,...e})}
  append(...nodes){this.children.push(...nodes)}
  appendChild(node){this.append(node);return node}
  replaceChildren(...nodes){this.children=nodes;if(this.tagName==="SELECT")this.value=nodes[0]?.value??""}
  setAttribute(k,v){this[k]=String(v)} removeAttribute(k){delete this[k]}
  showModal(){if(this.open)throw Error("Dialog already open: "+this.id);this.open=true}
  close(){if(this.open){this.open=false;for(const f of this.handlers.close??[])f({target:this})}}
  reset(){for(const e of forms[this.id]??[]){e.value=e.defaultValue;e.checked=false}}
  getContext(){if(this.tagName!=="CANVAS")return null;return {font:"10px Arial",fillRect(){},fillText(){},measureText(v){return {width:String(v).length*Number(this.font.match(/([\d.]+)px/)[1])*.64}}}}
  toDataURL(){return "data:image/png;base64,iVBORw0KGgoAAA="}
  scrollIntoView(){} focus(){} querySelector(){return null} querySelectorAll(){return []}
 }
 let form=null;
 for(const m of html.matchAll(/<(\/?)([a-z][a-z0-9-]*)([^>]*?)>/gi)){
  const [,close,tag,raw]=m;if(close&&tag.toLowerCase()==="form"){form=null;continue}if(close)continue;
  const attr=Object.fromEntries([...raw.matchAll(/([a-z][a-z0-9-]*)="([^"]*)"/gi)].map(x=>[x[1],x[2]]));if(/(?:^|\s)hidden(?:\s|$)/.test(raw))attr.hidden=true;
  if(attr.id){const e=new El(tag,attr);el[attr.id]=e;if(tag==="form"){form=attr.id;forms[form]=[]}else if(form&&["input","select","textarea"].includes(tag))forms[form].push(e)}
  if(attr["data-tab"]){const e=new El(tag,attr);e.dataset.tab=attr["data-tab"];tabs.push(e)}
 }
 el.filter.value="all";el.sharedInventory.hidden=true;
 const doc={getElementById:id=>{if(!el[id])throw Error("Unknown element "+id);return el[id]},createElement:tag=>new El(tag),addEventListener(){},querySelector:q=>q==="dialog[open]"?Object.values(el).find(e=>e.tagName==="DIALOG"&&e.open):null,querySelectorAll:q=>q==="[data-tab]"?tabs:q==="dialog[open]"?Object.values(el).filter(e=>e.tagName==="DIALOG"&&e.open):[],hidden:false,body:new El("body")};
 function Opt(text,value){const e=new El("option",{value});e.textContent=text;return e}
 const requests=[];
 const fakeFetch=async(url,opt)=>{
  const route=url.replace("/api/","");let status=200,data;
  try{if(route==="stock")data={revision:rev,state:clone(state)};
  else if(route==="commands"){const {expectedRevision,command}=JSON.parse(opt.body);requests.push(command);if(expectedRevision!==rev)throw new D.StockError("Revision obsolète",409);const result=commit(command);data={revision:rev,state:clone(state),result}}
  else if(route==="me")data={user:actor};else if(route.startsWith("manufacturers"))data={matched:false,entries:[]};else throw Error("Unexpected API "+route);
  }catch(e){status=e.status??500;data={error:e.message}}
  return {ok:status===200,status,json:async()=>data};
 };
 const env={PiecesOrders:orders,PiecesManufacturers:makers,crypto:{randomUUID:()=>ctx.id()},qrcode:()=>({addData(v){this.data=v},make(){},getModuleCount(){return 29},isDark(r,c){return (r+c)%2===0}})};
 const js=app.replace(/\nrender\(\);\nvoid bootShared\(\);\s*$/,"\nreturn {connectAccount,openScan,handleCode,openMove,openPart,openLocationAssign,showLocation,render,getState:()=>db,getSelected:()=>selectedLocation,getRevision:()=>revision,setTab};");
 const boot=new Function("globalThis","window","document","Option","fetch","setInterval","setTimeout","clearTimeout","AbortController","cancelAnimationFrame","performance",js);
 const ui=boot(env,env,doc,Opt,fakeFetch,()=>0,()=>0,()=>{},class{constructor(){this.signal={}}abort(){}},()=>{}, {now:()=>1000});
 let n=0;const eq=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+" : "+JSON.stringify([a,b]));n++};
 const submit=id=>el[id].emit("submit");
 await ui.connectAccount(actor);eq(ui.getRevision(),2,"initial revision");
 eq(el.locLabelFormat.value,"50x30","validated default label size");
 el.locLabelFormat.value="50x80";el.locLabelFormat.onchange();eq(el.locLabelCustom.hidden,true,"preset dimensions hidden");
 el.locLabelFormat.value="custom";el.locLabelFormat.onchange();eq(el.locLabelCustom.hidden,false,"custom dimensions shown");
 el.locLabelWidth.value="47";el.locLabelHeight.value="73";el.locLabelWidth.oninput();eq(el.locLabelStatus.textContent,"","clear old format status");
 el.locLabelFormat.value="50x60";el.locLabelFormat.onchange();eq(el.locLabelCustom.hidden,true,"preset selected again");
 el.locShelf.value="a";el.locLevel.value="1";el.locPosition.value="1";await submit("locationCreateForm");eq(state.locations,["A-01-01"],"create 1");eq(ui.getSelected(),"A-01-01","selection");eq(el.locPosition.value,"2","increment");
 await submit("locationCreateForm");eq(state.locations,["A-01-01","A-01-02"],"create 2");
 eq(el.locLabelFormat.value,"50x60","selected format retained when changing locations");
 await Promise.resolve();
 eq(el.locLabelPreviewWrap.hidden,false,"preview automatically shown");
 eq(el.locLabelCanvas.hidden,false,"label drawn");
 eq([el.locLabelCanvas.width,el.locLabelCanvas.height],[800,960],"preview dimensions 50x60");
 eq(el.locLabelPreviewNote.textContent,"50 × 60 mm — A-01-02","preview current location");
 const previewRev=rev;
 for(const [key,w,h] of [["50x30",1000,599],["50x40",800,640],["40x60",640,960],["50x60",800,960],["50x80",800,1280],["50x100",800,1600]]){
  el.locLabelFormat.value=key;el.locLabelFormat.onchange();await Promise.resolve();
  eq([el.locLabelCanvas.hidden,el.locLabelCanvas.width,el.locLabelCanvas.height],[false,w,h],"preview preset "+key);
 }
 el.locLabelFormat.value="custom";el.locLabelFormat.onchange();
 el.locLabelWidth.value="47";el.locLabelHeight.value="73";el.locLabelHeight.oninput();await Promise.resolve();
 eq([el.locLabelCanvas.hidden,el.locLabelCanvas.width,el.locLabelCanvas.height],[false,752,1168],"custom preview");
 el.locLabelWidth.value="80";el.locLabelWidth.oninput();await Promise.resolve();
 eq(el.locLabelCanvas.hidden,true,"invalid custom does not show obsolete preview");
 eq(el.locLabelPreviewNote.textContent.includes("Dimensions admises"),true,"invalid custom message");
 el.locLabelWidth.value="47";el.locLabelWidth.oninput();await Promise.resolve();
 eq(el.locLabelCanvas.hidden,false,"preview recovered");
 el.locLabelFormat.value="50x40";el.locLabelFormat.onchange();
 el.locLabelFormat.value="50x80";el.locLabelFormat.onchange();
 ui.showLocation("A-01-01");ui.showLocation("A-01-02");await Promise.resolve();
 eq(el.locLabelPreviewNote.textContent,"50 × 80 mm — A-01-02","latest location and format win");
 eq([el.locLabelCanvas.width,el.locLabelCanvas.height],[800,1280],"latest canvas dimensions");
 eq(rev,previewRev,"preview never writes to stock");

 const beforeDuplicate=rev;el.locPosition.value="1";await submit("locationCreateForm");eq(rev,beforeDuplicate,"duplicate no write");eq(el.locationStatus.textContent.includes("existe"),true,"duplicate message");
 ui.openScan("lookup");await ui.handleCode("123456");eq(el.foundDialog.open,true,"scan part");eq(el.foundName.textContent,"Bougie","part found");
 el.foundIn.onclick();eq(el.movementDialog.open,true,"entry dialog");
 el.moveQty.value="3";el.moveLocationScan.onclick();await ui.handleCode("PIECES-STOCK:1:LOC:A-01-02");eq(el.moveLocation.value,"A-01-02","scan location");eq(state.parts[0].stock,0,"no write until validation");
 await submit("movementForm");eq(state.parts[0].stock,3,"stock received");eq(state.parts[0].location,"A-01-02","stored location");eq(state.locationHistory.length,1,"history");
 ui.openScan("lookup");await ui.handleCode("PIECES-STOCK:1:LOC:A-01-02");eq(ui.getSelected(),"A-01-02","scan location lookup");eq(el.locDetailSummary.textContent,"1 référence(s) · 3 pièce(s) en stock","location count");
 ui.openMove(p.id,1);el.moveLocationScan.onclick();await ui.handleCode("PIECES-STOCK:1:LOC:A-01-01");eq(el.scanError.textContent.includes("stock existe"),true,"reject unsafe receive");eq(state.parts[0].stock,3,"no erroneous receipt");el.scanDialog.close();el.movementDialog.close();
 ui.openLocationAssign(p.id);el.assignLocationScan.onclick();await ui.handleCode("PIECES-STOCK:1:LOC:A-01-01");eq(el.assignConfirmWrap.hidden,false,"confirmation shown");const prev=rev;await submit("locationAssignForm");eq(rev,prev,"no unconfirmed transfer");el.assignConfirm.checked=true;await submit("locationAssignForm");eq(state.parts[0].stock,3,"transfer preserves qty");eq(state.parts[0].location,"A-01-01","transfer location");
 ui.openLocationAssign(p2.id);el.assignLocation.value="A-01-01";el.assignLocation.onchange();el.assignConfirm.checked=true;await submit("locationAssignForm");eq(state.parts.filter(p=>p.location==="A-01-01").length,2,"shared location");
 ui.openScan("field");await ui.handleCode("PIECES-STOCK:1:LOC:A-01-01");eq(el.scanError.textContent.includes("pas une pièce"),true,"QR namespaces distinct");el.scanDialog.close();
 ui.openScan("locationLookup");await ui.handleCode("PIECES-STOCK:1:LOC:ZZ-01-01");eq(el.scanError.textContent.includes("non créé"),true,"unknown location");el.scanDialog.close();
 ui.openMove(p.id,-1);eq(el.moveLocationWrap.hidden,true,"no scan field for exit");el.moveQty.value="1";await submit("movementForm");eq(state.parts[0].stock,2,"exit works");eq(state.parts[0].location,"A-01-01","exit retains location");
 eq(state.moves.reduce((s,m)=>s+m.delta,0),4,"stock ledger");eq(state.locationHistory.length,3,"audit");
 return {passed:n,requests:requests.map(r=>r.type),state:{locations:state.locations,parts:state.parts.map(p=>({ref:p.ref,stock:p.stock,location:p.location})),moves:state.moves.length,history:state.locationHistory.length,revision:rev}};
}
test('v2.10 : parcours emplacements avec interface et transport simulés',async()=>{const r=await exercise(['web/app.js','web/index.html'].map(p=>fs.readFileSync(path.join(__dirname,p),'utf8')),{D:require('./domain.cjs'),orders:require('./web/orders.js'),makers:require('./web/manufacturers.js')});assert.equal(r.passed,54);});

function checkLabelFormats(M,makeQR,decode){
 let passed=0;
 const eq=(actual,expected,msg)=>{if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error(msg+": "+JSON.stringify([actual,expected]));passed++};
 const ok=(v,msg)=>{if(!v)throw Error(msg);passed++};
 const rejects=(fn,msg)=>{try{fn()}catch{passed++;return}throw Error("Expected rejection: "+msg)};
 function canvasFactory(){
  return {width:0,height:0,pixels:null,getContext(){const c=this;
   c.pixels=decode?new Uint8ClampedArray(c.width*c.height*4):null;
   return {fillStyle:'#fff',font:'10px Arial',fillRect(x,y,w,h){
    if(!c.pixels)return;
    const shade=this.fillStyle==='#000'?0:255;
    for(let r=Math.max(0,Math.floor(y));r<Math.min(c.height,Math.ceil(y+h));r++)for(let col=Math.max(0,Math.floor(x));col<Math.min(c.width,Math.ceil(x+w));col++){
     const i=(r*c.width+col)*4;c.pixels[i]=c.pixels[i+1]=c.pixels[i+2]=shade;c.pixels[i+3]=255;
    }
   },measureText(v){return {width:String(v).length*Number(this.font.match(/([\d.]+)px/)[1])*.64}},fillText(){}};
  },toDataURL(){return 'data:image/png;base64,iVBORw0KGgoAAA='}};
 }
 const formats=M.CLABEL_FORMATS.map(k=>M.locationLabelDimensions(k));
 for(const [w,h] of [[40,30],[40,46],[50,120],[47,73]])formats.push(M.locationLabelDimensions('custom',w,h));
 for(const [w,h] of [[51,80],[39,60],[50,121],[50,29],[50.5,60],['',60]])rejects(()=>M.locationLabelDimensions('custom',w,h),'dimensions '+w+'x'+h);
 rejects(()=>M.locationLabelDimensions('80x50'),'unsupported format');
 rejects(()=>M.buildLocationLabel('A-"01-01',formats[0],makeQR,canvasFactory),'malformed identifier');
 for(const d of formats)for(const loc of ['A-01-01','ZZZ-999-999']){
  const canvas=canvasFactory(),result=M.buildLocationLabel(loc,d,makeQR,()=>canvas),xml=result.xml,label=d.key+' '+loc;
  eq(result.key,d.key,label+' filename format');
  ok(xml.includes('value="PIECES-STOCK:1:LOC:'+loc+'"'),label+' QR payload');
  ok(xml.includes('value="'+loc+'"'),label+' visible identifier');
  const paper=xml.match(/<paper\b[^>]*>/)[0];
  ok(paper.includes('w="'+d.width+'"')&&paper.includes('h="'+d.height+'"'),label+' paper size');
  const objects=[...xml.matchAll(/<drawobj\b[^>]*>/g)].map(m=>m[0]);
  eq(objects.length,4,label+' native objects');
  eq(objects.map(o=>o.match(/\bitemtype="([^"]+)"/)[1]),['5','5','5','8'],label+' editable text and QR');
  ok(objects[3].includes('barcodetype="QR_CODE"'),label+' native QR');
  if(d.key==='50x30'){
   const old=M.clabelLocationPreview(loc,makeQR,canvasFactory);
   eq(xml,M.clabelNativeXml(loc,old.preview,old.fontsize),label+' unchanged standard');
  }else{
   const {objects}=result.layout,qr=objects[3],epsilon=1e-7;
   eq(objects.map(o=>o.z),[1,2,3,4],label+' object order');
   const area=Math.min(48,d.width-2),left=(d.width-area)/2,zone=Math.min(area*.50,d.height-4);
   const center=d.height<=45?left+zone+1+(area-zone-1)/2:d.width/2;
   ok(objects.slice(0,3).every(o=>Math.abs(o.centerX-center)<epsilon&&Math.abs(o.l+o.inkWidth/2-center)<epsilon&&o.inkWidth<=o.w),label+' centered native text');
   const native=[...xml.matchAll(/<drawobj\b[^>]*>/g)].map(m=>m[0]);
   ok(objects.slice(0,3).every((o,i)=>Math.abs(Number(native[i].match(/\bl="([^"]+)"/)[1])+o.inkWidth/2-center)<1e-6),label+' native XML centered origins');
   for(const o of objects)ok(o.l>=0&&o.t>=0&&o.l+o.w<=d.width+epsilon&&o.t+o.h<=d.height+epsilon,label+' object inside paper');
   ok(qr.density>=.375&&qr.quiet===4*qr.density,label+' module size and quiet zone');
   ok(qr.l-qr.quiet>=-epsilon&&qr.t-qr.quiet>=-epsilon&&qr.l+qr.w+qr.quiet<=d.width+epsilon&&qr.t+qr.h+qr.quiet<=d.height+epsilon,label+' quiet zone inside paper');
   for(const o of objects.slice(0,3))ok(o.l+o.w<=qr.l-qr.quiet+epsilon||o.l>=qr.l+qr.w+qr.quiet-epsilon||o.t+o.h<=qr.t-qr.quiet+epsilon||o.t>=qr.t+qr.h+qr.quiet-epsilon,label+' text outside QR quiet zone');
  }
  if(decode){
   const scanned=decode(canvas.pixels,canvas.width,canvas.height);
   eq(scanned?.data,'PIECES-STOCK:1:LOC:'+loc,label+' QR decoded');
  }
 }
 return passed;
}

test('v2.11 : formats Clabel natifs et QR décodables avec les bibliothèques locales',()=>{
 const js=fs.readFileSync(path.join(__dirname,'web/app.js'),'utf8');
 const start=js.indexOf('const LOCATION_QR_PREFIX='),prefixEnd=js.indexOf('function locationIdentifier');
 const nativeStart=js.indexOf('function clabelNativeXml'),modelEnd=js.indexOf('/* CLABEL_FORMAT_MODEL_END */');
 assert.ok(start>=0&&prefixEnd>start&&nativeStart>prefixEnd&&modelEnd>nativeStart);
 const model=new Function(js.slice(start,prefixEnd)+js.slice(nativeStart,modelEnd)+'\nreturn {locationLabelDimensions,clabelLayout,clabelNativeXml,clabelLocationPreview,buildLocationLabel,CLABEL_FORMATS}')();
 assert.equal(checkLabelFormats(model,require('./vendor/qrcode.js'),require('./vendor/jsQR.js')),386);
});
