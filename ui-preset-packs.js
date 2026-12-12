(function(scope){
 'use strict';
 // CEP may resolve ./ against /C:/... or the host's working directory.
 function modules(req) {
  if(!req)throw Error('After Effects 안에서 팩을 열어 주세요.');
  var root=scope.__adobe_cep__&&scope.__adobe_cep__.getSystemPath('extension');
  if(!root)throw Error('패널 설치 위치를 찾지 못했습니다.');
  if(/^file:/i.test(root))root=req('url').fileURLToPath(root);
  else if(!req('path').isAbsolute(root))root=decodeURIComponent(root);
  var path=req('path');
  if(!path.isAbsolute(root))throw Error('패널 설치 위치가 올바르지 않습니다.');
  return req(path.join(root,'preset-packs','manager.cjs'));
 }
 function mount(button,options){
  if(!button)return;options=options||{};
  button.textContent='프리셋 팩 ZIP 관리';
  button.onclick=function(){
   function el(tag,text){var node=document.createElement(tag);if(text)node.textContent=text;return node;}
   var dialog=el('dialog'),title=el('h2','프리셋 팩 ZIP 관리'),description=el('p'),input=el('input'),browse=el('button','찾아보기'),start=el('button','등록'),close=el('button','닫기'),progress=el('progress'),status=el('p'),actions=el('div'),save=el('button','내보내기'),busy=false;
   dialog.className='preset-pack-dialog';
   description.textContent='팩을 등록하면 AE를 다시 열 때 즐겨찾기와 분류가 복원됩니다. 내보내기에는 현재 팩과 설정만 포함됩니다.';
   input.type='text';input.placeholder='프리셋 팩 ZIP 경로';input.setAttribute('aria-label','프리셋 팩 ZIP 경로');input.style.width='100%';
   progress.max=1;progress.value=0;progress.style.width='100%';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   var api=scope.cep&&scope.cep.fs,choose=api&&(api.showOpenDialogEx||api.showOpenDialog),manualSave=false;
   function lock(value){busy=value;start.disabled=save.disabled=close.disabled=input.disabled=value;browse.disabled=value||!choose;}
   lock(false);
   browse.onclick=function(){try{var result=choose.call(api,false,false,'프리셋 팩 ZIP 선택','','zip');if(result.err===0&&result.data&&result.data[0])input.value=result.data[0];}catch(e){status.textContent='ZIP 파일 경로를 입력하세요.';}};
   close.onclick=function(){if(!busy)dialog.close();};dialog.addEventListener('cancel',function(e){if(busy)e.preventDefault();});dialog.addEventListener('close',function(){dialog.remove();});
   async function transfer(exporting){
    if(busy)return;
    var archive=input.value.trim().replace(/^"(.*)"$/g,'$1');
    if(exporting&&!manualSave&&api&&api.showSaveDialogEx){
     try{
      var answer=api.showSaveDialogEx('개인 프리셋 팩 내보내기','','zip','Contentrium Preset.zip');
      if(!answer||answer.err!==0)throw Error('save');
      if(!answer.data)return;
      archive=Array.isArray(answer.data)?answer.data[0]:answer.data;
      if(!archive)return;
      if(!/\.zip$/i.test(archive))archive+='.zip';
     }catch(error){manualSave=true;input.value='';input.focus();status.textContent='새 ZIP 파일의 전체 경로를 입력한 뒤 내보내기를 다시 누르세요.';return;}
    }
    if(!archive){status.textContent=exporting?'새 ZIP 파일의 전체 경로를 입력하세요.':'ZIP 파일을 선택하거나 경로를 입력하세요.';input.focus();return;}
    lock(true);progress.value=0;
    status.textContent=exporting?'팩과 현재 설정을 새 ZIP으로 저장하고 있습니다.':'팩 파일을 검사하고 있습니다. 현재 프로젝트는 유지됩니다.';
    try{
     var req=options.nodeRequire||(typeof require==='function'?require:scope.cep_node&&scope.cep_node.require);
     var manager=options.manager||modules(req),appData=options.appData||req('process').env.APPDATA;
     var job={archive:archive,appData:appData,onProgress:function(value){
      if(value.total>0)progress.value=Math.min(1,value.bytes/value.total);
      status.textContent=(exporting?'저장 중 ':'확인 중 ')+(value.files||0).toLocaleString()+'개 · '+Math.round(progress.value*100)+'%';
     }};
     if(exporting){
      var view=options.snapshot();job.ui=view.ui;job.expectedRoot=view.root;
      var output=await manager.exportZip(job);
      status.textContent='저장 완료 · 즐겨찾기 '+output.favorites+'개와 분류 설정을 포함했습니다. '+output.archive;
     }else{
      var result=await manager.importZip(job),available=result.available==null?result.counts.accepted:result.available;
      status.textContent='등록 완료 · '+result.counts.variants.toLocaleString()+'개 변형, '+result.counts.sounds.toLocaleString()+'개 음원. 현재 적용 가능 변형은 '+available.toLocaleString()+'개입니다. 프로젝트를 저장하고 AE를 다시 열면 '+(result.hasPreferences?'즐겨찾기와 분류도 복원됩니다.':'연결됩니다.');
      start.hidden=save.hidden=true;
     }
     progress.value=1;
    }catch(e){status.textContent=(exporting?'내보내지 못했습니다. ':'등록하지 못했습니다. ')+String(e.message||e);}
    finally{lock(false);}
   }
   start.onclick=function(){return transfer(false);};
   save.onclick=function(){return transfer(true);};
   actions.className='dialog-actions';actions.append(browse,start,save,close);
   dialog.append(title,description,input,progress,status,actions);document.body.appendChild(dialog);dialog.showModal();input.focus();return dialog;
  };
 }
 scope.ContentriumPresetPacks={mount:mount,modules:modules};if(typeof module!=='undefined'&&module.exports)module.exports=scope.ContentriumPresetPacks;
})(typeof window!=='undefined'?window:globalThis);