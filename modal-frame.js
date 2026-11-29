/* Shared native-dialog lifecycle: focus, Escape, backdrop and scroll lock. */
(function(){
  const openers=new Map(),stack=[];
  window.openPulseModal=function(id){
    const dialog=document.getElementById(id);if(!dialog)return;
    if(!dialog.open){openers.set(id,document.activeElement);stack.push(id);dialog.showModal();}
    dialog.classList.add('open');document.body.classList.add('modal-open');
    const body=dialog.querySelector('.modal-body');if(body)body.scrollTop=0;
    dialog.querySelector('.modal-close')?.focus({preventScroll:true});
  };
  function finish(dialog){
    dialog.classList.remove('open');const index=stack.indexOf(dialog.id);if(index>=0)stack.splice(index,1);
    if(!stack.length)document.body.classList.remove('modal-open');
    const opener=openers.get(dialog.id);openers.delete(dialog.id);
    if(opener?.isConnected)opener.focus({preventScroll:true});
  }
  window.closePulseModal=function(id){
    const dialog=document.getElementById(id);if(!dialog)return;
    if(dialog.open){if(!dialog.dispatchEvent(new Event('pulse-before-close',{cancelable:true})))return;dialog.close();}finish(dialog);
  };
  function install(){
    document.querySelectorAll('dialog.modal-shell').forEach(dialog=>{
      dialog.addEventListener('cancel',event=>{event.preventDefault();window.closePulseModal(dialog.id);});
      dialog.addEventListener('close',()=>{if(!dialog.open)finish(dialog);});
      dialog.addEventListener('click',event=>{if(event.target===dialog)window.closePulseModal(dialog.id);});
      dialog.querySelector('.modal-close')?.addEventListener('click',()=>window.closePulseModal(dialog.id));
    });
    document.addEventListener('keydown',event=>{
      if(stack.at(-1)!=='zp-overlay'||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
         /INPUT|TEXTAREA|SELECT/.test(event.target?.tagName)||event.target?.isContentEditable)return;
      if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
        event.preventDefault();if(typeof navigateSalary==='function')navigateSalary(event.key==='ArrowLeft'?-1:1);
      }
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install);else install();
})();
