'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createServer} = require('node:http');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const root = path.resolve(__dirname,'..');
  const output = process.argv[2];
  if(output)fs.mkdirSync(output,{recursive:true,mode:0o700});
  const fixtures = new Set(['out/legacy-pulse-feed.json','out/google-access/settings-source.json']);
  const types = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg'};
  const server = createServer((req,res)=>{
    const name=new URL(req.url,'http://127.0.0.1').pathname.slice(1);
    if(!fixtures.has(name)&&!(/^[\w-]+\.(?:html|css|js|json)$|^assets\/(?:staff-photos\/)?[\w.-]+$/.test(name))){res.writeHead(404).end();return;}
    const file=path.join(root,name);
    if(!fs.existsSync(file)){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':types[path.extname(name)]||'application/octet-stream','Cache-Control':'no-store'});
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const site='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',headless:true});
    for(const width of [1440,1100]){
      const context=await browser.newContext({viewport:{width,height:1000},timezoneId:'Asia/Novosibirsk',reducedMotion:'reduce'});
      const page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
      await page.addInitScript(stamp=>{
        const Clock=Date,offset=Clock.parse(stamp)-Clock.now();
        window.Date=class extends Clock{
          constructor(...args){super(...(args.length?args:[Clock.now()+offset]));}
          static now(){return Clock.now()+offset;}
        };
      },'2026-11-28T21:00:00+07:00');
      await page.goto(site+'/dashboard.html?preview=local');
      await page.locator('#login-btn').click();
      const tile=page.locator('#terminated-sales');
      await tile.waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const select=async(year,month)=>page.evaluate(([y,m])=>{
        activeMop=null;dailyGrain='day';selectReportMonth(y,m);
      },[year,month]);
      const shot=async(name,selector)=>{
        if(!output)return;
        const options={path:path.join(output,width+'-'+name+'.png'),animations:'disabled'};
        if(selector)await page.locator(selector).screenshot(options);
        else await page.screenshot({...options,fullPage:true});
      };
      const geometry=await page.locator('#rtable').evaluate(t=>{
        const box=t.getBoundingClientRect(),scroll=t.closest('.ranking-scroll');
        const cells=[...t.querySelectorAll('.termination-cell')].filter(el=>el.offsetWidth>0);
        return {overflow:scroll.scrollWidth-scroll.clientWidth,width:box.width,
          termFits:cells.every(cell=>cell.scrollWidth<=cell.clientWidth+1),colCount:t.querySelectorAll('col').length};
      });
      assert.equal(geometry.colCount,9);
      assert.ok(geometry.overflow<=1&&geometry.termFits,JSON.stringify(geometry));
      assert.equal(await tile.innerText(),'расторгнуто 1 · 0,9%');
      assert.equal(await page.locator('.pulse-termination').count(),1);
      assert.equal(await page.locator('.pulse-comet').isVisible(),false);
      assert.match(await page.locator('#day-btns [data-day="17"]').getAttribute('aria-label'),/продано \d+, расторгнуто 1/);
      assert.equal(await page.locator('#day-btns [data-day="18"]').getAttribute('aria-label').then(t=>t.includes('расторгнуто')),false);
      const plot=(history=false)=>page.evaluate(history=>{
        const chart=history?myChart:myChartDaily,ctx=chart.ctx;
        const data=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data;
        let pink=0;
        for(let i=0;i<data.length;i+=4)if(data[i]===247&&data[i+1]===193&&data[i+2]===193&&data[i+3]===255)pink++;
        return {pink,series:chart.data,heights:chart.getSortedVisibleDatasetMetas().filter(m=>m.type==='bar')
          .map(m=>m.data.map(bar=>[bar.y,bar.base]))};
      },history);
      const before=await plot();
      assert.ok(before.pink>0,'The chart must paint the cap with the approved colour');
      const chip=page.locator('#daily-legend [data-layer="terminations"]');
      assert.equal(await chip.getAttribute('aria-pressed'),'true');
      await page.locator('#dailyChart').scrollIntoViewIfNeeded();
      const point=await page.locator('#dailyChart').evaluate(canvas=>{
        const bounds=canvas.getBoundingClientRect(),chart=myChartDaily;
        const bar=chart.getSortedVisibleDatasetMetas().filter(m=>m.type==='bar').map(m=>m.data[16]).find(b=>b.height>1);
        return {x:bounds.x+bar.x,y:bounds.y+(bar.y+bar.base)/2};
      });
      await page.mouse.move(point.x,point.y);
      await page.waitForFunction(()=>myChartDaily.tooltip.body?.some(body=>body.lines.some(line=>line.includes('БФЛ 1, прочие 0'))));
      const dayCard=page.locator('#chart-day-detail');
      assert.ok(await dayCard.isHidden());
      await page.mouse.click(point.x,point.y);
      await dayCard.waitFor();
      assert.equal(await page.locator('#day-modal-title').innerText(),'17 ноября 2026');
      assert.equal(await dayCard.locator('[data-chart-deal]').count(),5);
      assert.equal(await dayCard.locator('#chart-day-deals').innerText(),'5');
      assert.ok(await dayCard.locator('.chart-day-manager h3').count()>0);
      assert.ok(await dayCard.locator('.chart-day-contract .chart-day-terminated').isVisible());
      assert.equal(await page.evaluate(()=>activeDay),null);
      await shot('day-detail','#day-overlay .modal-frame');
      await page.keyboard.press('Escape');
      await dayCard.waitFor({state:'hidden'});
      assert.ok(await page.locator('#dailyChart').evaluate(canvas=>canvas===document.activeElement));
      await page.mouse.move(0,0);
      await shot('november-days','.daily-panel');
      await chip.click();
      const without=await plot();
      assert.equal(without.pink,0);
      assert.deepEqual(without.series,before.series);
      assert.deepEqual(without.heights,before.heights);
      await chip.click();
      await shot('tile','.stats-strip .stat-cell:first-child');
      await tile.click();
      assert.ok(await dayCard.isHidden());
      assert.equal(await page.locator('#day-deals-wrap tbody tr').count(),1);
      assert.match(await page.locator('#day-deals-wrap tbody').innerText(),/17\.11\.2026/);
      assert.ok(await page.locator('#day-meetings-section').isHidden());
      await page.locator('#day-overlay .modal-close').click();
      const manager=page.locator('#rtbody tr[data-name]').filter({has:page.locator('[data-termination-list]')}).first();
      const ranked=await manager.locator('[data-termination-list]').innerText();
      await manager.locator('[data-termination-list]').click();
      assert.ok(await page.locator('#day-overlay').isVisible());
      assert.ok(await page.locator('#zp-overlay').isHidden());
      await page.locator('#day-overlay .modal-close').click();
      await shot('ranking','.rtable-wrap');
      await manager.locator('.salary-number').click();
      assert.equal(await page.locator('#zp-terminated').innerText(),'Расторгнуто '+ranked);
      assert.ok(await page.locator('#zp-detail-rows .termination-hatch').first().isVisible());
      await shot('salary','#zp-overlay .modal-frame');
      await page.locator('#zp-overlay .modal-close').click();
      await page.locator('.goods-link').click();
      assert.ok(await page.locator('#goods-body .termination-hatch, #goods-body .termination-count').first().isVisible());
      await page.locator('#goods-dialog .modal-close').click();

      await shot('monthly-sales','.mini-month-panel');
      await page.locator('.mini-month-panel button').first().click();
      await page.locator('#dyn-dialog').waitFor();
      await page.evaluate(()=>_resizeCharts());
      assert.ok((await plot(true)).pink>0);
      await shot('dynamics-months','#dyn-dialog .modal-frame');
      await page.locator('#dyn-grains [data-grain="year"]').click();
      await page.evaluate(()=>_resizeCharts());
      assert.ok((await plot(true)).pink>0);
      await shot('dynamics-years','#dyn-dialog .modal-frame');
      await page.locator('#dyn-dialog .modal-close').click();
      await page.locator('#daily-grains [data-grain="month"]').click();await shot('daily-months','.daily-panel');
      await page.locator('#daily-grains [data-grain="year"]').click();await shot('daily-years','.daily-panel');

      await select(2025,12);
      assert.equal(await tile.innerText(),'расторгнуто 10 · 9,8%');
      assert.equal(await page.locator('.pulse-termination').count(),8);
      const readPulseHeight=()=>page.locator('#heartbeat-area').evaluate(host=>({
        pulse:host.getBoundingClientRect().height,
        svg:host.querySelector('svg').viewBox.baseVal.height,
        header:host.closest('.cockpit-header').getBoundingClientRect().height
      }));
      const december=await readPulseHeight();
      assert.equal(december.pulse,50);
      assert.equal(december.svg,50);
      await page.locator('#heartbeat-area').scrollIntoViewIfNeeded();
      const planPoint=await page.locator('#heartbeat-area .pulse-plan').evaluate(line=>{
        const box=line.getBoundingClientRect();return {x:box.x+box.width/2,y:box.y};
      });
      await page.mouse.move(planPoint.x,planPoint.y);
      const planTip=page.locator('#heartbeat-tip');
      await planTip.waitFor({state:'visible'});
      assert.match(await planTip.innerText(),/^План [\d,]+ в день · факт 3,3 в день$/);
      await page.mouse.move(0,0);
      await planTip.waitFor({state:'hidden'});
      await shot('december-header','.cockpit-header');
      await shot('december-days','.daily-panel');
      await page.emulateMedia({media:'print'});
      await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
      assert.equal(await page.locator('th.termination-cell').isVisible(),true);
      assert.equal(await page.locator('.pulse-termination:visible').count(),8);
      assert.ok(await page.locator('.mini-column .termination-hatch').first().isVisible());
      assert.ok((await plot()).pink>0);
      await shot('print');
      await page.emulateMedia({media:'screen'});
      await select(2026,6);
      assert.equal(await tile.isHidden(),true);
      assert.equal(await page.locator('.pulse-termination').count(),0);
      assert.deepEqual(await readPulseHeight(),december);

      const periodTrigger=page.locator('#month-nav-open');
      const periodPopup=page.locator('#period-popup');
      const allYears=page.locator('#all-years');
      const pulseLabels=page.locator('#heartbeat-area .pulse-termination-label');
      await periodTrigger.click();
      await page.locator('#period-tab-year').click();
      await allYears.click();
      assert.ok(await periodPopup.isVisible());
      assert.equal(await allYears.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('#month-nav-title').innerText(),'Все годы');
      assert.deepEqual(await pulseLabels.allTextContents(),['−1','−6','−90','−33']);
      assert.equal(await page.locator('.pulse-comet').isVisible(),false);
      await page.emulateMedia({reducedMotion:'no-preference'});
      const sweep=page.locator('#heartbeat-area .pulse-sweep');
      assert.ok(await sweep.isVisible());
      assert.equal(await sweep.evaluate(el=>getComputedStyle(el).animationName),'pulseSweep');
      await page.keyboard.press('Escape');
      assert.ok(await periodPopup.isHidden());
      await shot('pulse-all-years','.cockpit-header');

      await periodTrigger.click();
      await page.locator('#period-options').getByText('2026',{exact:true}).click();
      assert.ok(await periodPopup.isVisible());
      assert.deepEqual(await pulseLabels.allTextContents(),['−7','−8','−8','−1','−1','−4','−2','−1','−1']);
      await page.locator('#board-deals').click();
      assert.ok(await periodPopup.isHidden());
      await shot('pulse-months','.cockpit-header');
      assert.deepEqual(errors,[]);
      console.log('TERMINATION_BROWSER '+JSON.stringify({width,rankOverflow:geometry.overflow,rankWidth:geometry.width,decemberDips:8,consoleErrors:errors.length}));
      await context.close();
    }
  }finally{
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
