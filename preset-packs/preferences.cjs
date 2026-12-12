'use strict';
// Only this allowlist crosses a machine boundary. Never copy the panel storage,
// host preferences, workspace links, project paths or other packs into a ZIP.
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const dict=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const colors=['red','orange','yellow','green','blue','purple'];
const unique=list=>Array.from(new Set(list));
const requireValid=(ok,detail)=>{if(!ok)throw Error('Invalid preset preferences: '+detail);};
const safeId=id=>typeof id==='string'&&id.length<=256&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(id)&&!own(Object.prototype,id)&&id!=='prototype';
const header={schemaVersion:1,kind:'contentrium-browse-preferences'};
function categories(entries){
 const names=new Set(['']),items=new Map();
 for(const e of entries){
  requireValid(safeId(e.id)&&!items.has(e.id)&&Array.isArray(e.variants),'item');
  items.set(e.id,new Set(e.variants.map(v=>v.id)));
  let parts=Array.isArray(e.category)?e.category:[];
  for(let i=1;i<=parts.length;i++)names.add(parts.slice(0,i).join(' / '));
 }
 return {names,items};
}
function snapshot(ui,entries){
 const {names,items}=categories(entries),owned=k=>typeof k==='string'&&names.has(k)&&!k.startsWith('@library');
 const favorites=unique((ui.favorites||[]).filter(k=>items.has(k)));
 const expanded=unique((ui.expanded||[]).filter(owned));
 const labels={},selectedVariants={};
 for(const [k,v] of Object.entries(ui.labels||{})){
  if(colors.includes(v)&&k.length<=512&&((k.startsWith('item:')&&items.has(k.slice(5)))||
     (k.startsWith('category:')&&owned(k.slice(9)))))labels[k]=v;
 }
 for(const [k,v] of Object.entries(ui.selectedVariants||{})){
  if(items.has(k)&&items.get(k).has(v)&&safeId(v))selectedVariants[k]=v;
 }
 const labelFilters=unique((ui.labelFilters||[]).filter(x=>colors.includes(x)||x==='none'));
 const width=String(ui.gridSize||'190');
 return {...header,favorites,labels,expanded,category:owned(ui.category)?ui.category:'',
  focusFolder:owned(ui.focusFolder)?ui.focusFolder:'',selectedVariants,
  gridSize:/^(1[5-9]0|2[0-9]0|3[0-2]0)$/.test(width)?width:'190',
  treeWidth:/^[1-9]\d{1,2}px$/.test(ui.treeWidth)?ui.treeWidth:'',
  labelFilters,favoritesOnly:ui.favoritesOnly===true};
}
function validate(p,entries){
 requireValid(dict(p)&&p.schemaVersion===1&&p.kind===header.kind,'schema');
 for(const key of ['favorites','expanded','labelFilters'])requireValid(Array.isArray(p[key]),key);
 requireValid(dict(p.labels)&&dict(p.selectedVariants)&&p.favorites.length<=2048&&Object.keys(p.labels).length<=2048,'limits');
 const clean=snapshot(p,entries);
 requireValid(Object.keys(p).length===Object.keys(clean).length,'unknown field');
 for(const k of Object.keys(clean))requireValid(own(p,k)&&JSON.stringify(p[k])===JSON.stringify(clean[k]),k);
 return clean;
}
// A pair is accepted only when every category, type, default and variant agrees.
// The portable IDs own edit state. Earlier recipe IDs are aliases, never guesses.
function pair(reference,live){
 requireValid(reference.length===live.length,'catalog sizes');
 const groups=Object.create(null),variants=Object.create(null),previews=Object.create(null);
 const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 const groupIds=new Set(live.map(e=>e.id)),variantIds=new Set();
 requireValid(groupIds.size===live.length,'group IDs');
 for(let i=0;i<live.length;i++){
  const a=reference[i],b=live[i];
  requireValid(a&&b&&safeId(a.id)&&safeId(b.id)&&!own(groups,a.id)&&(!groupIds.has(a.id)||a.id===b.id)&&
   a.name===b.name&&Array.isArray(b.category)&&same(a.category,b.category)&&Array.isArray(a.variants)&&Array.isArray(b.variants)&&
   a.variants.length>0&&a.variants.length===b.variants.length,'catalog match');
  groups[a.id]=b.id;
  for(let j=0;j<b.variants.length;j++){
   const v=a.variants[j],w=b.variants[j];
   requireValid(v&&w&&safeId(v.id)&&!own(variants,v.id)&&/^[a-f0-9]{1,32}$/.test(w.id)&&!variantIds.has(w.id)&&
    v.name===w.name&&v.type===w.type&&[1,3,10,11].includes(w.type)&&!w.recipe&&w.available===true&&dict(w.generator)&&
    (v.id===a.defaultId)===(w.id===b.defaultId),'variant match');
   variants[v.id]=w.id;variantIds.add(w.id);
   if(/^cpr_[a-f0-9]{24}$/.test(v.id))previews[w.id]=v.id;
  }
  requireValid(b.variants.some(v=>v.id===b.defaultId),'default');
 }
 return {groups,variants,previews};
}
function translate(local,aliases){
 const groups=aliases?.groups||{},variants=aliases?.variants||{};
 const group=k=>own(groups,k)?groups[k]:k,labels={},selectedVariants={};
 for(const [k,v] of Object.entries(local.labels||{})){
  const key=k.startsWith('item:')?'item:'+group(k.slice(5)):k;
  if(key.startsWith('category:')||key.startsWith('item:'))labels[key]=v;
 }
 for(const [k,v] of Object.entries(local.selectedVariants||{})){
  const key=group(k);
  if(!own(Object.prototype,key)&&key!=='prototype')selectedVariants[key]=own(variants,v)?variants[v]:v;
 }
 return {...local,favorites:unique((local.favorites||[]).map(group)),labels,selectedVariants};
}
function merge(local,incoming,history={},aliases){
 const ui=translate(local,aliases),seen=translate(history,aliases);
 // Keep a record of previously offered defaults, including stars the user removed.
 // A new revision may add defaults. Reopening the same pack must be idempotent.
 const prior=new Set(seen.favorites);
 ui.favorites=unique(ui.favorites.concat(incoming.favorites.filter(id=>!prior.has(id))));
 for(const key of ['labels','selectedVariants']){
  for(const [id,value] of Object.entries(incoming[key])){
   if(!own(seen[key],id)&&!own(ui[key],id))ui[key][id]=value;
  }
 }
 requireValid(ui.favorites.length<=2048&&Object.keys(ui.labels).length<=2048,'merged settings exceed panel limits');
 if(!history.layout){
  const localFolders=(ui.expanded||[]).filter(k=>k&&k!=='Animated Fonts');
  if(!ui.category&&!ui.focusFolder){
   ui.category=incoming.category;ui.focusFolder=incoming.focusFolder;
  }
  ui.expanded=unique(incoming.expanded.concat(localFolders));
  if(!ui.gridSize||String(ui.gridSize)==='190')ui.gridSize=incoming.gridSize;
  if(!ui.treeWidth)ui.treeWidth=incoming.treeWidth;
  if(!ui.labelFilters?.length)ui.labelFilters=incoming.labelFilters.slice();
  if(!ui.favoritesOnly)ui.favoritesOnly=incoming.favoritesOnly;
 }
 const next={layout:true,favorites:unique(seen.favorites.concat(incoming.favorites)),
  labels:{...seen.labels,...incoming.labels},selectedVariants:{...seen.selectedVariants,...incoming.selectedVariants}};
 return {ui,history:next};
}
module.exports={snapshot,validate,pair,translate,merge};
