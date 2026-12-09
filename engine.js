export function calc(m){
const closed=m.days.filter(d=>d.status==='closed'), active=m.days.find(d=>d.status==='active'), net=d=>d.sales-d.returns;
const fact=m.days.reduce((s,d)=>s+net(d),0), remaining=Math.max(0,m.count-closed.length), left=Math.max(0,m.plan-fact), avg=closed.length?closed.reduce((s,d)=>s+net(d),0)/closed.length:null;
const future=remaining-(active?1:0), next=future>0?Math.max(0,m.plan-fact-(active?Math.max(0,active.target-net(active)):0))/future:0;
return {fact,remaining,left,avg,next,closed:closed.length,percent:m.plan?fact/m.plan*100:null,over:Math.max(0,fact-m.plan),forecast:avg===null?null:fact+avg*Math.max(0,future)+(active?Math.max(0,avg-net(active)):0),required:remaining?left/remaining:0,initial:m.count?m.plan/m.count:0};
}
export function start(m,date){if(m.days.some(d=>d.status==='active'))throw Error('Сначала завершите текущую смену');if(!calc(m).remaining)throw Error('Нет оставшихся смен');let d=m.days.find(d=>d.date===date);if(d&&d.status!=='planned')throw Error('Дата уже занята');if(!d){d={date,sales:0,returns:0};m.days.push(d)}d.target=calc(m).required;d.status='active';return d}
