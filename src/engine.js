// ---- engine: pure logic (no DOM), unit-tested in node ----
const DEPTS_2026=[["Central Office","100"],["North Clinic","200"],["South Clinic","300"],["East Lab","400"],["West Depot","500"],["Lakeside Office","600"]];   // sample departments: change them in Parameters
const DEFAULT_RATES=()=>[{effective:"2000-01-01",rate:0.725},{effective:"2026-07-01",rate:0.76}];
function defaultSettings(sites){return{rate:0.76,rates:DEFAULT_RATES(),maxMilesRow:600,maxAmount:5000,oldDays:90,signer:"",title:"",dateNoSig:true,expenseLine:"manager",mileageSign:true,
 orgName:"",departments:DEPTS_2026.map(([name,code])=>({name,code})),places:(sites||[]).map(s=>({name:s.name,kind:"site",addr:s.addr})),dist:{}}}
const r2=x=>Math.round((x+(x>=0?1e-9:-1e-9))*100)/100;               // round half-up to cents (avoid float .xx4999)
const routeKey=(a,b)=>[a,b].sort().join("|");                         // same canonical key as the old PDF script (JS default sort)
const num=v=>{if(v===""||v==null)return NaN;const n=+String(v).replace(/[$,\s]/g,"");return n};
const sameRate=(a,b)=>Math.abs((+a)-(+b))<1e-9;
function normalizeRates(rates){const out=[];for(const r of rates||[]){const eff=(r.effective||"").trim(),rate=num(r.rate);if(!isoOk(eff)||!(rate>0&&rate<5))continue;out.push({effective:eff,rate})}
 out.sort((a,b)=>a.effective.localeCompare(b.effective));const uniq=[];for(const r of out){if(uniq.length&&uniq[uniq.length-1].effective===r.effective)uniq[uniq.length-1]=r;else uniq.push(r)}return uniq}
function rateForDate(date,rates){const list=normalizeRates(rates);if(!list.length)return null;if(!isoOk(date))return list[list.length-1].rate;let rate=list[0].rate;for(const r of list){if(r.effective<=date)rate=r.rate;else break}return rate}
function currentRate(rates,asOf){return rateForDate(asOf||"9999-12-31",rates)}
// Old saved files have only settings.rate (often the old default 0.725) and no rates table.
// A leftover 0.725 must not override the official 7/1/2026 table. A custom rate the user set is kept as a single-row table.
function migrateRates(saved){const s=saved||{};if(Array.isArray(s.rates)&&s.rates.length){const rates=normalizeRates(s.rates);const list=rates.length?rates:DEFAULT_RATES();return{rates:list,rate:currentRate(list)}}
 if(s.rate==null||s.rate===""||sameRate(s.rate,0.725)){const rates=DEFAULT_RATES();return{rates,rate:currentRate(rates)}}
 const rates=[{effective:"2000-01-01",rate:+s.rate}];return{rates,rate:currentRate(rates)}}
function lookupMiles(a,b,builtin,over){a=(a||"").trim();b=(b||"").trim();if(!a||!b)return null;if(a===b)return 0;const k=routeKey(a,b);
 if(over&&over[k]&&over[k].miles!=null)return{miles:over[k].miles,src:"override"};if(builtin&&k in builtin)return{miles:builtin[k],src:"table"};return null}
function mileageTotals(rows,rateOrRates){const table=typeof rateOrRates==="number"?[{effective:"0000-01-01",rate:rateOrRates}]:(rateOrRates||DEFAULT_RATES());
 const groups=new Map();let miles=0;for(const r of rows||[]){const m=num(r.miles);if(!(m>0))continue;miles+=m;const rate=typeof rateOrRates==="number"?rateOrRates:rateForDate(r.date,table);if(!(rate>0))continue;groups.set(rate,(groups.get(rate)||0)+m)}
 const mi=r2(miles),breakdown=[...groups.entries()].sort((a,b)=>a[0]-b[0]).map(([rate,m])=>{const gm=r2(m);return{rate,miles:gm,dollars:r2(gm*rate)}});
 return{miles:mi,dollars:r2(breakdown.reduce((s,g)=>s+g.dollars,0)),breakdown,mixed:breakdown.length>1}}
