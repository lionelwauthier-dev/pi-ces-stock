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
 const env={PiecesOrders:orders,PiecesManufacturers:makers,crypto:{randomUUID:()=>ctx.id()}};
 const js=app.replace(/\nrender\(\);\nvoid bootShared\(\);\s*$/,"\nreturn {connectAccount,openScan,handleCode,openMove,openPart,openLocationAssign,showLocation,render,getState:()=>db,getSelected:()=>selectedLocation,getRevision:()=>revision,setTab};");
 const boot=new Function("globalThis","window","document","Option","fetch","setInterval","setTimeout","clearTimeout","AbortController","cancelAnimationFrame","performance",js);
 const ui=boot(env,env,doc,Opt,fakeFetch,()=>0,()=>0,()=>{},class{constructor(){this.signal={}}abort(){}},()=>{}, {now:()=>1000});
 let n=0;const eq=(a,b,label)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(label+" : "+JSON.stringify([a,b]));n++};
 const submit=id=>el[id].emit("submit");
 await ui.connectAccount(actor);eq(ui.getRevision(),2,"initial revision");
 el.locShelf.value="a";el.locLevel.value="1";el.locPosition.value="1";await submit("locationCreateForm");eq(state.locations,["A-01-01"],"create 1");eq(ui.getSelected(),"A-01-01","selection");eq(el.locPosition.value,"2","increment");
 await submit("locationCreateForm");eq(state.locations,["A-01-01","A-01-02"],"create 2");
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
test('v2.10 : parcours emplacements avec interface et transport simulés',async()=>{const r=await exercise(['web/app.js','web/index.html'].map(p=>fs.readFileSync(path.join(__dirname,p),'utf8')),{D:require('./domain.cjs'),orders:require('./web/orders.js'),makers:require('./web/manufacturers.js')});assert.equal(r.passed,31);});
