const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {dashboard}=require('./dashboard_fixture');
const html=fs.readFileSync('dashboard.html','utf8'),code=fs.readFileSync('modal-frame.js','utf8');
const ids=['zp-overlay','help-overlay','day-overlay','id-overlay','cost-dialog','dyn-dialog','goods-dialog','plans-dialog'];
const definitions=[...html.matchAll(/<dialog\b([^>]*)>([\s\S]*?)<\/dialog>/g)];
assert.equal(definitions.length,ids.length);
for(const id of ids){
  const block=definitions.find(m=>m[1].includes('id="'+id+'"'));assert.ok(block,id);
  assert.match(block[1],/modal-shell/);assert.match(block[1],/aria-labelledby/);
  const header=id==='goods-dialog'||id==='plans-dialog'?'plans-head':'modal-header',body=id==='plans-dialog'?'plan-columns':'modal-body';
  for(const part of ['modal-frame',header,body,'modal-close'])assert.match(block[2],new RegExp(part),id+' '+part);
  assert.equal((block[2].match(/class="[^"]*\bmodal-close\b[^"]*" aria-label="Закрыть"/g)||[]).length,1);
  assert.doesNotMatch(block[2],/class="(?:day-close|zp-close)"|>Закрыть<\/button>/);
}
assert.equal((html.match(/href="#help-section-\d"/g)||[]).length,8);
assert.equal((html.match(/id="help-section-\d"/g)||[]).length,8);
// Exercise the real shared lifecycle. Native focus containment and rendering are checked in the browser.
const pending=[],nodes=new Map(),listeners={},moves=[];
function node(id){
  const classes=new Set(),handlers={};
  return {id,open:false,isConnected:true,scrollTop:250,classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)},
    addEventListener:(name,fn)=>(handlers[name]??=[]).push(fn),
    emit(name,args={}){for(const fn of handlers[name]||[])fn({target:this,preventDefault(){},...args});},
    dispatchEvent(event){for(const fn of handlers[event.type]||[])fn(event);return !event.defaultPrevented;},
    focus(){document.activeElement=this;},showModal(){this.open=true;},close(){this.open=false;pending.push(()=>this.emit('close'));},
    querySelector(selector){return nodes.get(id+selector);}};
}
const document={readyState:'complete',body:node('body'),activeElement:null,getElementById:id=>nodes.get(id),querySelectorAll:()=>ids.map(id=>nodes.get(id)),addEventListener:(name,fn)=>listeners[name]=fn};
for(const id of ids){nodes.set(id,node(id));nodes.set(id+'.modal-body',node(id+'body'));nodes.set(id+'.modal-close',node(id+'close'));}
const opener=node('opener'),ctx={window:{},document,Event,navigateSalary:n=>moves.push(n)};vm.runInNewContext(code,ctx);
const flush=()=>{while(pending.length)pending.shift()();};
for(const id of ids)for(const method of ['cross','escape','backdrop']){
  document.activeElement=opener;ctx.window.openPulseModal(id);const dialog=nodes.get(id);
  assert.equal(dialog.open,true);assert.equal(document.activeElement,nodes.get(id+'.modal-close'));
  assert.equal(nodes.get(id+'.modal-body').scrollTop,0);assert.equal(document.body.classList.contains('modal-open'),true);
  dialog.emit('click',{target:nodes.get(id+'.modal-body')});assert.equal(dialog.open,true,'Body click stays open');
  if(method==='cross')nodes.get(id+'.modal-close').emit('click');
  if(method==='escape')dialog.emit('cancel');
  if(method==='backdrop')dialog.emit('click');
  flush();assert.equal(dialog.open,false);assert.equal(document.activeElement,opener);assert.equal(document.body.classList.contains('modal-open'),false);
}
document.activeElement=opener;ctx.window.openPulseModal('zp-overlay');
for(const key of ['ArrowLeft','ArrowRight'])listeners.keydown({key,target:{tagName:'BUTTON'},preventDefault(){}});
listeners.keydown({key:'ArrowRight',target:{tagName:'INPUT'},preventDefault(){}});assert.deepEqual(moves,[-1,1]);
ctx.window.closePulseModal('zp-overlay');ctx.window.openPulseModal('zp-overlay');flush();
assert.equal(nodes.get('zp-overlay').open,true);assert.equal(document.body.classList.contains('modal-open'),true,'Late close event cannot close a reopened window');
ctx.window.openPulseModal('day-overlay');ctx.window.closePulseModal('day-overlay');flush();assert.equal(document.body.classList.contains('modal-open'),true,'Nested window keeps page locked');
ctx.window.closePulseModal('zp-overlay');flush();
ctx.window.openPulseModal('plans-dialog');let retainDraft=true;
nodes.get('plans-dialog').addEventListener('pulse-before-close',event=>{if(retainDraft)event.preventDefault();});
ctx.window.closePulseModal('plans-dialog');assert.equal(nodes.get('plans-dialog').open,true);
retainDraft=false;ctx.window.closePulseModal('plans-dialog');flush();assert.equal(nodes.get('plans-dialog').open,false);
// Search is retained but has no launcher in the current header. Test its result without adding a new production control.
const app=dashboard(html);app.run('activeYear=2026;activeMonths=new Set([11]);selectedMops=new Set(allMops);render();');
app.element('id-search-input').value='210436';app.run('searchById();');assert.equal(app.element('id-overlay').open,true);assert.match(app.element('id-result-body').innerHTML,/210436/);app.run('closeIdModal();');assert.equal(app.element('id-overlay').open,false);
// Compare the original print blocks in order after removing the daily chart's exact rule once.
const originalReport=execFileSync('git',['show','b3944ef:dashboard.html'],{encoding:'utf8'});
const approvedHeader=execFileSync('git',['show','5a189a4:dashboard.html'],{encoding:'utf8'});
const printBlocks=source=>{const result=[];let at=0;while((at=source.indexOf('@media print',at))>=0){const start=source.indexOf('{',at);let depth=1,end=start+1;while(depth){if(source[end]==='{')depth++;if(source[end]==='}')depth--;end++;}result.push(source.slice(at,end));at=end;}return result;};
const dailyChartPrint='@media print{.daily-heading .grain-buttons{display:none}.daily-layers button[aria-pressed="false"]{display:none}}';
const approvedPrint=printBlocks(approvedHeader);
assert.equal(approvedPrint.length,5,'Five approved print blocks at 5a189a4');
const currentPrint=printBlocks(html);
const dailyChartIndex=currentPrint.indexOf(dailyChartPrint);
assert.notEqual(dailyChartIndex,-1,'Expected the exact daily chart print rule');
currentPrint.splice(dailyChartIndex,1);
assert.deepEqual(currentPrint,approvedPrint);
assert.equal(app.run('printReport.toString()'),dashboard(originalReport).run('printReport.toString()'));
assert.match(fs.readFileSync('modal-frame.css','utf8'),/@media print\{dialog.modal-shell\{display:none!important/);
console.log('Eight modal frames: cross/Escape/backdrop, dirty guard, body lock, focus restoration, keyboard navigation and retained print passed');
