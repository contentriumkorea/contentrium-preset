'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const prefs=require('../preset-packs/preferences.cjs');
const manager=require('../preset-packs/manager.cjs');
const entries=['A','B','C'].map((id,i)=>({
 id,name:'Sample '+i,category:['Shapes','Set '+i],defaultId:'a'+i,
 variants:[{id:'a'+i,name:'Left',type:1,available:true,generator:{kind:'sample'}}]
}));
const basic={
 favorites:['A','B'],labels:{'item:A':'red','category:Shapes':'blue'},
 expanded:['','Shapes','Shapes / Set 0'],category:'Shapes / Set 0',focusFolder:'Shapes',
 selectedVariants:{A:'a0'},gridSize:'230',treeWidth:'244px',labelFilters:['red'],favoritesOnly:true
};
const incoming=prefs.snapshot(basic,entries);
test('a clean machine restores every portable setting without unrelated library or PC state',()=>{
 const value=prefs.snapshot({...basic,localPath:'X:/excluded',favorites:['A','B','A','library:external'],
  expanded:[...basic.expanded,'@library/other'],labels:{...basic.labels,'item:external':'green','category:Other':'blue'},
  selectedVariants:{A:'a0',B:'a0',external:'other'}},entries);
 assert.deepEqual(prefs.validate(value,entries),incoming);
 assert.deepEqual(prefs.merge({},value).ui,basic);
 for(const patch of [{localPath:'X:/excluded'},{favorites:['A','A']},{category:'other'},
   {labels:{'item:A':'invalid'}},{selectedVariants:{B:'a0'}},{favorites:['__proto__']},{treeWidth:'url(data:invalid)'}])
  assert.throws(()=>prefs.validate({...value,...patch},entries),/Invalid preset preferences/);
});
test('aliases require the same ordered categories, types and defaults before migration',()=>{
 const legacy=entries.map((e,i)=>({...e,id:'group'+i,defaultId:'variant'+i,variants:[{...e.variants[0],id:'variant'+i}]}));
 const map=prefs.pair(legacy,entries);
 const local={favorites:['group0','A','other'],labels:{'item:group0':'purple'},selectedVariants:{group0:'variant0'},
   category:'Shapes',focusFolder:'Shapes',expanded:['Shapes / Set 2'],gridSize:'210'};
 const first=prefs.merge(local,incoming,{},map);
 assert.deepEqual(first.ui.favorites,['A','other','B']);
 assert.deepEqual(first.ui.labels,{'item:A':'purple','category:Shapes':'blue'});
 assert.equal(first.ui.selectedVariants.A,'a0');
 assert.equal(first.ui.gridSize,'210');assert.equal(first.ui.category,'Shapes');
 assert.ok(first.ui.expanded.includes('Shapes / Set 2'));
 for(const patch of [{name:'other'},{category:['Other']},{defaultId:'wrong'},{variants:[{...entries[0].variants[0],type:3}]}])
  assert.throws(()=>prefs.pair(legacy,[{...entries[0],...patch},...entries.slice(1)]));
});
test('repeat registration and new versions respect local removals and only merge new defaults',()=>{
 const {ui,history}=prefs.merge({},incoming);
 ui.favorites=['B','custom'];ui.gridSize='170';ui.category='';ui.focusFolder='';
 ui.expanded=[''];ui.favoritesOnly=false;delete ui.labels['item:A'];delete ui.selectedVariants.A;
 assert.deepEqual(prefs.merge(ui,incoming,history).ui,ui);
 const updated=prefs.merge(ui,{...incoming,favorites:['C','A','B']},history);
 assert.deepEqual(updated.ui,{...ui,favorites:['B','custom','C']});
 assert.deepEqual(prefs.merge(updated.ui,incoming,updated.history).ui,updated.ui);
});
test('all CEP scripts parse and portable preview paths resolve inside their own library',()=>{
 const root=path.resolve(__dirname,'..');
 for(const match of fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script src="([a-z0-9-]+\.js)"/ig)){
  new vm.Script(fs.readFileSync(path.join(root,match[1]),'utf8'),{filename:match[1]});
 }
 const preview=require('../preview.js'),{fileURLToPath}=require('node:url');
 const p='library/previews/ab12.webm';
 preview.setConvertedLibraryRoot(root,true);
 assert.equal(fileURLToPath(preview.renderedSource({renderedPreview:p})),path.join(root,p));
 assert.throws(()=>preview.renderedSource({renderedPreview:'../ab12.webm'}));
 preview.setConvertedLibraryRoot(root,false);
 assert.equal(preview.renderedSource({renderedPreview:p}),p);
});
test('register, export edited settings, register on another PC and reject a changed pack',{skip:process.platform!=='win32'},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cp-portable-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const src=path.join(dir,'source'),ops=path.join(dir,'ops'),appData=path.join(dir,'a'),other=path.join(dir,'b');
 fs.mkdirSync(src);fs.mkdirSync(ops);
 fs.writeFileSync(path.join(src,'catalog.json'),JSON.stringify({product:'Contentrium Preset',schemaVersion:1,entries}));
 const archive=path.join(dir,'initial.zip'),copy=path.join(dir,'sample.zip');
 await manager.build({libraryRoot:src,operationsRoot:ops,archive,id:'example',version:'1.0'});
 const installed=await manager.importZip({archive,appData});
 assert.equal(manager.readPanelPack(appData).preferences,null);
 const options={archive:copy,appData,ui:{...basic,unrelatedPath:'X:/outside',favorites:['A','external','B']},expectedRoot:installed.root};
 await assert.rejects(manager.exportZip({...options,expectedRoot:'wrong'}));
 const result=await manager.exportZip(options);
 assert.equal(result.favorites,2);
 await assert.rejects(manager.exportZip(options));
 const result2=await manager.importZip({archive:copy,appData:other});
 assert.ok(result2.hasPreferences);
 const active=manager.readPanelPack(other);
 assert.deepEqual(active.preferences,incoming);
 assert.equal(manager.readPanelPack(appData).preferences,null);
 assert.equal(fs.existsSync(path.join(result2.root,'workspace.json')),false);
 fs.appendFileSync(path.join(result2.root,'preferences.json'),' ');
 assert.throws(()=>manager.readPanelPack(other),/differ from manifest/);
});
