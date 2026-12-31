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
// Always ensure every built-in site is present in settings.places while keeping custom places intact.
function ensureBuiltinPlaces(places,sites){const out=[],seen=new Set();
 for(const p of places||[]){const n=(p&&p.name||"").trim();if(!n)continue;const k=n.toLowerCase();if(seen.has(k))continue;seen.add(k);out.push({name:n,kind:p.kind==="custom"?"custom":"site",addr:p.addr||""})}
 const missing=[];for(const s of sites||[]){const n=(s&&s.name||"").trim();if(!n)continue;const k=n.toLowerCase();if(seen.has(k))continue;seen.add(k);missing.push({name:n,kind:"site",addr:s.addr||""})}
 return missing.length?[...missing,...out]:out}
function lookupMiles(a,b,builtin,over,routes){a=(a||"").trim();b=(b||"").trim();if(!a||!b)return null;if(a===b)return 0;const k=routeKey(a,b);
 if(over&&over[k]&&over[k].miles!=null)return{miles:over[k].miles,src:"override"};
 if(builtin&&k in builtin)return{miles:builtin[k],src:"table"};
 if(Array.isArray(routes)){for(const r of routes){const rs=(r.start||"").trim(),re=(r.end||"").trim(),rm=num(r.miles);if(rs&&re&&rm>0&&routeKey(rs,re)===k)return{miles:r2(rm),src:"route"}}}
 return null}
// Rebuild saved common routes from past mileage submissions in history (newest trip wins for purpose/miles).
function rebuildRoutesFromHistory(history,existingRoutes){const seen=new Set();
 for(const r of existingRoutes||[]){const a=(r.start||"").trim().toLowerCase(),b=(r.end||"").trim().toLowerCase();if(a&&b)seen.add(a+"->"+b)}
 const added=[],list=[...(history||[])].reverse();
 for(const h of list){if(!h||h.type!=="mileage"||!h.snapshot||!Array.isArray(h.snapshot.rows))continue;
  for(const r of h.snapshot.rows){const a=(r.start||"").trim(),b=(r.end||"").trim();if(!a||!b||a.toLowerCase()===b.toLowerCase())continue;
   const dk=a.toLowerCase()+"->"+b.toLowerCase();if(seen.has(dk))continue;seen.add(dk);
   const m=num(r.miles);added.push({id:"rth_"+added.length+"_"+Date.now().toString(36),name:a+" → "+b,start:a,end:b,purpose:(r.purpose||"").trim(),miles:m>0?r2(m):""})}}
 return added}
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
// ---- CSV & Workday roster parsing (stores only name, empId, title, dept, site) ----
function parseCsv(text){const s=String(text||"").replace(/^\uFEFF/,""),rows=[];let row=[],cur="",q=false;
 for(let i=0;i<s.length;i++){const c=s[i];
  if(q){if(c==='"'&&s[i+1]==='"'){cur+='"';i++}else if(c==='"')q=false;else cur+=c}
  else if(c==='"')q=true;else if(c===","){row.push(cur);cur=""}else if(c==="\r"){if(s[i+1]==="\n")i++;row.push(cur);rows.push(row);row=[];cur=""}
  else if(c==="\n"){row.push(cur);rows.push(row);row=[];cur=""}else cur+=c}
 if(cur!==""||row.length){row.push(cur);rows.push(row)}return rows.filter(r=>r.some(x=>String(x).trim()!==""))}
const normCol=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
function matchDept(text,depts){const t=normCol(text);if(!t)return"";
 for(const d of depts||[]){const dn=normCol(d.name);if(dn&&t.includes(dn))return d.name}
 for(const d of depts||[]){const kw=normCol(d.name.replace(/\b(pharmacy|hospital)\b/gi,""));if(kw.length>=3&&t.includes(kw))return d.name}
 return""}
function parseRoster(rowsOrObjs,depts){let headers=[],dataRows=[];
 if(!Array.isArray(rowsOrObjs)||!rowsOrObjs.length)return{employees:[],columns:{},skipped:0};
 if(Array.isArray(rowsOrObjs[0])){headers=rowsOrObjs[0].map(h=>String(h??""));dataRows=rowsOrObjs.slice(1)}
 else{headers=Object.keys(rowsOrObjs[0]);dataRows=rowsOrObjs.map(o=>headers.map(h=>o[h]))}
 const H=headers.map(normCol);
 const pick=(...cands)=>{for(const c of cands){const i=H.indexOf(normCol(c));if(i>=0)return i}for(const c of cands){const nc=normCol(c);const i=H.findIndex(h=>h.includes(nc));if(i>=0)return i}return-1};
 const ci={name:pick("Name","Employee Name","Full Name","Worker","Employee","Legal Name","Preferred Name"),
  empId:pick("Employee ID","Worker ID","Emp ID","Unique Identifier","ID","Badge"),
  title:pick("Line Detail 1","Business Title","Job Title","Title","Position","Role"),
  site:pick("Line Detail 2","Location","Work Location","Home Site","Site","Campus"),
  org:pick("Organization Name","Supervisory Organization","Department","Dept","Cost Center","Line Detail 3")};
 if(ci.name<0)throw Error("No employee Name column found. Columns seen: "+headers.slice(0,10).join(", "));
 const out=[],seen=new Set();let skipped=0;
 for(const r of dataRows){const rawName=String(r[ci.name]??"").trim();if(!rawName){skipped++;continue}
  const idMatch=rawName.match(/\((\d{4,})\)\s*$/);
  let empId=idMatch?idMatch[1]:"";
  if(!empId&&ci.empId>=0){const rawId=String(r[ci.empId]??"").trim();const m=rawId.match(/(\d{4,})/);empId=m?m[1]:rawId}
  const name=rawName.replace(/\s*\(\d{4,}\)\s*$/,"").replace(/\s*\(On Leave\)\s*$/i,"").trim();
  if(!name){skipped++;continue}
  const key=empId?"id:"+empId:"n:"+name.toLowerCase();if(seen.has(key))continue;seen.add(key);
  const title=ci.title>=0?String(r[ci.title]??"").trim():"";
  const site=ci.site>=0?String(r[ci.site]??"").trim():"";
  const org=ci.org>=0?String(r[ci.org]??"").trim():"";
  const dept=matchDept(org+" "+site,depts);
  out.push({name,empId,title,dept,site:site||org})}
 out.sort((a,b)=>a.name.localeCompare(b.name));
 const columns=Object.fromEntries(Object.entries(ci).map(([k,i])=>[k,i>=0?headers[i]:null]));
 return{employees:out,columns,skipped}}
function sortEmployeesRecentFirst(list,recentMap){const rm=recentMap||{};
 return[...(list||[])].sort((a,b)=>{const ta=rm[(a.name||"").trim().toLowerCase()]||a.lastUsedAt||"";const tb=rm[(b.name||"").trim().toLowerCase()]||b.lastUsedAt||"";
  if(ta&&tb&&ta!==tb)return tb.localeCompare(ta);if(ta&&!tb)return-1;if(!ta&&tb)return 1;return(a.name||"").localeCompare(b.name||"")})}
if(typeof module!=="undefined")module.exports={defaultSettings,DEFAULT_RATES,r2,routeKey,lookupMiles,mileageTotals,expenseTotals,validateMileage,validateExpense,paginateExpense,chunk,mdy,safeName,num,DEPTS_2026,normalizeRates,rateForDate,currentRate,migrateRates,sameRate,ensureBuiltinPlaces,rebuildRoutesFromHistory,parseCsv,matchDept,parseRoster,sortEmployeesRecentFirst};
