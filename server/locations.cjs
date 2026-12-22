'use strict';
function createLocations(){
  'use strict';
  const PREFIX='PIECES-STOCK:1:LOC:';
  const FORMAT=/^[A-Z]{1,3}-(?:0[1-9]|[1-9][0-9]{1,2})-(?:0[1-9]|[1-9][0-9]{1,2})$/;
  class LocationError extends Error{constructor(message,status=400){super(message);this.status=status}}
  const fail=(m,s)=>{throw new LocationError(m,s)};
  const isId=v=>typeof v==='string'&&FORMAT.test(v);
  function identifier(v){
    if(typeof v!=='string')fail('Identifiant d’emplacement requis.');
    const id=v.trim().toUpperCase();
    if(!isId(id))fail('Identifiant invalide : étagère-niveau-emplacement, par exemple A-01-02.');
    return id;
  }
  function parseQR(v){
    if(typeof v!=='string'||!v.startsWith(PREFIX))return null;
    const id=v.slice(PREFIX.length);
    if(!isId(id))fail('QR d’emplacement invalide.');
    return id;
  }
  const qr=id=>PREFIX+identifier(id);
  const known=(state,id)=>(state.locations??[]).includes(id);
  function requireKnown(state,v){
    const id=identifier(v);
    if(!known(state,id))fail('Emplacement '+id+' non créé dans Pièces Stock.');
    return id;
  }
  function create(state,v,actor){
    if(actor.role!=='admin')fail('Création d’emplacement réservée à un administrateur.',403);
    const id=identifier(v);
    if(known(state,id))fail('Cet emplacement existe déjà.');
    (state.locations??=[]).push(id);
    return {location:id};
  }
  function record(state,part,from,to,actor,at){
    if(from===to)return;
    (state.locationHistory??=[]).push({partId:part.id,ref:part.ref,from,to,actorId:actor.id,actorName:actor.name,at});
  }
  function checkManual(state,old,next){
    if(old!==next&&isId(next))requireKnown(state,next);
    if(old!==next&&known(state,old))fail('Utilisez Ranger ou Déplacer pour modifier un emplacement enregistré.');
  }
  function assign(state,part,cmd,actor,at){
    const id=requireKnown(state,cmd.location),old=part.location;
    if(typeof cmd.expectedLocation!=='string'||cmd.expectedLocation!==old)fail('L’emplacement a changé. Actualisez la fiche.',409);
    if(old!==id&&old&&part.stock>0&&cmd.confirmTransfer!==true)fail('Confirmez le déplacement de la totalité du stock de cette référence.');
    part.location=id;
    record(state,part,old,id,actor,at);
    return {partId:part.id,from:old,location:id,stock:part.stock};
  }
  function receive(state,part,cmd,actor,at){
    const id=requireKnown(state,cmd.location),old=part.location;
    if(typeof cmd.expectedLocation!=='string'||cmd.expectedLocation!==old)fail('L’emplacement a changé. Actualisez la fiche.',409);
    if(part.stock>0&&old!==id)fail('Des pièces sont déjà en stock. Utilisez l’emplacement actuel ou attribuez/déplacez tout le stock avant cette entrée.');
    part.location=id;
    record(state,part,old,id,actor,at);
    return id;
  }
  function validate(state){
    if(Object.hasOwn(state,'locations')){
      if(!Array.isArray(state.locations)||state.locations.some(v=>!isId(v))||new Set(state.locations).size!==state.locations.length)fail('Liste des emplacements invalide.');
    }
    if(Object.hasOwn(state,'locationHistory')){
      const str=(v,max,required=false)=>typeof v==='string'&&v.length<=max&&(!required||!!v.trim());
      const stamp=v=>typeof v==='string'&&v.length===24&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
      if(!Array.isArray(state.locationHistory)||state.locationHistory.some(e=>!e||!str(e.partId,100,true)||!str(e.ref,100,true)||!str(e.from,100)||!str(e.to,100)||e.from===e.to||!str(e.actorId,100,true)||!str(e.actorName,100,true)||!stamp(e.at)))fail('Historique des emplacements invalide.');
    }
    return true;
  }
  return Object.freeze({LocationError,PREFIX,isId,identifier,parseQR,qr,known,requireKnown,create,record,checkManual,assign,receive,validate});
}
module.exports=createLocations();
