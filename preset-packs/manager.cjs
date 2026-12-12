'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),child=require('child_process');
const prefs=require('./preferences.cjs');
const product='Contentrium Preset',kind='contentrium-preset-pack',manifestName='contentrium-pack.json';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function need(ok,message){if(!ok)throw Error(message);}
function parse(file){return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));}
function safeName(name){
 need(typeof name==='string'&&!/[\\:\x00-\x1f<>"|?*]/.test(name)&&!name.startsWith('/'),'Invalid pack path');
 need(name.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[. ]$/.test(p)&&!/^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|$)/i.test(p)),'Unsafe pack path');
 need(/^(contentrium-pack\.json|catalog\.json|preferences\.json|library\/(?:catalog\.json|preview-(?:media|profiles)\.json|source-profiles\.json|previews\/[0-9a-f]{1,32}\.webm|audio\/(?:library\.json|[A-Za-z0-9][A-Za-z0-9._ -]*\.wav))|recipes\/cpr_[a-f0-9]{24}\.cpr\.json|previews\/cpr_[a-f0-9]{24}\.webm|operations\/(index\.json|text-index\.json|cpr_[a-f0-9]{24}\.operations\.json)|sounds\/.+\.wav)$/.test(name),'Unsupported pack file');return name;
}
function noLinks(file,checked){let current=path.resolve(file);while(true){if(checked&&checked.has(current))return;if(fs.existsSync(current))need(!fs.lstatSync(current).isSymbolicLink(),'Pack storage cannot contain links');if(checked)checked.add(current);const parent=path.dirname(current);if(parent===current)return;current=parent;}}
function inside(root,file){const relative=path.relative(path.resolve(root),path.resolve(file));return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);}
function atomic(file,bytes){noLinks(file);fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(temp,bytes,{flag:'wx'});fs.renameSync(temp,file);}
function fileHash(file){return new Promise((resolve,reject)=>{const h=crypto.createHash('sha256'),stream=fs.createReadStream(file);stream.on('data',b=>h.update(b));stream.on('end',()=>resolve(h.digest('hex')));stream.on('error',reject);});}
function validate(manifest){
 need(manifest&&manifest.schemaVersion===1&&manifest.product===product&&manifest.kind===kind,'Not a Contentrium preset pack');
 need(typeof manifest.id==='string'&&typeof manifest.version==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(manifest.id)&&/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,63}$/.test(manifest.version),'Invalid pack identity');
 need(Array.isArray(manifest.files)&&manifest.files.length>0&&manifest.files.length<=50000,'Pack file count limit');
 const seen=new Set();let total=0;
 for(const row of manifest.files){safeName(row.path);need(row.path!==manifestName&&!seen.has(row.path.toLowerCase()),'Duplicate pack file');seen.add(row.path.toLowerCase());need(Number.isSafeInteger(row.size)&&row.size>=0&&row.size<=2147483648&&/^[a-f0-9]{64}$/.test(row.sha256),'Invalid pack file identity');total+=row.size;}
 need(total===manifest.totalBytes&&total<=68719476736,'Pack expanded size limit');need(seen.has('catalog.json'),'Pack catalog required');return manifest;
}
function checkContents(root,manifest){
 const files=new Map(manifest.files.map(f=>[f.path,f])),catalog=parse(path.join(root,'catalog.json'));need(catalog.product===product&&catalog.schemaVersion===1&&Array.isArray(catalog.entries),'Invalid pack catalog');
 const variants=new Set();let accepted=0,sounds=0;
 for(const group of catalog.entries)for(const v of group.variants||[]){need(typeof v.id==='string'&&!variants.has(v.id),'Duplicate catalog variant');variants.add(v.id);if(v.recipe){need(v.recipe==='recipes/'+v.id+'.cpr.json'&&files.has(v.recipe),'Missing exact recipe');}}
 for(const name of ['index.json','text-index.json'])if(files.has('operations/'+name)){
  const index=parse(path.join(root,'operations',name));need(index.product===product&&index.kind==='contentrium-operation-library'&&Array.isArray(index.entries),'Invalid operation pack');
  for(const e of index.entries){need(variants.has(e.variantId)&&e.file===e.variantId+'.operations.json'&&files.get('operations/'+e.file)?.sha256===e.sha256&&files.get('recipes/'+e.variantId+'.cpr.json')?.sha256===e.recipeSha256,'Operation payload differs from acceptance');accepted++;}
 }
 for(const file of manifest.files)if(file.path.startsWith('sounds/'))sounds++;
 need(manifest.counts&&manifest.counts.variants===variants.size&&manifest.counts.accepted===accepted&&manifest.counts.sounds===sounds,'Pack counts differ from actual contents');
 return {variants:variants.size,accepted,sounds};
}

