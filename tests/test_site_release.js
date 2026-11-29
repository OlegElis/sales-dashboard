'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const html=fs.readFileSync('dashboard.html','utf8'),script=fs.readFileSync('pulse-release.js','utf8'),release=require('../pulse-release.json'),writer=require('../pulse-plan-store');
const flags={},events={},requests=[],moves=[],link={},banner={hidden:true,querySelector:()=>link};
const meta=new Map([...html.matchAll(/<meta name="(pulse-build|pulse-writer)" content="([a-f0-9]+)">/g)].map(v=>[v[1],{content:v[2]}]));
const doc={baseURI:'https://pages.example/sales-dashboard/dashboard.html?preview=local#selected',hidden:false,
 querySelector:key=>meta.get(key.match(/name="([^"]+)"/)[1]),getElementById:()=>banner,addEventListener:(k,f)=>events[k]=f};
const win={document:doc,crypto,location:{href:doc.baseURI,replace:u=>moves.push(new URL(u))},addEventListener:(k,f)=>events[k]=f,
 fetch:async(u,opts)=>{requests.push({u,opts});if(flags.offline)throw Error('offline');return {ok:!flags.denied,json:async()=>flags.remote??release};}};
vm.runInNewContext(script,{window:win,URL,AbortSignal});
(async()=>{
 const local=[...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([\w-]+\.(?:js|css))\?v=([a-f0-9]{16})"[^>]*integrity="sha256-([^"]+)"/g)];
 const localTags=[...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([\w-]+\.(?:js|css))(?:\?[^"]+)?"[^>]*>/g)];
 assert.deepEqual(local.map(v=>v[1]),localTags.map(v=>v[1]));
 assert.ok(local.length>0);
 for(const [,file,version,integrity] of local){const d=crypto.createHash('sha256').update(fs.readFileSync(file)).digest();assert.equal(d.toString('hex').slice(0,16),version);assert.equal(d.toString('base64'),integrity);}
 assert.equal(new Set(local.map(m=>m[1])).size,local.length);
 assert.equal(meta.get('pulse-build').content,release.build);assert.equal(meta.get('pulse-writer').content,writer.WRITER_VERSION);
 const guard=win.PulseRelease;
 for(const wrong of [null,{}, {WRITER_VERSION:'0'.repeat(16)}])await assert.rejects(guard.beforeWrite(wrong),/Обновите страницу/);
 assert.equal(requests.length,0);
 await guard.beforeWrite(writer);await guard.beforeWrite(writer);
 assert.equal(requests[0].u.pathname,'/sales-dashboard/pulse-release.json');assert.notEqual(requests[0].u.href,requests[1].u.href);
 for(const {opts} of requests){assert.equal(opts.cache,'no-store');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');}
 for(const remote of [{...release,build:'a'.repeat(16)},{...release,writer:'b'.repeat(16)},{}]){flags.remote=remote;await assert.rejects(guard.beforeWrite(writer),/Обновите страницу/);}
 flags.remote=release;flags.offline=true;await assert.rejects(guard.beforeWrite(writer),/Обновите страницу/);flags.offline=false;
 flags.denied=true;await assert.rejects(guard.beforeWrite(writer),/Обновите страницу/);flags.denied=false;
 await events.pageshow();assert.equal(moves.length,0);
 flags.remote={...release,build:'1'.repeat(16)};await events.pageshow();assert.equal(moves.length,1);
 assert.equal(moves[0].searchParams.get('preview'),'local');assert.equal(moves[0].hash,'#selected');
 assert.equal(moves[0].searchParams.get('pulseBuild'),flags.remote.build);
 win.PulseAccess={ready:true};await events.pageshow();assert.equal(moves.length,1);assert.equal(banner.hidden,false);assert.equal(link.href,moves[0].href);
 win.PulseAccess.ready=false;win.location.href=moves[0].href;await events.pageshow();assert.equal(moves.length,1,'A stale edge cannot cause a reload loop');
 console.log('Release: '+local.length+' site assets with version and integrity; stale identities, unavailable manifest, reload, retained draft and URL verified.');
})().catch(e=>{console.error(e);process.exitCode=1;});
