/* Read-only authored vector-font registry. JSON data only; no scripts or external assets. */
(function(){
 var options=null,entries=[],cache={},issues=[];
 function own(o,k){return Object.prototype.hasOwnProperty.call(o,k);}function array(v){return Object.prototype.toString.call(v)==='[object Array]';}function fail(code,message){var e=new Error(message);e.code=code;throw e;}
 function quote(s){return '"'+String(s).replace(/[\\"\x00-\x1f]/g,function(c){var m={'"':'\\"','\\':'\\\\','\n':'\\n','\r':'\\r','\t':'\\t'};return m[c]||'\\u'+('0000'+c.charCodeAt(0).toString(16)).slice(-4);})+'"';}
 function canonical(v){if(v===null)return 'null';if(typeof v==='string')return quote(v);if(typeof v==='number'||typeof v==='boolean')return String(v);var a=[],k,i;if(array(v)){for(i=0;i<v.length;i++)a.push(canonical(v[i]));return '['+a.join(',')+']';}for(k in v)if(own(v,k))a.push(k);a.sort();for(i=0;i<a.length;i++)a[i]=quote(a[i])+':'+canonical(v[a[i]]);return '{'+a.join(',')+'}';}
 function sha256(text){var bytes=unescape(encodeURIComponent(text)),w=[],h=[1779033703,3144134277,1013904242,2773480762,1359893119,2600822924,528734635,1541459225],K=[1116352408,1899447441,3049323471,3921009573,961987163,1508970993,2453635748,2870763221,3624381080,310598401,607225278,1426881987,1925078388,2162078206,2614888103,3248222580,3835390401,4022224774,264347078,604807628,770255983,1249150122,1555081692,1996064986,2554220882,2821834349,2952996808,3210313671,3336571891,3584528711,113926993,338241895,666307205,773529912,1294757372,1396182291,1695183700,1986661051,2177026350,2456956037,2730485921,2820302411,3259730800,3345764771,3516065817,3600352804,4094571909,275423344,430227734,506948616,659060556,883997877,958139571,1322822218,1537002063,1747873779,1955562222,2024104815,2227730452,2361852424,2428436474,2756734187,3204031479,3329325298],n=bytes.length,i,j,a,b,c,d,e,f,g,z,t1,t2,out='';
  function rr(v,k){return(v>>>k)|(v<<(32-k));}
  for(i=0;i<n;i++)w[i>>2]=(w[i>>2]||0)|(bytes.charCodeAt(i)<<(24-(i%4)*8));w[n>>2]=(w[n>>2]||0)|(128<<(24-(n%4)*8));var end=((n+9+63)>>6)*16;for(i=0;i<end;i++)if(w[i]===undefined)w[i]=0;w[end-2]=Math.floor(n/536870912);w[end-1]=(n*8)|0;
  for(i=0;i<end;i+=16){var q=[];for(j=0;j<64;j++){if(j<16)q[j]=w[i+j]|0;else{a=q[j-15];b=q[j-2];q[j]=((rr(a,7)^rr(a,18)^(a>>>3))+q[j-16]+(rr(b,17)^rr(b,19)^(b>>>10))+q[j-7])|0;}}a=h[0];b=h[1];c=h[2];d=h[3];e=h[4];f=h[5];g=h[6];z=h[7];for(j=0;j<64;j++){t1=(z+(rr(e,6)^rr(e,11)^rr(e,25))+((e&f)^((~e)&g))+K[j]+q[j])|0;t2=((rr(a,2)^rr(a,13)^rr(a,22))+((a&b)^(a&c)^(b&c)))|0;z=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;}h[0]=(h[0]+a)|0;h[1]=(h[1]+b)|0;h[2]=(h[2]+c)|0;h[3]=(h[3]+d)|0;h[4]=(h[4]+e)|0;h[5]=(h[5]+f)|0;h[6]=(h[6]+g)|0;h[7]=(h[7]+z)|0;}
  for(i=0;i<8;i++)out+=('00000000'+(h[i]>>>0).toString(16)).slice(-8);return out;
 }
 function bounded(p){if(!p||!array(p.glyphs)||p.glyphs.length>512||!p.limits||p.limits.maxScalars>64)fail('FONT_PACK_LIMIT','글자 팩의 문자 수 또는 길이 제한을 초과했습니다.');var count=0,i,j,k,g,path;for(i=0;i<p.glyphs.length;i++){g=p.glyphs[i];if(!g||!array(g.paths)||g.paths.length>64)fail('FONT_PACK_LIMIT','글자 윤곽 수가 너무 많습니다.');for(j=0;j<g.paths.length;j++){path=g.paths[j];if(!path||!array(path.keys)||path.keys.length>64)fail('FONT_PACK_LIMIT','글자 애니메이션 키 수가 너무 많습니다.');for(k=0;k<path.keys.length;k++){var v=path.keys[k]&&path.keys[k].vertices;if(!array(v)||v.length>512||(count+=v.length)>200000)fail('FONT_PACK_LIMIT','글자 윤곽 데이터가 너무 큽니다.');}}}}
 function normalized(p){bounded(p);return $.cpGlyphModel.validatePack(p);}
 function fingerprint(p){p=normalized(p);delete p.digest;return 'sha256:'+sha256(canonical(p));}
 function stamp(f){var m=f.modified;return{size:f.length,time:m&&m.getTime()};}function same(a,b){return a&&b&&a.size===b.size&&a.time===b.time;}
 function readText(f,max){if(!f.exists)fail('FONT_PACK_MISSING','글자 팩 파일이 없습니다.');var before=stamp(f);if(before.size>max)fail('FONT_PACK_LIMIT','글자 팩 파일이 너무 큽니다.');f.encoding='UTF-8';if(!f.open('r'))fail('FONT_PACK_READ','글자 팩을 읽을 수 없습니다.');var text;try{text=f.read();}finally{f.close();}if(!same(before,stamp(f)))fail('FONT_PACK_CHANGED','읽는 동안 글자 팩이 변경되었습니다.');return text;}
 function read(f,max){return $.cpJson.parse(readText(f,max));}
 function bundledGrid(row,text){
  // Only load installation code at this fixed path. Never evaluate pack text.
  if(row.file!==options.root+'/library/fonts/contentrium-grid.cfont.json'||typeof options.json!=='function')return null;
  try{
   var file=new File(options.root+'/jsx/grid-reference.jsx');
   if(!file.exists)return null;
   var ref=$.evalFile(file);
   if(ref&&row.id===ref.id&&row.digest===ref.digest&&options.json(ref)===text)return ref;
  }catch(missingReference){}
  return null;
 }
 function load(row){
  var f=new File(row.file),text=readText(f,2097152),key='file:'+f.fsName,record=cache[key],p;
  if(record&&record.text===text)p=record.pack;
  else{
   p=bundledGrid(row,text);
   if(!p){
    p=normalized($.cpJson.parse(text));
    if(!/^[a-z0-9][a-z0-9._-]{0,95}$/.test(p.id)||p.digest!==fingerprint(p))fail('FONT_PACK_DIGEST','글자 팩의 ID 또는 내용 확인값이 일치하지 않습니다.');
   }
   cache[key]={text:text,pack:p};
  }
  if(row.id&&row.id!==p.id||row.digest&&row.digest!==p.digest)fail('FONT_PACK_CHANGED','등록된 글자 팩의 내용이 변경되었습니다.');
  return p;
 }
 function configure(value){if(!value||typeof value.root!=='string'||typeof value.userRoot!=='string')fail('FONT_REGISTRY_CONFIG','글자 팩 경로가 필요합니다.');options={root:value.root,userRoot:value.userRoot,json:value.json};entries=[];cache={};issues=[];}
 function issue(error,file){issues.push({code:error.code||'FONT_PACK_INVALID',message:String(error.message||error),file:file});}
 function status(){if(!options)fail('FONT_REGISTRY_CONFIG','글자 팩 경로가 준비되지 않았습니다.');entries=[];issues=[];var rows=[],base=options.root+'/library/fonts',index=new File(base+'/index.json'),data,i,p,row,seen={},duplicates={},available=[];
  try{data=read(index,65536);if(!data||data.schemaVersion!==1||!array(data.packs)||data.packs.length>32)fail('FONT_PACK_INDEX','글자 팩 목록이 잘못되었습니다.');for(i=0;i<data.packs.length;i++){row=data.packs[i];if(!row||typeof row.file!=='string'||!(/^[A-Za-z0-9][A-Za-z0-9._ -]{0,100}\.cfont\.json$/).test(row.file))throw{code:'FONT_PACK_PATH',message:'글자 팩 파일명은 등록 폴더 안의 JSON 파일이어야 합니다.'};rows.push({file:base+'/'+row.file,id:row.id,digest:row.digest,preview:row.preview});}}catch(error){issue(error,index.fsName);}
  if(typeof Folder!=='undefined')try{var folder=new Folder(options.userRoot);if(folder.exists){var files=folder.getFiles(),user=[];for(i=0;i<files.length;i++)if(files[i] instanceof File&&/^[A-Za-z0-9][A-Za-z0-9._ -]{0,100}\.cfont\.json$/.test(files[i].name))user.push({file:files[i].fsName});if(user.length>64)fail('FONT_PACK_LIMIT','추가 글자 팩은 최대64개까지 등록할 수 있습니다.');rows=rows.concat(user);}}catch(userError){issue(userError,options.userRoot);}
  var liveCache={};for(i=0;i<rows.length;i++)liveCache['file:'+new File(rows[i].file).fsName]=true;for(var cacheKey in cache)if(own(cache,cacheKey)&&!own(liveCache,cacheKey))delete cache[cacheKey];
  for(i=0;i<rows.length;i++)try{p=load(rows[i]);row={file:rows[i].file,id:p.id,digest:p.digest,pack:p,preview:rows[i].preview};if(own(seen,p.id)){duplicates[p.id]=true;issue({code:'FONT_PACK_DUPLICATE',message:'같은 ID의 글자 팩이 중복되어 사용할 수 없습니다.'},row.file);}seen[p.id]=true;entries.push(row);}catch(packError){issue(packError,rows[i].file);}
  for(i=entries.length-1;i>=0;i--)if(own(duplicates,entries[i].id))entries.splice(i,1);
  for(i=0;i<entries.length;i++){p=entries[i].pack;row={id:p.id,digest:p.digest,name:p.name,available:true,coverage:{codePoints:[],maxScalars:p.limits.maxScalars},provenance:p.provenance};for(var j=0;j<p.glyphs.length;j++)row.coverage.codePoints.push(p.glyphs[j].codePoint);if(typeof entries[i].preview==='string'&&/^library\/fonts\/[a-z0-9._-]+\.webm$/.test(entries[i].preview)&&new File(options.root+'/'+entries[i].preview).exists)row.renderedPreview=entries[i].preview;available.push(row);}
  return{available:available,capabilities:{add:available.length>0},directory:options.userRoot,issues:issues};
 }
 function resolve(ref){if(!ref||typeof ref.id!=='string'||typeof ref.digest!=='string')return null;status();for(var i=0;i<entries.length;i++)if(entries[i].id===ref.id&&entries[i].digest===ref.digest)return normalized(entries[i].pack);return null;}
 $.cpFontPacks={configure:configure,status:status,resolve:resolve,fingerprint:fingerprint,sha256:sha256};
}());