// Both modes keep the original operation graph in the archive. The optional
// portable library is a second, independently authored catalog for the panel.
function loadLibrary(root,manifest,catalog){
 const names=new Set(manifest.files.map(f=>f.path));
 let aliases=null,live=catalog||parse(path.join(root,'catalog.json'));
 if(names.has('library/catalog.json')){
  const next=parse(path.join(root,'library','catalog.json'));
  need(next.schemaVersion===1&&next.product===product&&Array.isArray(next.entries),'Invalid portable catalog');
  aliases=prefs.pair(live.entries,next.entries);live=next;
  for(const e of live.entries)for(const v of e.variants){
   if(v.renderedPreview)need(v.renderedPreview==='library/previews/'+v.id+'.webm'&&names.has(v.renderedPreview),'Invalid local video');
   if(names.has('previews/'+aliases.previews[v.id]+'.webm')&&!v.renderedPreview)v.renderedPreview='contentrium-library://'+aliases.previews[v.id];
  }
 }else need(!manifest.files.some(f=>f.path.startsWith('library/')),'Missing portable library');
 const profileRecord=manifest.files.find(f=>f.path==='preferences.json');
 let preferences=null;
 if(profileRecord){
  need(profileRecord.size<=4194304,'Preferences size limit');
  const bytes=fs.readFileSync(path.join(root,'preferences.json'));
  need(sha(bytes)===profileRecord.sha256,'Preferences differ from manifest');
  preferences=prefs.validate(JSON.parse(bytes.toString('utf8')),live.entries);
 }
 return {catalog:live,preferences,aliases};
}
function registered(appData){
 const base=path.join(appData,'Contentrium','Preset'),loc=path.join(base,'ConvertedLibrary.location.json');
 noLinks(loc);need(fs.existsSync(loc),'먼저 프리셋 팩 ZIP을 등록하세요.');
 const pointer=parse(loc),root=pointer.libraryRoot;
 need(pointer.schemaVersion===1&&pointer.product===product&&typeof root==='string'&&path.isAbsolute(root)&&
  path.dirname(path.resolve(root))===path.resolve(base,'Packs'),'등록한 ZIP 팩만 내보낼 수 있습니다.');
 const file=path.join(root,manifestName);noLinks(file);
 const bytes=fs.readFileSync(file);need(sha(bytes)===pointer.manifestSha256,'Installed pack manifest changed');
 const manifest=validate(JSON.parse(bytes.toString('utf8')));
 need(manifest.id===pointer.packId&&manifest.version===pointer.packVersion,'Installed pack identity changed');
 return {root,manifest,pointer};
}
function readPanelPack(appData,catalog){
 const {root,manifest,pointer}=registered(appData);
 return {...loadLibrary(root,manifest,catalog),id:manifest.id,digest:pointer.manifestSha256,root};
}
// Keep a compact, data-only index for the host. AE's strict parser would
// otherwise block the UI on the full catalog before the first selection.
function hostIndex(root,library,manifest){
 if(!library.aliases)return;
 const groups=Array.from({length:8},()=>[]),chunks=[],records=[],accepted=[];
 const dir=path.join(root,'host-data');fs.mkdirSync(dir);
 function flush(){
  if(!records.length)return;
  fs.writeFileSync(path.join(dir,chunks.length+'.json'),JSON.stringify(records),{flag:'wx'});
  chunks.push(records.map(row=>row.variant.id).join(','));records.length=0;
 }
 for(const entry of library.catalog.entries)for(const variant of entry.variants){
  const g=variant.generator,t=variant.sourceTraits||{};
  if(variant.type===10||(variant.type===11&&g.kind==='precomp')){
   const timing=typeof t.hasInOutAnims==='boolean'?t.hasInOutAnims:g.independent===true?g.hasInOutAnims===true:g.kind!=='camera';
   const audio=typeof t.containsAudio==='boolean'?t.containsAudio:g.containsAudio===true;
   const texture=typeof t.canBeUsedAsTexture==='boolean'?t.canBeUsedAsTexture:g.canBeUsedAsTexture===true;
   groups[Number(timing)+2*Number(audio)+4*Number(texture)].push(variant.id);
  }
  records.push({entry:{id:entry.id,name:entry.name,category:entry.category,defaultId:entry.defaultId},variant});
  if(records.length===32)flush();
 }
 flush();
 for(const name of ['index.json','text-index.json']){
  const f=path.join(root,'operations',name);
  if(fs.existsSync(f))for(const op of parse(f).entries){
   const id=library.aliases.variants[op.variantId];need(id,'Unknown operation alias');
   accepted.push([op.variantId,id]);
  }
 }
 const content={schemaVersion:1,chunks,groups:groups.map(ids=>ids.join(',')),accepted};
 fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify(content),{flag:'wx'});
}
async function exportZip({archive,appData=process.env.APPDATA,ui,onProgress,expectedRoot}){
 need(typeof archive==='string'&&path.isAbsolute(archive)&&/\.zip$/i.test(archive),'ZIP 파일 경로가 필요합니다.');
 noLinks(archive);need(!fs.existsSync(archive),'같은 이름의 파일이 있습니다. 새 파일 이름을 지정하세요.');
 const {root,manifest,pointer}=registered(appData);
 if(expectedRoot!==undefined)need(expectedRoot===root,'등록한 팩으로 내보내려면 AE를 다시 여세요.');
 need(!inside(path.join(appData,'Contentrium','Preset'),archive),'팩 저장 폴더 밖에 저장하세요.');
 const {catalog}=loadLibrary(root,manifest),settings=prefs.validate(prefs.snapshot(ui,catalog.entries),catalog.entries);
 const bytes=Buffer.from(JSON.stringify(settings));need(bytes.length<=4194304,'Preferences size limit');
 const work=path.join(path.dirname(archive),'.cp-export-'+crypto.randomUUID()),output=path.join(work,'pack.zip');
 fs.mkdirSync(work);
 try{
  const sources=[],records=[],checked=new Set();
  for(const row of manifest.files){
   if(row.path==='preferences.json')continue;
   const source=path.join(root,row.path);noLinks(source,checked);
   if(sources.length%256===0)await new Promise(resolve=>setImmediate(resolve));
   need(fs.statSync(source).size===row.size,'Installed pack size changed');
   sources.push({...row,source});records.push(row);
  }
  const profile=path.join(work,'preferences.json');
  fs.writeFileSync(profile,bytes,{flag:'wx'});
  const record={path:'preferences.json',size:bytes.length,sha256:sha(bytes)};
  records.push(record);sources.push({...record,source:profile});
  const file=path.join(work,manifestName);
  const updated={schemaVersion:1,kind,product,id:manifest.id,version:manifest.version,
    counts:{variants:manifest.counts.variants,accepted:manifest.counts.accepted,sounds:manifest.counts.sounds},
    totalBytes:records.reduce((n,row)=>n+row.size,0),files:records.map(({path,size,sha256})=>({path,size,sha256}))};
  fs.writeFileSync(file,JSON.stringify(validate(updated)),{flag:'wx'});
  await worker({mode:'build',archive:output,work,manifest:file,sources,verify:true},onProgress);
  need(registered(appData).pointer.manifestSha256===pointer.manifestSha256,'Active pack changed during export');
  need(!fs.existsSync(archive),'Output ZIP already exists');
  await fs.promises.copyFile(output,archive,fs.constants.COPYFILE_EXCL);
  return {archive,favorites:settings.favorites.length,labels:Object.keys(settings.labels).length};
 }finally{
  noLinks(work);need(path.dirname(work)===path.dirname(archive)&&path.basename(work).startsWith('.cp-export-'),'Unexpected export path');
  fs.rmSync(work,{recursive:true,force:true});
 }
}
async function worker(job,onProgress){
 noLinks(job.work);fs.mkdirSync(job.work,{recursive:true});const request=path.join(job.work,'request.json'),progress=path.join(job.work,'progress.json');
 fs.writeFileSync(request,JSON.stringify({...job,progress}),{flag:'wx'});
 return new Promise((resolve,reject)=>{
  const proc=child.spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-File',path.join(__dirname,'zip-worker.ps1'),'-Request',request],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  let error='';proc.stderr.on('data',b=>{error=(error+b.toString()).slice(-4000);});
  const timer=setInterval(()=>{if(onProgress)try{if(fs.existsSync(progress))onProgress(parse(progress));}catch{}},500);
  proc.once('error',e=>{clearInterval(timer);reject(e);});proc.once('exit',code=>{clearInterval(timer);if(code===0){if(onProgress&&fs.existsSync(progress))onProgress(parse(progress));resolve();}else reject(Error('Preset ZIP operation failed: '+error));});
 });
}
async function build({libraryRoot,operationsRoot,archive,id='contentrium-personal-library',version='2026.10.19',onProgress}){
 libraryRoot=path.resolve(libraryRoot);operationsRoot=path.resolve(operationsRoot);archive=path.resolve(archive);need(!fs.existsSync(archive),'Output ZIP already exists');
 const work=archive+'.work-'+crypto.randomUUID();fs.mkdirSync(work,{recursive:true});const sources=[];
 async function add(source,relative){safeName(relative);noLinks(source);const info=fs.statSync(source);need(info.isFile(),'Pack source must be a file');sources.push({source:path.resolve(source),path:relative,size:info.size,sha256:await fileHash(source)});}
 await add(path.join(libraryRoot,'catalog.json'),'catalog.json');
 for(const [folder,target]of [['recipes','recipes'],['previews','previews'],['Contentrium Sounds','sounds']]){
  async function walk(dir,parts){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);need(!entry.isSymbolicLink(),'Pack source links forbidden');if(entry.isDirectory())await walk(file,parts.concat(entry.name));else await add(file,parts.concat(entry.name).join('/'));}}
  const source=path.join(libraryRoot,folder);if(fs.existsSync(source))await walk(source,[target]);
 }
 for(const name of ['index.json','text-index.json'])if(fs.existsSync(path.join(operationsRoot,name))){const index=parse(path.join(operationsRoot,name));await add(path.join(operationsRoot,name),'operations/'+name);for(const entry of index.entries)await add(path.join(operationsRoot,entry.file),'operations/'+entry.file);}
 const catalog=parse(path.join(libraryRoot,'catalog.json')),manifest={schemaVersion:1,product,kind,id,version,counts:{variants:catalog.entries.reduce((n,e)=>n+e.variants.length,0),accepted:sources.filter(f=>f.path.endsWith('.operations.json')).length,sounds:sources.filter(f=>f.path.startsWith('sounds/')).length},totalBytes:sources.reduce((n,f)=>n+f.size,0),files:sources.map(({source,...record})=>record)};
 validate(manifest);const manifestFile=path.join(work,manifestName);fs.writeFileSync(manifestFile,JSON.stringify(manifest));
 await worker({mode:'build',work,archive,manifest:manifestFile,sources},onProgress);
 return {archive,bytes:fs.statSync(archive).size,sha256:await fileHash(archive),manifestSha256:sha(fs.readFileSync(manifestFile)),counts:manifest.counts,totalBytes:manifest.totalBytes};
}
async function importZip({archive,appData=process.env.APPDATA,onProgress}){
 need(appData&&typeof archive==='string'&&path.isAbsolute(archive)&&/\.zip$/i.test(archive),'Select an absolute ZIP file path');noLinks(archive);need(fs.statSync(archive).isFile(),'ZIP file missing');
 const base=path.join(path.resolve(appData),'Contentrium/Preset'),packs=path.join(base,'Packs');noLinks(base);fs.mkdirSync(packs,{recursive:true});
 const token=crypto.randomUUID(),work=path.join(packs,'.job-'+token),stage=path.join(packs,'.incoming-'+token);need(inside(packs,stage),'Owned staging path required');
 try {
 await worker({mode:'extract',archive,stage,work},onProgress);
 const manifestBytes=fs.readFileSync(path.join(stage,manifestName)),manifest=validate(JSON.parse(manifestBytes.toString('utf8'))),counts=checkContents(stage,manifest),digest=sha(manifestBytes),destination=path.join(packs,manifest.id+'-'+manifest.version+'-'+digest.slice(0,16));
 need(!fs.existsSync(destination),'이미 등록된 프리셋 팩입니다. (already installed)');
 const library=loadLibrary(stage,manifest);hostIndex(stage,library,manifest);
 const locationFile=path.join(base,'ConvertedLibrary.location.json'),workspaceFile=path.join(base,'workspace.json');
 noLinks(locationFile);noLinks(workspaceFile);
 const oldLocation=fs.existsSync(locationFile)?fs.readFileSync(locationFile):null,oldWorkspace=fs.existsSync(workspaceFile)?fs.readFileSync(workspaceFile):null;
 const workspace=oldWorkspace?JSON.parse(oldWorkspace.toString('utf8').replace(/^\uFEFF/,'')):{schemaVersion:1,settings:{},folders:[],items:[]};
 need(workspace.schemaVersion===1&&Array.isArray(workspace.folders)&&Array.isArray(workspace.items)&&workspace.settings,'Invalid existing workspace; nothing activated');
 if(counts.sounds){const previous=oldLocation&&JSON.parse(oldLocation.toString('utf8').replace(/^\uFEFF/,'')),oldRoot=previous&&previous.libraryRoot;
  if(oldRoot){const roots=[path.resolve(oldRoot,'sounds').toLowerCase(),path.resolve(oldRoot,'Contentrium Sounds').toLowerCase()];workspace.folders=workspace.folders.filter(f=>!roots.includes(path.resolve(f.path).toLowerCase()));}
  const soundRoot=path.join(destination,'sounds');workspace.folders.push({id:'pack-sounds-'+digest.slice(0,16),path:soundRoot,previewsLocation:'localCache'});}
 fs.writeFileSync(path.join(work,'activation-before.json'),JSON.stringify({location:oldLocation&&oldLocation.toString('base64'),workspace:oldWorkspace&&oldWorkspace.toString('base64')}),{flag:'wx'});
 const same=(file,bytes)=>bytes?fs.existsSync(file)&&fs.readFileSync(file).equals(bytes):!fs.existsSync(file);
 need(same(locationFile,oldLocation)&&same(workspaceFile,oldWorkspace),'Library settings changed during import; nothing activated');
 fs.renameSync(stage,destination);
 let workspaceWritten=false;
 try{atomic(workspaceFile,JSON.stringify(workspace));workspaceWritten=true;atomic(locationFile,JSON.stringify({schemaVersion:1,product,libraryRoot:destination,packId:manifest.id,packVersion:manifest.version,manifestSha256:digest,portable:!!library.aliases,preferences:!!library.preferences}));}
 catch(error){if(workspaceWritten){if(oldWorkspace)atomic(workspaceFile,oldWorkspace);else{need(inside(base,workspaceFile),'Owned workspace path required');fs.unlinkSync(workspaceFile);}}throw error;}
 const result={id:manifest.id,version:manifest.version,root:destination,counts,available:library.aliases?counts.variants:counts.accepted,hasPreferences:!!library.preferences,zipBytes:fs.statSync(archive).size,totalBytes:manifest.totalBytes,requiresRestart:true};fs.writeFileSync(path.join(work,'installed.json'),JSON.stringify(result,null,2),{flag:'wx'});return result;
 } finally { if(fs.existsSync(stage)){need(inside(packs,stage)&&path.basename(stage)==='.incoming-'+token,'Owned staging cleanup required');noLinks(stage);fs.rmSync(stage,{recursive:true,force:true});} }
}
module.exports={safeName,validate,checkContents,build,importZip,fileHash,exportZip,readPanelPack,registered,mergePreferences:prefs.merge};
