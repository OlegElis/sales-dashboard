const fs=require('node:fs'),assert=require('node:assert/strict');
const {dashboard}=require('./dashboard_fixture');
const html=fs.readFileSync('dashboard.html','utf8'),{run,json,element}=dashboard(html);
const name='Варламова Светлана Александровна',path='out/staff-photos/96200-123456abcdef.jpg';
run('selectedMops=new Set(allMops);activeYear=2026;activeMonths=new Set([11]);activeDay=null;render();');
const before=json('capture');
assert.equal(run('staffPhotoPath('+JSON.stringify(name)+')'),'');
assert.doesNotMatch(run('staffAvatarContent('+JSON.stringify(name)+')'),/<img/);
run('staffPhotos={96200:'+JSON.stringify(path)+'};render();');
assert.deepEqual(json('capture'),before,'Photos do not change sales, meetings or salary');
assert.equal(run('staffPhotoPath('+JSON.stringify(name)+')'),path);
assert.match(element('rtbody').children.find(r=>r.dataset.name===name).innerHTML,/96200-123456abcdef\.jpg/);
run('const photoManager=capture.managers.find(m=>m.name==='+JSON.stringify(name)+');openZpModal(photoManager.name,photoManager.zp,photoManager.bd,photoManager.conv,photoManager.d,photoManager.d.rows);');
assert.match(element('zp-av').innerHTML,/96200-123456abcdef\.jpg/);
assert.match(element('zp-av').innerHTML,/>ВС<\/span>/,'Initials remain under the image');
element('zp-card').scrollTop=600;
run('closeZpModal();openZpModal(photoManager.name,photoManager.zp,photoManager.bd,photoManager.conv,photoManager.d,photoManager.d.rows);');
assert.equal(element('zp-card').scrollTop,0,'Reopening starts at the photo and salary, not the old scroll position');
const onerror=element('zp-av').innerHTML.match(/onerror="([^"]+)"/)[1];
const image={removed:false,remove(){this.removed=true;}};Function(onerror).call(image);
assert.equal(image.removed,true,'A failed image reveals the initials');
run('allRows.push(Object.assign([...photoManager.d.rows[0]],photoManager.d.rows[0],{_managerId:"12345"}));');
assert.equal(run('staffPhotoPath('+JSON.stringify(name)+')'),'','Same name with different IDs must not receive an arbitrary photo');
run('allRows.pop();');

(async()=>{
  run('fetch=async()=>({ok:true,json:async()=>({version:1,photos:{96200:'+JSON.stringify(path)+',66682:"https://example.test/photo.jpg",94100:"out/staff-photos/96200-123456abcdef.jpg"}})});');
  await run('loadLocalStaffPhotos()');assert.deepEqual(json('staffPhotos'),{'96200':path});
  run('fetch=async()=>({ok:false});');await run('loadLocalStaffPhotos()');assert.deepEqual(json('staffPhotos'),{});
  run('fetch=async()=>{throw Error("offline")};');await run('loadLocalStaffPhotos()');assert.deepEqual(json('staffPhotos'),{});
  // The public load path must never request the local image index.
  run('window.location={hostname:"olegelis.github.io"};let photoCalls=[];fetch=async url=>{photoCalls.push(url);return {ok:true,text:async()=>""}};adaptPulseRows=()=>[];');
  await run('loadData("test","test")');
  assert.equal(json('photoCalls').length,1);assert.ok(json('photoCalls')[0].startsWith('https://docs.google.com/'));
  console.log('Staff photos: exact CRM ID, rating/card image, initials/error fallback, ambiguous names, local paths only, missing cache, public isolation and unchanged numbers passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