function expenseTotals(items){const by={};let t=0;for(const it of items){const a=num(it.amount);if(!(a>0)||!it.date)continue;by[it.date]=r2((by[it.date]||0)+a);t+=a}return{byDate:by,total:r2(t)}}
const isoOk=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||"")&&!isNaN(Date.parse(s+"T12:00:00Z"));
const daysBetween=(a,b)=>Math.round((Date.parse(b+"T12:00:00Z")-Date.parse(a+"T12:00:00Z"))/864e5);
function validateMileage(f,S,today){const E=[],W=[],bad=new Set();if(!(f.name||"").trim()){E.push("Name is required.");bad.add("mName")}
 if(!(f.dept||"").trim()){E.push("Department is required.");bad.add("mDept")}if(!(f.code||"").trim())W.push("Department code is blank.");
 const rows=f.rows.filter(r=>r.date||r.start||r.end||r.miles||r.purpose);if(!rows.length)E.push("Add at least one trip.");
 f.rows.forEach((r,i)=>{if(!(r.date||r.start||r.end||r.miles||r.purpose))return;const n=i+1,m=num(r.miles);
  if(!r.date){E.push(`Row ${n}: date is required.`);bad.add(`m-date-${i}`)}else if(!isoOk(r.date)){E.push(`Row ${n}: date is not valid.`);bad.add(`m-date-${i}`)}
  else{const d=daysBetween(r.date,today);if(d<0){E.push(`Row ${n}: date is in the future.`);bad.add(`m-date-${i}`)}else if(d>S.oldDays)W.push(`Row ${n}: date is more than ${S.oldDays} days ago.`)}
  if(!(r.start||"").trim()){E.push(`Row ${n}: Start is required.`);bad.add(`m-start-${i}`)}if(!(r.end||"").trim()){E.push(`Row ${n}: End is required.`);bad.add(`m-end-${i}`)}
  if(r.miles===""||r.miles==null){E.push(`Row ${n}: miles missing${r.start&&r.end?" (route not in the distance table; type the miles)":""}.`);bad.add(`m-miles-${i}`)}
  else if(isNaN(m)||m<=0){E.push(`Row ${n}: miles must be a number above 0.`);bad.add(`m-miles-${i}`)}else if(m>S.maxMilesRow){E.push(`Row ${n}: ${m} miles is over the ${S.maxMilesRow}-mile limit (Parameters).`);bad.add(`m-miles-${i}`)}
  if(r.start&&r.end&&r.start.trim()===r.end.trim())W.push(`Row ${n}: Start and End are the same.`);if(!(r.purpose||"").trim())W.push(`Row ${n}: Purpose is blank.`)});
 const rates=normalizeRates(S.rates&&S.rates.length?S.rates:[{effective:"2000-01-01",rate:S.rate}]);
 if(!rates.length)E.push("Mileage rates in Parameters look wrong. Add at least one rate between $0 and $5 with an effective date.");
 return{errors:E,warnings:W,bad}}
function validateExpense(f,S,today){const E=[],W=[],bad=new Set();if(!(f.name||"").trim()){E.push("Employee name is required.");bad.add("eName")}if(!(f.desc||"").trim()){W.push("Description is blank.")}
 const items=f.items.filter(it=>it.date||it.desc||it.amount);if(!items.length)E.push("Add at least one line.");
 f.items.forEach((it,i)=>{if(!(it.date||it.desc||it.amount))return;const n=i+1,a=num(it.amount);
  if(!isoOk(it.date)){E.push(`Line ${n}: date is required.`);bad.add(`e-date-${i}`)}else{const d=daysBetween(it.date,today);if(d<0){E.push(`Line ${n}: date is in the future.`);bad.add(`e-date-${i}`)}else if(d>S.oldDays)W.push(`Line ${n}: date is more than ${S.oldDays} days ago.`)}
  if(!(it.desc||"").trim()){E.push(`Line ${n}: description is required.`);bad.add(`e-desc-${i}`)}
  if(isNaN(a)||a<=0){E.push(`Line ${n}: amount must be a number above 0.`);bad.add(`e-amt-${i}`)}else if(a>S.maxAmount){E.push(`Line ${n}: $${a} is over the $${S.maxAmount} limit (Parameters).`);bad.add(`e-amt-${i}`)}
  else if(Math.abs(a*100-Math.round(a*100))>1e-6){E.push(`Line ${n}: amount has more than 2 decimals.`);bad.add(`e-amt-${i}`)}
  if(!(it.atts||[]).length)W.push(`Line ${n}: no receipt attached.`)});return{errors:E,warnings:W,bad}}
// pages of the expense form: max 6 date columns and 17 lines per page
function paginateExpense(items){const sorted=items.filter(it=>it.date&&num(it.amount)>0).map((it,i)=>({...it,_i:i})).sort((a,b)=>a.date.localeCompare(b.date)||a._i-b._i),pages=[];let p=null;
 for(const it of sorted){if(!p||p.items.length>=17||(!p.dates.includes(it.date)&&p.dates.length>=6)){p={dates:[],items:[]};pages.push(p)}if(!p.dates.includes(it.date))p.dates.push(it.date);p.items.push(it)}return pages.length?pages:[{dates:[],items:[]}]}
function chunk(a,n){const o=[];for(let i=0;i<a.length;i+=n)o.push(a.slice(i,i+n));return o.length?o:[[]]}
const mdy=s=>s?s.slice(5,7)+"/"+s.slice(8,10)+"/"+s.slice(0,4):"";
const safeName=s=>(s||"").replace(/[^\w\- ]+/g,"").trim().replace(/\s+/g,"_").slice(0,40)||"unnamed";
if(typeof module!=="undefined")module.exports={defaultSettings,DEFAULT_RATES,r2,routeKey,lookupMiles,mileageTotals,expenseTotals,validateMileage,validateExpense,paginateExpense,chunk,mdy,safeName,num,DEPTS_2026,normalizeRates,rateForDate,currentRate,migrateRates,sameRate};
