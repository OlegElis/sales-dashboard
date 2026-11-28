// Generated local proof of the exact print rules; this is not a browser PDF test.
const fs=require('node:fs');
const source=fs.readFileSync('dashboard.html','utf8');
const css=source.slice(source.indexOf('<style>')+7,source.indexOf('</style>')),blocks=[];
let position=0;
while(true){
 const start=css.indexOf('@media print',position);if(start<0)break;
 const body=css.indexOf('{',start);let depth=1,end=body+1;
 while(depth){if(css[end]==='{')depth++;if(css[end]==='}')depth--;end++;}
 blocks.push(css.slice(body+1,end-1));position=end;
}
const proof=source.replace('<head>','<head><base href="/">')
 .replace('</head>','<style>'+blocks.join('\n')+'</style></head>')
 .replace('setTimeout(()=>window.print(),60);','_resizeCharts();')
 .replace('  renderDailyChart();\n}', '  renderDailyChart();\n  printReport();\n}');
fs.mkdirSync('out/scoreboard-2026-11-28',{recursive:true});
fs.writeFileSync('out/scoreboard-2026-11-28/print-preview.html',proof);
console.log('Local print proof generated from '+blocks.length+' exact print CSS blocks; system pagination still needs separate verification');
