/* Prepare monthly rules locally. No payroll amounts, Google calls or writes to the input workbook. */
'use strict';
const fs=require('node:fs');
const {defaults}=require('../pulse-payroll');
const Store=require('../pulse-plan-store');
const Motivation=require('../pulse-motivation');
const labels={'Сделки, шт.':'deals','Средний чек, ₽':'avgCheck','Конверсия OFBFL, %':'conv1','Конверсия AG/R/OP, %':'conv24'};
function migrate(grid,firstSalesMonth='2026-12'){
  const months=Object.create(null);
  for(const [key,to,label,raw] of Store.records(grid)){
    const field=labels[label],value=Number(raw);
    if(to!=='Отдел'||!field||!Number.isSafeInteger(value)||value<(field.startsWith('conv')?0:1)||(field.startsWith('conv')&&value>100))throw Error('Некорректная строка параметров ЗП за '+key);
    (months[key]??={})[field]=value;
  }
  return Object.fromEntries(Object.entries(months).map(([key,goals])=>{
    if(Object.keys(goals).length!==4)throw Error('Неполные параметры ЗП за '+key);
    return [key,{template:{...defaults,fallbackDeals:goals.deals},personal:{},historicalGoals:key<firstSalesMonth?goals:null}];
  }));
}
function migrateShared(grid){return Motivation.decodeShared(Store.records(grid));}
if(require.main===module){
  const [source,destination]=process.argv.slice(2);
  if(!source||!destination)throw Error('Укажите JSON с данными листа «Параметры ЗП» и путь нового файла результата.');
  const data=JSON.parse(fs.readFileSync(source,'utf8'));
  const months=migrateShared(Array.isArray(data)?data:data.salary);
  fs.writeFileSync(destination,JSON.stringify(months),{flag:'wx',mode:0o600});
  console.log('Месячных шаблонов: '+Object.keys(months).length);
}
module.exports={migrate,migrateShared};
