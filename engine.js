export const net=d=>d.sales-d.returns;
export const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function calc(m,period=m.period||0){
const closed=m.days.filter(d=>d.status==='closed').sort((a,b)=>a.date.localeCompare(b.date)),active=m.days.find(d=>d.status==='active'),sample=period?closed.slice(-period):closed;
const fact=m.days.reduce((s,d)=>s+net(d),0),remaining=Math.max(0,m.count-closed.length),future=Math.max(0,remaining-(active?1:0)),left=Math.max(0,m.plan-fact),avg=sample.length?sample.reduce((s,d)=>s+net(d),0)/sample.length:null;
const divide=(n,d)=>d>0?Math.ceil(Math.max(0,n)/d):0;
const expected=active?Math.max(0,active.target-net(active)):0;
const forecast=remaining===0?fact:avg===null?null:fact+avg*future+(active?Math.max(0,avg-net(active)):0);
const initial=m.count?m.plan/m.count:0;
return {fact,remaining,future,left,avg,next:divide(left-expected,future),nextActual:divide(left,future),closed:closed.length,percent:m.plan?fact/m.plan*100:null,over:m.plan?Math.max(0,fact-m.plan):0,forecast,required:divide(left,remaining),initial,pace:closed.reduce((s,d)=>s+net(d),0)-initial*closed.length,needed:left===0?0:avg>0?Math.ceil(left/avg):null,sample:sample.length};
}
export function start(m,date){if(!validDate(date))throw Error('Некорректная дата');if(m.days.some(d=>d.status==='active'))throw Error('Сначала завершите текущую смену');if(!calc(m).remaining)throw Error('Нет оставшихся смен');let d=m.days.find(d=>d.date===date);if(d&&d.status!=='planned')throw Error('Дата уже занята');if(!d){if(m.days.filter(x=>x.status!=='off').length>=m.count)throw Error('Все смены уже распределены');d={date,sales:0,returns:0};m.days.push(d)}d.target=calc(m).required;d.status='active';return d}
export function schedule(month,anchor,on,off,phase=0){if(!validDate(anchor)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||![[2,2],[3,3],[5,2],[6,1]].some(p=>p[0]===on&&p[1]===off)||!Number.isInteger(phase)||phase<0||phase>=on+off)throw Error('Неверный шаблон');const result=[];for(let i=1;i<=31;i++){const date=month+'-'+String(i).padStart(2,'0');if(!validDate(date))break;const delta=(Date.parse(date)-Date.parse(anchor))/86400000+phase;result.push({date,status:((delta%(on+off))+(on+off))%(on+off)<on?'planned':'off',sales:0,returns:0})}return result}
export function parseAmount(s){const raw=String(s).replace(/[\s\u00a0\u202f]/g,'');if(!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw Error('Введите целое число');return Number(raw)}
