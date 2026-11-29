// The manifest is public and contains only the identifiers of the release and its writer.
(function(root){
  'use strict';
  const metadata=name=>root.document.querySelector('meta[name="'+name+'"]')?.content;
  const valid=value=>typeof value==='string'&&/^[a-f0-9]{16}$/.test(value);
  const refresh=()=>new Error('Обновите страницу');
  function checkWriter(writer){
    const expected=metadata('pulse-writer');
    if(!valid(expected)||writer?.WRITER_VERSION!==expected)throw refresh();
  }
  async function latest(){
    try{
      const url=new URL('pulse-release.json',root.document.baseURI);
      url.searchParams.set('v',root.crypto.randomUUID());
      const response=await root.fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw refresh();
      const release=await response.json();
      if(!valid(release.build)||!valid(release.writer))throw refresh();
      return release;
    }catch{throw refresh();}
  }
  async function beforeWrite(writer){
    checkWriter(writer);
    const release=await latest();
    if(release.build!==metadata('pulse-build')||release.writer!==writer.WRITER_VERSION)throw refresh();
  }
  async function onPageShow(){
    let release;
    try{release=await latest();}catch{return;}
    if(release.build===metadata('pulse-build'))return;
    const url=new URL(root.location.href),alreadyRequested=url.searchParams.get('pulseBuild')===release.build;
    url.searchParams.set('pulseBuild',release.build);
    if(root.PulseAccess?.ready||alreadyRequested){
      // Preserve an open report or draft until the user chooses to reload.
      const banner=root.document.getElementById('release-update');
      if(banner){banner.querySelector('a').href=url.href;banner.hidden=false;}
      return;
    }
    root.location.replace(url);
  }
  root.PulseRelease=Object.freeze({checkWriter,beforeWrite});
  root.addEventListener('pageshow',onPageShow);
  root.document.addEventListener('visibilitychange',()=>{if(!root.document.hidden)onPageShow();});
})(window);
