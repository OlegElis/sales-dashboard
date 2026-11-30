/* Monthly compensation rules. Monetary amounts are rubles and conversion rates are percentage points. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PulsePayroll = api;
})(typeof window === 'undefined' ? globalThis : window, function() {
  'use strict';
  const defaults = Object.freeze({
    salary:30000, seniorityRate:2000, seniorityFrom:1, yearDays:365.25,
    dealBase:72000, dealBelow:4500, dealAbove:5000, dealFloor:0, dealAtZero:0, dealWarnGap:4,
    conv1Base:18000, conv1Threshold:15, conv1UnderThreshold:0, conv1Below:1800, conv1Above:750, conv1Floor:0,
    conv24Base:18000, conv24Threshold:45, conv24UnderThreshold:0, conv24Below:900, conv24Above:750, conv24Floor:0,
    checkBase:12000, checkThreshold:150000, checkUnderThreshold:0, checkBelow:160, checkAbove:1000, checkStep:1000,
    minDealsPayroll:1, minDealsPremium:1, conversionMonths:3, totalFloor:0, fallbackDeals:16,
    prorateSalary:true, prorateSeniority:true, prorateDeals:false, prorateConv1:true,
    prorateConv24:true, prorateCheck:true
  });
  const integer = n => Math.round(n).toLocaleString('ru-RU');
  const rate = n => n.toLocaleString('ru-RU').replace(/\s/g,' ');
  const thousands = n => n > 0 ? Math.round(n/1000)+' тыс.' : '-';
  const signed = n => n>0 ? '+'+n : String(n);
  function tenure(start, asOf, days, monthDays, rules=defaults) {
    const msDay = 86400000;
    const years = Math.floor((asOf-start)/(rules.yearDays*msDay));
    const next = new Date(start);
    next.setFullYear(start.getFullYear()+years+1);
    const annual = years>=rules.seniorityFrom ? years*rules.seniorityRate : 0;
    return {years,daysToNext:Math.ceil((next-asOf)/msDay),
      bonus:rules.prorateSeniority ? Math.round(annual/monthDays*days) : annual};
  }
  function calculate(deals,sum,conv1,conv24,days,monthDays,senBonus,years,daysToNext,startDate,raw,goals,rules=defaults) {
    const bd=[];
    const row=(label,formula,amount,cls)=>bd.push({label,formula,amount,cls});
    const proportion=' ÷ '+monthDays+' × '+days;
    const adjust=(amount,applies)=>applies ? Math.round(amount*(days/monthDays)) : Math.round(amount);
    const salary=rules.prorateSalary ? Math.round(rules.salary/monthDays*days) : rules.salary;
    row('Оклад',rate(rules.salary)+(rules.prorateSalary?' ÷ '+monthDays+' дн. × '+days+' дн. отраб.':''),salary,'pg');
    if(daysToNext!==null){
      const until=daysToNext>0?' · до повышения '+daysToNext+' дн.':'';
      const from=startDate?' (с '+startDate+')':'';
      if(years>=rules.seniorityFrom){
        const unit=years===1?'год':years<5?'года':'лет';
        row('Надбавка за стаж',years+' '+unit+' × '+rate(rules.seniorityRate)+' ₽'+
          (rules.prorateSeniority?proportion+' дн.':'')+until+from,senBonus,'pg');
      } else row('Надбавка за стаж',(rules.seniorityFrom===1?'Первый год не завершён':'Требуемый стаж '+rules.seniorityFrom+' лет')+until+from,0,'');
    }
    const delta=deals-goals.deals;
    const dealFormula=deals+' сд. ('+signed(delta)+' к плану '+goals.deals+') = '+rate(rules.dealBase);
    const dealScale=rules.prorateDeals?proportion:'';
    if(deals===0)row('KPI (сделки)',deals+' сд. = '+rate(rules.dealAtZero),adjust(rules.dealAtZero,rules.prorateDeals),'pr');
    else if(delta>=0)row('KPI (сделки)',dealFormula+(delta?' + '+delta+'×'+rate(rules.dealAbove):'')+dealScale,
      adjust(rules.dealBase+delta*rules.dealAbove,rules.prorateDeals),'pg');
    else{
      const amount=rules.dealBase+delta*rules.dealBelow;
      row('KPI (сделки)',dealFormula+' + ('+delta+')×'+rate(rules.dealBelow)+' = '+integer(amount)+
        (amount<=rules.dealFloor?' = мин. '+rate(rules.dealFloor):'')+dealScale,
        adjust(Math.max(rules.dealFloor,amount),rules.prorateDeals),delta < -rules.dealWarnGap?'pr':'pa');
    }
    if(deals>=rules.minDealsPremium){
      function conversion(key,label,value,count,paid,prorate) {
        const target=goals[key], threshold=rules[key+'Threshold'], base=rules[key+'Base'];
        const fact=value+'%'+(count>0?' ['+paid+' сд / '+count+' встр]':'');
        if(value==null||value<threshold){
          const amount=value==null?0:rules[key+'UnderThreshold'];
          const detail=value==null?'Нет встреч':fact+' < '+rate(threshold)+'% (порог)';
          row(label,detail+' = '+rate(amount)+(prorate&&amount?proportion:''),adjust(amount,prorate),'pr');return;
        }
        const diff=value-target, below=diff<0, step=rules[key+(below?'Below':'Above')];
        const initial=base+diff*step, amount=below?Math.max(rules[key+'Floor'],initial):initial;
        const formula=fact+' ('+signed(diff)+' к плану '+target+'%) = ('+rate(base)+' + '+
          (below?'('+diff+')':diff)+'×'+rate(step)+')'+(prorate?proportion:'');
        row(label,formula,adjust(amount,prorate),below?'pa':'pg');
      }
      conversion('conv1','Конв. #1',conv1,raw?.c1,raw?.p1,rules.prorateConv1);
      conversion('conv24','Конв. #2-4',conv24,raw?.c24,raw?.p24,rules.prorateConv24);
      const avg=deals?Math.round(sum/deals):0;
      if(!deals||avg<rules.checkThreshold){
        const amount=deals?rules.checkUnderThreshold:0;
        row('Ср. чек',thousands(avg)+' < '+thousands(rules.checkThreshold)+' (порог) = '+rate(amount)+
          (rules.prorateCheck&&amount?proportion:''),adjust(amount,rules.prorateCheck),'pr');
      }
      else{
        const diff=Math.round((avg-goals.avgCheck)/rules.checkStep), below=diff<0, step=below?rules.checkBelow:rules.checkAbove;
        const units=rules.checkStep===1000?' тыс.':' шаг. по '+rate(rules.checkStep)+' ₽';
        row('Ср. чек',thousands(avg)+' ('+signed(diff)+units+' к плану '+thousands(goals.avgCheck)+') = ('+rate(rules.checkBase)+' + '+
          (below?'('+diff+')':diff)+'×'+rate(step)+')'+(rules.prorateCheck?proportion:''),
          adjust(rules.checkBase+diff*step,rules.prorateCheck),below?'pa':'pg');
      }
    }
    return {zp:Math.max(rules.totalFloor,bd.reduce((sum,r)=>sum+r.amount,0)),
      pills:bd.map(r=>({t:r.label+': '+integer(r.amount)+' ₽',cls:r.cls})),bd};
  }
  return {defaults,tenure,calculate};
});
