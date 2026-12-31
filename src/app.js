// ---- UI, storage and PDF output (browser only) ----
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const money=x=>"$"+(+x||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const todayCT=()=>new Date().toLocaleDateString("en-CA");
const ctTime=iso=>new Date(iso).toLocaleString("en-US",{year:"numeric",month:"2-digit",day:"2-digit",hour:"numeric",minute:"2-digit"});
const stamp=()=>{const p=new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).reduce((o,x)=>(o[x.type]=x.value,o),{});return`${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}`};
const DATA_FILE="expense-builder-data.json";
const DATA_PATH="Data/"+DATA_FILE;
const blankMileage=()=>({name:"",dept:"",code:"",rows:[newRow(),newRow(),newRow()],notes:"",sign:null,signDate:"",atts:[]});
const newRow=()=>({id:uid(),date:"",start:"",end:"",miles:"",src:"",purpose:""});
const newItem=()=>({id:uid(),date:"",desc:"",amount:"",atts:[]});
const blankExpense=()=>({name:"",desc:"",items:[newItem(),newItem(),newItem()],line:null,signDate:"",atts:[]});
let data={schema:1,settings:defaultSettings(BUILTIN_SITES),employees:[],routes:[],roster:[],rosterMeta:null,recentEmp:{},history:[],audit:[],drafts:{mileage:blankMileage(),expense:blankExpense()}};
const S=()=>data.settings,M=()=>data.drafts.mileage,X=()=>data.drafts.expense;
const ATT=new Map(); // attachment id -> {name,type,bytes} (this session)
// ---- storage: app folder via File System Access, mirror in localStorage ----
let dir=null;
const idb=(mode,fn)=>new Promise((res,rej)=>{const r=indexedDB.open("expense-builder",1);r.onupgradeneeded=()=>r.result.createObjectStore("h");r.onsuccess=()=>{const tx=r.result.transaction("h",mode),q=fn(tx.objectStore("h"));tx.oncomplete=()=>res(q&&q.result);tx.onerror=()=>rej(tx.error)};r.onerror=()=>rej(r.error)});
async function perm(h,ask){if(!h.queryPermission)return true;if(await h.queryPermission({mode:"readwrite"})==="granted")return true;return!!ask&&await h.requestPermission({mode:"readwrite"})==="granted"}
async function subdir(path,create=true,root=dir){let d=root;for(const p of path.split("/").filter(Boolean))d=await d.getDirectoryHandle(p,{create});return d}
async function writeFile(path,blob,root=dir){const parts=path.split("/"),name=parts.pop(),d=await subdir(parts.join("/"),true,root),w=await (await d.getFileHandle(name,{create:true})).createWritable();await w.write(blob);await w.close()}
async function readFile(path,root=dir){const parts=path.split("/"),name=parts.pop(),d=await subdir(parts.join("/"),false,root);return(await d.getFileHandle(name)).getFile()}
async function pickFolder(){try{const d=window.__testPickDir?await window.__testPickDir():await showDirectoryPicker({id:"expense-builder",mode:"readwrite"});await useFolder(d,true)}
 catch(e){if(e.name!=="AbortError")alert(e.message)}}
// v1.3.0: two folders. App folder (dir): History/, backups/. Data folder (ddir): expense-builder-data.json at its root, plus Receipts/.
// With no data folder, the data file and Receipts/ stay in the app folder as in v1.2.1 (data file in app folder's Data/).
let ddir=null;
const recRoot=()=>ddir||dir;
async function readJsonAt(root,path){if(!root)return{present:false};let t;try{t=await (await readFile(path,root)).text()}catch(e){return{present:false}}
 try{const o=JSON.parse(t);return{present:true,obj:o&&o.schema?o:null}}catch(e){return{present:true,obj:null}}}
// load order: data folder root -> data folder's Data/ -> app folder's Data/ -> app folder root (older layouts). Fallback files are never deleted or changed.
async function findDataFile(){const c=[[ddir,DATA_FILE,"the data folder"],[ddir,DATA_PATH,"the data folder's Data/ subfolder"],[dir,DATA_PATH,"the app folder's Data/ subfolder"],[dir,DATA_FILE,"the app folder root"]];
 for(const [root,path,label] of c){if(!root)continue;const r=await readJsonAt(root,path);if(r.present&&r.obj)return{obj:r.obj,label,primary:root===(ddir||dir)&&path===(ddir?DATA_FILE:DATA_PATH)}}
 return null}
async function useFolder(d,fresh){dir=d;try{await idb("readwrite",s=>s.put(d,"dir"))}catch(e){}
 await connectFolders("app",d.name,fresh)}
async function useDataFolder(d,fresh){ddir=d;try{await idb("readwrite",s=>s.put(d,"ddir"))}catch(e){}
 await connectFolders("data",d.name,fresh)}
async function connectFolders(kind,name,fresh){const f=await findDataFile();let note="";
 if(f){if(fresh&&hasLocalWork()&&!confirm("This folder already has a data file. Load it? (OK = use the folder's data; Cancel = keep what's on screen and save it to the folder)")){}else data=migrate(f.obj);
  if(!f.primary)note=` (loaded data file from ${f.label}; now saved in ${ddir?"the data folder":"the app folder's Data/ subfolder"})`}
 if(dir)for(const p of (ddir?["History","backups"]:["Data","Receipts","History","backups"]))await subdir(p);
 if(ddir)try{await subdir("Receipts",true,ddir)}catch(e){}
 audit("folder",`Connected ${kind} folder ${name}${note}`);if(dir||ddir)await save();renderAll();updateSetup()}
function hasLocalWork(){return data.employees.length||data.history.length||M().rows.some(r=>r.date||r.start)||X().items.some(i=>i.desc)}
// v1.4.0: signatures are one-time. Drop any signature image/path older versions saved (settings, profiles, drafts, history snapshots).
const SIG_KEYS=["sigImg","sigPath","signature","sigData","signatureImg","signatureImage"];
function scrubSig(o){if(!o||typeof o!=="object")return;if(Array.isArray(o)){o.forEach(scrubSig);return}for(const k of Object.keys(o)){if(SIG_KEYS.includes(k))delete o[k];else scrubSig(o[k])}}
function migrate(d){const def=defaultSettings(BUILTIN_SITES),raw=d.settings||{};d.settings={...def,...raw,...migrateRates(raw)};d.settings.places=ensureBuiltinPlaces(d.settings.places,BUILTIN_SITES);if(d.settings.expenseLine==="employee")d.settings.expenseLine="manager";scrubSig(d);d.employees??=[];d.routes??=[];d.roster??=[];d.rosterMeta??=null;d.recentEmp??={};d.history??=[];d.audit??=[];d.drafts??={};d.drafts.mileage={...blankMileage(),...(d.drafts.mileage||{})};d.drafts.mileage.atts??=[];if(!Array.isArray(d.drafts.mileage.rows)||!d.drafts.mileage.rows.length)d.drafts.mileage.rows=[newRow()];d.drafts.expense={...blankExpense(),...(d.drafts.expense||{})};d.drafts.expense.atts??=[];if(!Array.isArray(d.drafts.expense.items)||!d.drafts.expense.items.length)d.drafts.expense.items=[newItem()];d.drafts.expense.items.forEach(it=>it.atts??=[]);if(d.drafts.expense.line==="employee")d.drafts.expense.line="manager";
 if(!d.routes.length&&d.history.length){const rebuilt=rebuildRoutesFromHistory(d.history,d.routes);if(rebuilt.length){d.routes.push(...rebuilt);d.audit.push({at:new Date().toISOString(),action:"route",detail:`Auto-rebuilt ${rebuilt.length} route(s) from history`})}}
 return d}
let saveT=null,lastBk=0;
function saveSoon(){clearTimeout(saveT);saveT=setTimeout(()=>save(),600)}
async function save(noBk){scrubSig(data);data.savedAt=new Date().toISOString();const txt=JSON.stringify(data,null,1);try{localStorage["expense-builder-data"]=txt}catch(e){}
 if(!dir&&!ddir)return;try{if(ddir)await writeFile(DATA_FILE,new Blob([txt],{type:"application/json"}),ddir);else await writeFile(DATA_PATH,new Blob([txt],{type:"application/json"}));
  if(!noBk&&Date.now()-lastBk>10*60e3){lastBk=Date.now();await backup(txt)}}catch(e){status("Couldn't save to folder: "+e.message)}}
async function backup(txt){if(!dir)return;await writeFile(`backups/${DATA_FILE.replace(".json","")}_${stamp()}.json`,new Blob([txt||JSON.stringify(data,null,1)]));
 const d=await subdir("backups"),names=[];for await(const[n]of d.entries())if(n.endsWith(".json"))names.push(n);names.sort();for(const n of names.slice(0,Math.max(0,names.length-40)))await d.removeEntry(n);listBackups()}
async function listBackups(){if(!dir){$("#bkList").textContent="Backups are written to the backups/ folder once an app folder is connected (every 10 minutes while you work, kept: last 40).";return}
 const d=await subdir("backups"),n=[];for await(const[k]of d.entries())n.push(k);n.sort().reverse();$("#bkList").innerHTML=`${n.length} backup file(s) in backups/. Newest: ${esc(n.slice(0,3).join(", "))}`}
function audit(action,detail){data.audit.push({at:new Date().toISOString(),action,detail});if(data.audit.length>500)data.audit.splice(0,data.audit.length-500)}
function status(t){$("#folderSt").textContent=t}
async function boot(){try{const l=localStorage["expense-builder-data"];if(l)data=migrate(JSON.parse(l))}catch(e){}
 try{const h=await idb("readonly",s=>s.get("dir")),dh=await idb("readonly",s=>s.get("ddir"));
  if(h){if(await perm(h,false))dir=h;else window._pending=h}
  if(dh){if(await perm(dh,false))ddir=dh;else window._pendingData=dh}
  if(dir||ddir)await connectFolders(dir?"app":"data",(dir||ddir).name,false)}catch(e){}
 renderAll();updateSetup()}
// One Reconnect click asks Edge for both remembered folders (both permission requests start inside the same click).
async function reconnect(){const jobs=[];if(window._pending)jobs.push(perm(window._pending,true));if(window._pendingData)jobs.push(perm(window._pendingData,true));
 const r=await Promise.all(jobs);let i=0,got=false;
 if(window._pending){if(r[i++]){dir=window._pending;window._pending=null;got=true}}
 if(window._pendingData){if(r[i++]){ddir=window._pendingData;window._pendingData=null;got=true}}
 if(got)await connectFolders(dir?"app":"data",(dir||ddir).name,false);
 updateSetup()}
async function pickDataFolder(){try{const d=window.__testPickDataDir?await window.__testPickDataDir():await showDirectoryPicker({id:"expense-builder-data",mode:"readwrite"});await useDataFolder(d,true)}
 catch(e){if(e.name!=="AbortError")alert(e.message)}}
function updateSetup(){const pa=!!window._pending,pd=!!window._pendingData,pend=[pa&&`app folder “${window._pending.name}”`,pd&&`data folder “${window._pendingData.name}”`].filter(Boolean);
 const msg=$("#setupMsg"),b1=$("#bFolder2"),b2=$("#bDataFolder2");
 $("#setup").hidden=!!(dir&&ddir)&&!pend.length;
 if(pend.length){msg.textContent=`Click Reconnect to reconnect your ${pend.join(" and ")} (Edge asks once per session${pend.length>1?", one click for both":""}).${!ddir&&!pd?" Then pick the data folder (…\\Expense and Mileage Tool\\Data).":""}${!dir&&!pa?" Then pick the app folder (…\\Expense and Mileage Tool).":""}`;
  if(pa||!dir){b1.hidden=false;b1.textContent="Reconnect"}else b1.hidden=true;
  if(pd&&pa)b2.hidden=true;else if(pd){b2.hidden=false;b2.textContent="Reconnect"}else if(!ddir){b2.hidden=false;b2.textContent="Pick data folder"}else b2.hidden=true;
  return}
 b1.hidden=false;b2.hidden=false;b1.textContent=dir?"Change app folder":"Pick app folder";b2.textContent=ddir?"Change data folder":"Pick data folder";
 if(!dir&&!ddir)msg.textContent="Pick two folders (OneDrive is fine): the app folder (…\\Expense and Mileage Tool: the app, History/ and backups/) and the data folder (…\\Expense and Mileage Tool\\Data: the data file and Receipts/).";
 else if(!ddir){msg.textContent="Now pick the data folder (…\\Expense and Mileage Tool\\Data). The data file and Receipts/ go there. Until you do, they stay in the app folder as before.";b1.hidden=true}
 else if(!dir){msg.textContent="Now pick the app folder (…\\Expense and Mileage Tool). History/ and backups/ go there.";b2.hidden=true}}
// ---- places / distances ----
function placeNames(){const s=new Set(S().places.map(p=>p.name));for(const r of data.routes||[]){if(r.start)s.add(r.start);if(r.end)s.add(r.end)}return[...s]}
function miles(a,b){return lookupMiles(a,b,BUILTIN_DIST,S().dist,data.routes)}
// ---- attachments ----
async function addFiles(files,list,owner){for(const f of files){const id=uid(),orig=new Uint8Array(await f.arrayBuffer()),rec={id,name:f.name,type:f.type||guessType(f.name),size:f.size,path:null};let blob=f,bytes=orig;
 const base=`Receipts/${todayCT().slice(0,7)}/${safeName(owner||"unknown")}/${id}_`,clean=n=>n.replace(/[\\/:*?"<>|]/g,"_");
 if(isHeic(f.name,f.type,orig)){$("#busy").hidden=false;$("#busy").textContent="Converting iPhone photo (HEIC)…";try{const j=await heicToJpeg(orig,f.name);blob=j.blob;bytes=new Uint8Array(await j.blob.arrayBuffer());
   rec.origName=f.name;rec.name=f.name.replace(/\.(heic|heif)$/i,"")+".jpg";rec.type="image/jpeg";rec.size=blob.size;rec.converted=j.how}
  catch(e){alert(`Couldn't convert “${f.name}”: ${e.message}`);continue}finally{$("#busy").hidden=true;$("#busy").textContent="Working…"}}
 ATT.set(id,{name:rec.name,type:rec.type,bytes});
 if(recRoot()){try{rec.path=base+clean(rec.name);await writeFile(rec.path,blob,recRoot());if(rec.origName){rec.origPath=base+clean(rec.origName);await writeFile(rec.origPath,f,recRoot())}}catch(e){rec.path=null;alert("Couldn't copy receipt to the folder: "+e.message)}}list.push(rec)}saveSoon()}
// HEIC/HEIF (iPhone photos): Edge/Chrome can't open these even when Windows Photos can (the browser doesn't use the Windows HEIF/HEVC extensions),
// so try the browser first (works in Safari), otherwise decode with the bundled libheif (WebAssembly, offline). libheif applies the irot/imir orientation.
const HEIF_BRANDS=["heic","heix","hevc","hevx","heim","heis","mif1","msf1","mif2"];
function isHeic(name,type,b){if(/\.(heic|heif)$/i.test(name||"")||/image\/hei[cf]/i.test(type||""))return true;if(b&&b.length>12){const t=String.fromCharCode(...b.subarray(4,8)),br=String.fromCharCode(...b.subarray(8,12));return t==="ftyp"&&HEIF_BRANDS.includes(br)}return false}
let heifMod=null;
function heif(){return heifMod??=new Promise((res,rej)=>{try{let m;m=libheif({onRuntimeInitialized:()=>setTimeout(()=>res(m))})}catch(e){heifMod=null;rej(e)}})}
async function canvasJpeg(src,w,h){const sc=Math.min(1,3200/Math.max(w,h)),c=document.createElement("canvas");c.width=Math.round(w*sc);c.height=Math.round(h*sc);const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(src,0,0,c.width,c.height);
 return{blob:await new Promise(r=>c.toBlob(r,"image/jpeg",0.88)),width:c.width,height:c.height}}
async function heicToJpeg(bytes,name){if(!window.__noNativeHeic)try{const bmp=await createImageBitmap(new Blob([bytes],{type:"image/heic"}));const r=await canvasJpeg(bmp,bmp.width,bmp.height);return{...r,how:"browser"}}catch(e){}
 const m=await heif(),dec=new m.HeifDecoder(),imgs=dec.decode(bytes);if(!imgs||!imgs.length)throw Error("it isn't a readable HEIC/HEIF picture");
 try{const img=imgs.find(i=>{try{return m.heif_image_handle_is_primary_image(i.handle)}catch(e){return false}})||imgs[0],w=img.get_width(),h=img.get_height(),c=document.createElement("canvas");c.width=w;c.height=h;const g=c.getContext("2d"),id=g.createImageData(w,h);
  await new Promise((res,rej)=>img.display(id,d=>d?res():rej(Error("HEIC decoding failed"))));g.putImageData(id,0,0);const r=await canvasJpeg(c,w,h);return{...r,how:"built-in decoder"}}
 finally{try{imgs.forEach(i=>i.free&&i.free());m.heif_context_free(dec.decoder);dec.decoder=null}catch(e){}}}
// JPEG EXIF orientation (1-8); phone JPEGs are often stored sideways
function jpegOrientation(b){if(b[0]!==0xFF||b[1]!==0xD8)return 1;let p=2;while(p+4<b.length){if(b[p]!==0xFF)return 1;const mk=b[p+1],len=(b[p+2]<<8)|b[p+3];
 if(mk===0xE1&&String.fromCharCode(...b.subarray(p+4,p+8))==="Exif"){const t=p+10,le=b[t]===0x49,u16=o=>le?b[o]|(b[o+1]<<8):(b[o]<<8)|b[o+1],u32=o=>le?(b[o]|(b[o+1]<<8)|(b[o+2]<<16))+b[o+3]*16777216:b[o]*16777216+((b[o+1]<<16)|(b[o+2]<<8)|b[o+3]);
  const ifd=t+u32(t+4),n=u16(ifd);for(let i=0;i<n;i++){const e=ifd+2+i*12;if(u16(e)===0x0112)return u16(e+8)}return 1}if(mk===0xDA)return 1;p+=2+len}return 1}

const guessType=n=>/\.pdf$/i.test(n)?"application/pdf":/\.png$/i.test(n)?"image/png":/\.jpe?g$/i.test(n)?"image/jpeg":"";
async function attBytes(a){if(ATT.has(a.id))return ATT.get(a.id).bytes;if(a.path)for(const r of [ddir,dir]){if(!r)continue;try{const b=new Uint8Array(await (await readFile(a.path,r)).arrayBuffer());ATT.set(a.id,{name:a.name,type:a.type,bytes:b});return b}catch(e){}}
 throw Error(`Receipt “${a.name}” isn't available. ${dir?"It's missing from the Receipts folder.":"Connect the app folder (receipts are only kept for this session without it) or attach it again."}`)}
const attChip=(a,where)=>`<span class="att">${/pdf/.test(a.type)?"📄":"🖼"} ${esc(a.name)}${a.origName?` <i class="mut">(from ${esc(a.origName)})</i>`:""}${a.path?"":' <i class="mut">(not saved)</i>'}<button title="Remove" data-rmatt="${a.id}" data-where="${where}">✕</button></span>`;
// ---- render ----
function renderAll(){$("#ver").textContent=`Expense & Mileage Builder v${APP_VERSION} · built ${APP_BUILD} · ${dir?"app folder: "+dir.name:"no app folder"} · ${ddir?"data folder: "+ddir.name:"no data folder"}${!dir&&!ddir?" (saving in this browser only)":""}`;
 status((dir?"App folder: "+dir.name:"No app folder")+" · "+(ddir?"Data folder: "+ddir.name:"No data folder"));$("#bFolder").textContent=dir?"Change app folder":"Pick app folder";if($("#bDataFolder"))$("#bDataFolder").textContent=ddir?"Change data folder":"Pick data folder";updateSetup();
 $("#places").innerHTML=placeNames().map(n=>`<option value="${esc(n)}">`).join("");
 const deptOpts=`<option value=""></option>`+S().departments.map(d=>`<option>${esc(d.name)}</option>`).join("");$("#mDept").innerHTML=deptOpts;$("#pDept").innerHTML=deptOpts;
 const sortedEmps=sortEmployeesRecentFirst(data.employees,data.recentEmp);const empOpts=`<option value="">— pick or type below —</option>`+sortedEmps.map(e=>`<option value="${e.id}">${esc(e.name)}${data.recentEmp[(e.name||"").toLowerCase()]?" ★":""}</option>`).join("");$("#mEmpSel").innerHTML=empOpts;$("#eEmpSel").innerHTML=empOpts;
 $("#mRouteSel").innerHTML=data.routes.length?data.routes.map(r=>`<option value="${r.id}">${esc(r.name||r.start+" → "+r.end)}</option>`).join(""):"<option value=''>(add routes on Employees & routes)</option>";
 renderMileage();renderExpense();renderPeople();renderHistory();renderParams();renderHelp()}
function renderMileage(){const f=M();if(f.sign==null)f.sign=S().mileageSign;$("#mName").value=f.name;$("#mDept").value=f.dept;$("#mCode").value=f.code;$("#mNotes").value=f.notes;$("#mSign").checked=f.sign;$("#mSignDate").value=f.signDate||todayCT();
 showSigNotes();
 $("#mTbl tbody").innerHTML=f.rows.map((r,i)=>`<tr data-i="${i}"><td>${i+1}</td><td><input type="date" id="m-date-${i}" data-k="date" value="${esc(r.date)}"></td><td><div class="combo"><input list="places" id="m-start-${i}" data-k="start" autocomplete="off" value="${esc(r.start)}"><button type="button" class="dd noprint" data-dd="m-start-${i}" title="Pick a site or place" tabindex="-1">▾</button></div></td><td><div class="combo"><input list="places" id="m-end-${i}" data-k="end" autocomplete="off" value="${esc(r.end)}"><button type="button" class="dd noprint" data-dd="m-end-${i}" title="Pick a site or place" tabindex="-1">▾</button></div></td>
 <td><input id="m-miles-${i}" data-k="miles" class="num" inputmode="decimal" value="${esc(r.miles)}"></td><td class="num mut" id="m-rate-${i}">${rateCell(r)}</td><td>${srcTag(r)}</td><td><input id="m-purp-${i}" data-k="purpose" value="${esc(r.purpose)}"></td>
 <td class="noprint"><button data-a="ret" title="Add the return trip (End → Start) on the same date">↩ Return</button><button data-a="del" class="x" title="Delete row">✕</button></td></tr>`).join("");
 $("#mAtts").innerHTML=f.atts.map(a=>attChip(a,"m")).join("");mTotals()}
function srcTag(r){if(!r.start||!r.end)return"";const l=miles(r.start,r.end);if(r.src==="manual")return`<span class="tag t-man" title="${l?"Table says "+l.miles:"Not in table"}">manual</span>`;return l?`<span class="tag t-auto">${l.src==="override"?"your table":l.src==="route"?"saved route":"table"}</span>`:`<span class="tag t-unk">not in table</span>`}
function rateCell(r){if(!r.date)return"—" ;const rate=rateForDate(r.date,S().rates);return rate==null?"—":"$"+rate}
function rateBreakHtml(t){if(!t.miles)return"";return t.breakdown.map(g=>`${g.miles.toFixed(2)} mi × $${g.rate} = ${money(g.dollars)}`).join(t.mixed?" · ":"")}
function mTotals(){const t=mileageTotals(M().rows,S().rates);$("#mTotMi").textContent=t.miles.toFixed(2);$("#mTotD").textContent=money(t.dollars);
 $("#mRate").textContent=t.mixed?"Mixed":"$"+(t.breakdown[0]?t.breakdown[0].rate:currentRate(S().rates));$("#mRateBreak").textContent=rateBreakHtml(t);showVal("m")}
function showVal(k){const v=k==="m"?validateMileage(M(),S(),todayCT()):validateExpense(X(),S(),todayCT());$$(`#v-${k==="m"?"mileage":"expense"} .bad`).forEach(e=>e.classList.remove("bad"));for(const id of v.bad){const e=document.getElementById(id);if(e)e.classList.add("bad")}
 $(`#${k}Val`).innerHTML=(v.errors.length?`<div class="e"><b>Fix before saving:</b><ul>${v.errors.map(x=>`<li>${esc(x)}</li>`).join("")}</ul></div>`:'<div style="color:#166534">✓ Ready to save.</div>')+(v.warnings.length?`<div class="w"><b>Check:</b><ul>${v.warnings.map(x=>`<li>${esc(x)}</li>`).join("")}</ul></div>`:"");return v}
function renderExpense(){const f=X();if(f.line==null||f.line==="employee")f.line=S().expenseLine==="employee"?"manager":S().expenseLine;$("#eName").value=f.name;$("#eDesc").value=f.desc;$("#eLine").value=f.line;$("#eSignDate").value=f.signDate||todayCT();showSigNotes();
 $("#eTbl tbody").innerHTML=f.items.map((it,i)=>`<tr data-i="${i}"><td>${i+1}</td><td><input type="date" id="e-date-${i}" data-k="date" value="${esc(it.date)}"></td><td><input id="e-desc-${i}" data-k="desc" value="${esc(it.desc)}"></td><td><input id="e-amt-${i}" data-k="amount" class="num" inputmode="decimal" value="${esc(it.amount)}"></td>
 <td>${it.atts.map(a=>attChip(a,"i"+i)).join("")}<label class="noprint" style="display:inline"><input type="file" data-k="file" multiple accept="image/*,application/pdf" style="width:180px"></label></td><td class="noprint"><button data-a="del" class="x" title="Delete line">✕</button></td></tr>`).join("");
 $("#eAtts").innerHTML=f.atts.map(a=>attChip(a,"e")).join("");eTotals()}
function eTotals(){const t=expenseTotals(X().items),d=Object.keys(t.byDate).sort();$("#eTot").textContent=money(t.total);$("#eCnt").textContent=X().items.filter(i=>num(i.amount)>0).length;$("#eDates").textContent=d.length;
 $("#eByDate").textContent=d.length?"By date: "+d.map(k=>`${mdy(k)} ${money(t.byDate[k])}`).join(" · ")+(paginateExpense(X().items).length>1?` · prints on ${paginateExpense(X().items).length} pages`:""):"";showVal("e")}
function renderPeople(){const sorted=sortEmployeesRecentFirst(data.employees,data.recentEmp);
 $("#empT tbody").innerHTML=sorted.map(e=>`<tr><td>${esc(e.name)}${data.recentEmp[(e.name||"").toLowerCase()]?' <span class="bdg bdg-rec">Recent</span>':""}</td><td>${esc(e.dept||"")}</td><td class="mut">${esc(e.empId||"")}</td><td><button data-delemp="${e.id}" class="x">Delete</button></td></tr>`).join("")||"<tr><td colspan=4 class=mut>No saved employees yet.</td></tr>";
 $("#pRosterInfo").textContent=data.roster.length?`Loaded ${data.roster.length} employee(s)${data.rosterMeta?" from "+data.rosterMeta.fileName+" ("+ctTime(data.rosterMeta.loadedAt)+")":""}.`: "No Workday roster imported yet.";
 $("#rtT tbody").innerHTML=data.routes.map(r=>{const l=miles(r.start,r.end);const mi=r.miles!=null&&r.miles!==""?r.miles:(l?l.miles:"—");return`<tr><td>${esc(r.name)}</td><td>${esc(r.start)}</td><td>${esc(r.end)}</td><td>${esc(mi)}</td><td>${esc(r.purpose)}</td><td><button data-delrt="${r.id}" class="x">Delete</button></td></tr>`}).join("")||"<tr><td colspan=6 class=mut>No common routes yet.</td></tr>"}
async function renderHistory(){$("#hT tbody").innerHTML=[...data.history].reverse().map(h=>`<tr><td>${esc(ctTime(h.at))}</td><td>${h.type==="mileage"?"Mileage":"Expense"}</td><td>${esc(h.employee)}</td><td>${esc(h.dates)}</td><td class="num">${money(h.total)}${h.miles!=null?`<br><span class=mut>${h.miles.toFixed(2)} mi</span>`:""}</td><td class="mut">${esc(h.file||"(downloaded only)")}</td>
 <td><button data-hopen="${h.id}" ${h.file&&dir?"":"disabled"}>Open</button> <button data-hload="${h.id}">Copy into form</button></td></tr>`).join("")||"<tr><td colspan=7 class=mut>Nothing saved yet.</td></tr>";
 $("#auditL").innerHTML=data.audit.slice(-40).reverse().map(a=>`${esc(ctTime(a.at))}: ${esc(a.action)} – ${esc(a.detail)}`).join("<br>")||"No changes yet."}
function renderParams(){const s=S();renderRateTable();$("#sMaxMi").value=s.maxMilesRow;$("#sMaxAmt").value=s.maxAmount;$("#sOld").value=s.oldDays;$("#sOrg").value=s.orgName||"";$("#sSigner").value=s.signer;$("#sTitle").value=s.title;$("#sELine").value=s.expenseLine;$("#sMSign").checked=s.mileageSign;$("#sDateNoSig").checked=s.dateNoSig!==false;
 $("#dT tbody").innerHTML=s.departments.map((d,i)=>`<tr><td>${esc(d.name)}</td><td><input data-dcode="${i}" value="${esc(d.code)}" size="8"></td><td><button data-ddel="${i}" class="x">Delete</button></td></tr>`).join("");
 $("#plT tbody").innerHTML=s.places.map((p,i)=>`<tr><td>${esc(p.name)}</td><td>${p.kind==="site"?"Site":"Custom"}</td><td class="mut">${esc(p.addr||"")}</td><td><button data-pldel="${i}" class="x">Delete</button></td></tr>`).join("");
 $("#ovT tbody").innerHTML=Object.entries(s.dist).map(([k,v])=>`<tr><td>${esc(k.replace("|"," ↔ "))}</td><td class="num">${v.miles}</td><td class="num">${BUILTIN_DIST[k]??"—"}</td><td class="mut">${esc(v.note||"")}</td><td><button data-ovdel="${esc(k)}" class="x">Delete</button></td></tr>`).join("")||"<tr><td colspan=5 class=mut>None yet.</td></tr>";
 btFilter();listBackups()}
function btFilter(){const q=($("#btSearch").value||"").toLowerCase();$("#btT tbody").innerHTML=Object.entries(BUILTIN_DIST).filter(([k])=>k.toLowerCase().includes(q)).map(([k,v])=>`<tr><td>${esc(k.replace("|"," ↔ "))}</td><td class="num">${v}</td></tr>`).join("")}
// ---- events: mileage ----
$("#topnav").onclick=e=>{const v=e.target.dataset.v;if(!v)return;$$("#topnav button").forEach(b=>b.classList.toggle("cur",b===e.target));$$("main>section").forEach(s=>s.hidden=s.id!=="v-"+v);if(v==="history")renderHistory();if(SIG&&v!==SIGFOR)clearSig()};
document.addEventListener("click",e=>{const h=e.target.dataset&&e.target.dataset.help;if(h){e.preventDefault();$('#topnav button[data-v="help"]').click();const t=document.getElementById(h);if(t)t.scrollIntoView()}});
for(const b of["#bFolder","#bFolder2"])$(b).onclick=()=>(window._pending||window._pendingData)?reconnect():pickFolder();
for(const b of["#bDataFolder","#bDataFolder2"])if($(b))$(b).onclick=()=>(window._pending||window._pendingData)?reconnect():pickDataFolder();
function touchRecentEmp(name){const k=(name||"").trim().toLowerCase();if(!k)return;const now=new Date().toISOString();data.recentEmp[k]=now;const ex=data.employees.find(e=>(e.name||"").trim().toLowerCase()===k);if(ex)ex.lastUsedAt=now}
function saveEmployeeProfile({name,dept,empId,title,site,msgEl}){name=(name||"").trim();if(!name)return alert("Type the employee name first.");
 let ex=data.employees.find(e=>(empId&&e.empId&&e.empId===empId)||(e.name||"").trim().toLowerCase()===name.toLowerCase());
 if(ex){ex.name=name;if(dept)ex.dept=dept;if(empId)ex.empId=empId;if(title)ex.title=title;if(site)ex.site=site}
 else{ex={id:uid(),name,dept:dept||"",empId:empId||"",title:title||"",site:site||""};data.employees.push(ex)}
 touchRecentEmp(name);audit("employee","Saved profile "+name);save();renderAll();
 if(msgEl){msgEl.textContent="Saved ✓";setTimeout(()=>{if(msgEl.textContent==="Saved ✓")msgEl.textContent=""},2500)}return ex}
const fillEmp=(selId,f,dept)=>{const e=data.employees.find(x=>x.id===$(selId).value);if(!e)return;f.name=e.name;if(dept){f.dept=e.dept||"";f.code=deptCode(e.dept||"")}touchRecentEmp(e.name)};
const deptCode=n=>(S().departments.find(d=>d.name===n)||{}).code||"";
$("#mEmpSel").onchange=()=>{fillEmp("#mEmpSel",M(),1);renderMileage();saveSoon()};
$("#mName").oninput=e=>{M().name=e.target.value;showVal("m");saveSoon()};
$("#mDept").onchange=e=>{M().dept=e.target.value;M().code=deptCode(e.target.value);$("#mCode").value=M().code;showVal("m");saveSoon()};
$("#mCode").oninput=e=>{M().code=e.target.value;saveSoon()};$("#mNotes").oninput=e=>{M().notes=e.target.value;saveSoon()};
$("#mSign").onchange=e=>{M().sign=e.target.checked;saveSoon()};$("#mSignDate").onchange=e=>{M().signDate=e.target.value;saveSoon()};
$("#mSaveEmp").onclick=()=>{const f=M();const saved=saveEmployeeProfile({name:f.name,dept:f.dept,msgEl:$("#mSaveMsg")});if(saved)$("#mEmpSel").value=saved.id};
function autoMiles(r){const l=miles(r.start,r.end);if(l&&r.src!=="manual"){r.miles=String(l.miles);r.src="table"}else if(!l&&r.src!=="manual"){r.miles="";r.src=""}}
$("#mTbl").addEventListener("change",e=>{const tr=e.target.closest("tr"),k=e.target.dataset.k;if(!tr||!k)return;const r=M().rows[+tr.dataset.i];
 if(k==="miles"){r.miles=e.target.value.trim();const l=miles(r.start,r.end);r.src=r.miles===""?"":(l&&+r.miles===l.miles?"table":"manual");if(r.miles==="")autoMiles(r)}else{r[k]=e.target.value;if(k==="start"||k==="end")autoMiles(r)}refreshRow(+tr.dataset.i);saveSoon()});
function refreshRow(i){const r=M().rows[i],tr=$(`#mTbl tr[data-i="${i}"]`);if(!tr)return renderMileage();const mi=$(`#m-miles-${i}`);if(document.activeElement!==mi)mi.value=r.miles;tr.children[5].textContent=rateCell(r);tr.children[6].innerHTML=srcTag(r);mTotals()}
$("#mTbl").addEventListener("input",e=>{const tr=e.target.closest("tr"),k=e.target.dataset.k;if(!tr||!k||k==="miles")return;const i=+tr.dataset.i,r=M().rows[i];r[k]=e.target.value;if(k==="start"||k==="end"){if(miles(r.start,r.end)){autoMiles(r);refreshRow(i)}else showVal("m")}saveSoon()});
$("#mTbl").addEventListener("click",e=>{const a=e.target.dataset.a,tr=e.target.closest("tr");if(!a||!tr)return;const i=+tr.dataset.i,rows=M().rows;
 if(a==="del"){rows.splice(i,1);if(!rows.length)rows.push(newRow())}if(a==="ret"){const r=rows[i];const n={...newRow(),date:r.date,start:r.end,end:r.start,purpose:r.purpose};autoMiles(n);if(r.src==="manual"&&!n.miles){n.miles=r.miles;n.src="manual"}rows.splice(i+1,0,n)}renderMileage();saveSoon()});
$("#mAdd").onclick=()=>{const rows=M().rows,last=rows[rows.length-1];rows.push({...newRow(),date:last?last.date:""});renderMileage();saveSoon()};
function addRoute(rt){const r=data.routes.find(x=>x.id===$("#mRouteSel").value);if(!r)return;const rows=M().rows;let i=rows.findIndex(x=>!(x.start||x.end||x.miles));if(i<0){rows.push(newRow());i=rows.length-1}
 const lastDate=[...rows].reverse().find(x=>x.date)?.date||"";Object.assign(rows[i],{date:rows[i].date||lastDate,start:r.start,end:r.end,purpose:r.purpose||"",src:""});autoMiles(rows[i]);if(!rows[i].miles&&r.miles){rows[i].miles=String(r.miles);rows[i].src="manual"}
 if(rt){const n={...newRow(),date:rows[i].date,start:r.end,end:r.start,purpose:r.purpose||""};autoMiles(n);rows.splice(i+1,0,n)}renderMileage();saveSoon()}
$("#mRouteAdd").onclick=()=>addRoute(false);$("#mRouteAddRT").onclick=()=>addRoute(true);
$("#mRecalc").onclick=()=>{let n=0;for(const r of M().rows){const l=miles(r.start,r.end);if(l){if(r.src==="manual"&&+r.miles!==l.miles&&!confirm(`Row ${M().rows.indexOf(r)+1}: replace your ${r.miles} miles with the table's ${l.miles}?`))continue;r.miles=String(l.miles);r.src="table";n++}}renderMileage();saveSoon();$("#mOut").textContent=`Filled ${n} row(s) from the table.`};
$("#mFiles").onchange=async e=>{await addFiles(e.target.files,M().atts,M().name);e.target.value="";renderMileage()};
document.addEventListener("click",e=>{const id=e.target.dataset&&e.target.dataset.rmatt;if(!id)return;const w=e.target.dataset.where;const list=w==="m"?M().atts:w==="e"?X().atts:X().items[+w.slice(1)].atts;list.splice(list.findIndex(a=>a.id===id),1);w==="m"?renderMileage():renderExpense();saveSoon()});
$("#mClear").onclick=()=>{if(!confirm("Start a new mileage form? (Saved PDFs stay in History.)"))return;data.drafts.mileage=blankMileage();if(SIGFOR==="mileage")clearSig();renderMileage();save()};
// ---- events: expense ----
$("#eEmpSel").onchange=()=>{fillEmp("#eEmpSel",X(),0);renderAll();saveSoon()};
$("#eSaveEmp").onclick=()=>{const f=X();const saved=saveEmployeeProfile({name:f.name,msgEl:$("#eSaveMsg")});if(saved)$("#eEmpSel").value=saved.id};
$("#eName").oninput=e=>{X().name=e.target.value;showVal("e");saveSoon()};$("#eDesc").oninput=e=>{X().desc=e.target.value;saveSoon()};
$("#eLine").onchange=e=>{X().line=e.target.value;saveSoon()};$("#eSignDate").onchange=e=>{X().signDate=e.target.value;saveSoon()};
$("#eTbl").addEventListener("change",async e=>{const tr=e.target.closest("tr"),k=e.target.dataset.k;if(!tr||!k)return;const it=X().items[+tr.dataset.i];
 if(k==="file"){await addFiles(e.target.files,it.atts,X().name);renderExpense()}else{it[k]=k==="amount"?e.target.value.replace(/[$,\s]/g,""):e.target.value;if(k==="amount"&&num(it.amount)>0)e.target.value=it.amount=(+num(it.amount)).toString();eTotals()}saveSoon()});
$("#eTbl").addEventListener("input",e=>{const tr=e.target.closest("tr"),k=e.target.dataset.k;if(!tr||!k||k==="file")return;X().items[+tr.dataset.i][k]=k==="amount"?e.target.value.replace(/[$,\s]/g,""):e.target.value;eTotals();saveSoon()});
$("#eTbl").addEventListener("click",e=>{if(e.target.dataset.a!=="del")return;const i=+e.target.closest("tr").dataset.i;X().items.splice(i,1);if(!X().items.length)X().items.push(newItem());renderExpense();saveSoon()});
$("#eAdd").onclick=()=>{const it=X().items,l=it[it.length-1];it.push({...newItem(),date:l?l.date:""});renderExpense();saveSoon()};
$("#eFiles").onchange=async e=>{await addFiles(e.target.files,X().atts,X().name);e.target.value="";renderExpense()};
$("#eClear").onclick=()=>{if(!confirm("Start a new expense form? (Saved PDFs stay in History.)"))return;data.drafts.expense=blankExpense();if(SIGFOR==="expense")clearSig();renderExpense();save()};
// ---- events: people / routes ----
$("#pAdd").onclick=()=>{const n=$("#pName").value.trim();if(!n)return;data.employees.push({id:uid(),name:n,dept:$("#pDept").value});audit("employee","Added "+n);$("#pName").value="";save();renderAll()};
$("#rAdd").onclick=()=>{const rm=num($("#rMiles").value);const r={id:uid(),name:$("#rName").value.trim(),start:$("#rStart").value.trim(),end:$("#rEnd").value.trim(),purpose:$("#rPurp").value.trim(),miles:rm>0?r2(rm):""};if(!r.start||!r.end)return alert("Start and End are required.");if(!r.name)r.name=r.start+" → "+r.end;data.routes.push(r);audit("route","Added "+r.name);for(const k of["#rName","#rStart","#rEnd","#rMiles","#rPurp"])$(k).value="";save();renderAll()};
$("#rRebuild").onclick=()=>{const added=rebuildRoutesFromHistory(data.history,data.routes);if(!added.length){$("#rRebuildMsg").textContent="No new routes found in history.";return}data.routes.push(...added);audit("route",`Rebuilt ${added.length} route(s) from history`);save();renderAll();$("#rRebuildMsg").textContent=`Added ${added.length} route(s) from history.`};
document.addEventListener("click",e=>{const d=e.target.dataset||{};
 if(d.delemp&&confirm("Delete this employee profile?")){data.employees=data.employees.filter(x=>x.id!==d.delemp);audit("employee","Deleted a profile");save();renderAll()}
 if(d.delrt&&confirm("Delete this route?")){data.routes=data.routes.filter(x=>x.id!==d.delrt);save();renderAll()}
 if(d.ddel&&confirm("Delete this department?")){audit("settings","Deleted department "+S().departments[+d.ddel].name);S().departments.splice(+d.ddel,1);save();renderAll()}
 if(d.pldel&&confirm("Delete this place from the lists?")){audit("settings","Deleted place "+S().places[+d.pldel].name);S().places.splice(+d.pldel,1);save();renderAll()}
 if(d.ovdel&&confirm("Delete this distance?")){audit("settings","Deleted distance "+d.ovdel);delete S().dist[d.ovdel];save();renderAll()}
 if(d.hopen)openHistory(d.hopen);if(d.hload)loadHistory(d.hload)});
// ---- events: parameters ----
const setS=(k,v,label)=>{if(S()[k]===v)return;audit("settings",`${label}: ${S()[k]} → ${v}`);S()[k]=v;save();renderMileage();renderExpense()};
function renderRateTable(){const rates=normalizeRates(S().rates).length?normalizeRates(S().rates):DEFAULT_RATES();S().rates=rates;S().rate=currentRate(rates);
 $("#rateT tbody").innerHTML=rates.map((r,i)=>`<tr data-ri="${i}"><td><input type="date" data-rk="effective" value="${esc(r.effective)}"></td><td><input type="number" step="0.001" min="0" data-rk="rate" value="${esc(r.rate)}" style="width:110px"></td><td>${rates.length>1?`<button data-ratedel="${i}" class="x">Delete</button>`:""}</td></tr>`).join("")}
function saveRates(rates,label){const list=normalizeRates(rates);if(!list.length)return alert("Enter a rate between 0 and 5, with an effective date.");audit("settings",label||("Mileage rates: "+S().rates.map(r=>r.effective+" $"+r.rate).join(", ")+" → "+list.map(r=>r.effective+" $"+r.rate).join(", ")));S().rates=list;S().rate=currentRate(list);save();renderRateTable();renderMileage()}
$("#sRateAdd").onclick=()=>{const rates=normalizeRates(S().rates).slice();rates.push({effective:todayCT(),rate:currentRate(rates)});saveRates(rates,"Added a mileage rate")};
document.addEventListener("click",e=>{if(e.target.dataset&&e.target.dataset.ratedel!=null){const i=+e.target.dataset.ratedel,rates=normalizeRates(S().rates).slice();if(rates.length<2)return alert("Keep at least one rate.");if(!confirm("Delete this rate?"))return;rates.splice(i,1);saveRates(rates,"Deleted a mileage rate")}});
$("#rateT").addEventListener("change",e=>{const tr=e.target.closest("tr"),k=e.target.dataset.rk;if(!tr||!k)return;const rates=normalizeRates(S().rates).map(r=>({...r})),i=+tr.dataset.ri;if(!rates[i])return;
 if(k==="rate"){const v=+e.target.value;if(!(v>0&&v<5)){alert("Enter a rate like 0.76");e.target.value=rates[i].rate;return}rates[i].rate=v}else rates[i].effective=e.target.value;saveRates(rates)});
$("#sMaxMi").onchange=e=>setS("maxMilesRow",+e.target.value||600,"Max miles/row");$("#sMaxAmt").onchange=e=>setS("maxAmount",+e.target.value||5000,"Max $/line");$("#sOld").onchange=e=>setS("oldDays",+e.target.value||90,"Old-date warning days");
$("#sSigner").onchange=e=>setS("signer",e.target.value,"Signer");$("#sTitle").onchange=e=>setS("title",e.target.value,"Title");$("#sELine").onchange=e=>setS("expenseLine",e.target.value,"Default expense line");$("#sMSign").onchange=e=>setS("mileageSign",e.target.checked,"Sign mileage by default");
$("#sDateNoSig").onchange=e=>setS("dateNoSig",e.target.checked,"Date without signature");
// ---- v1.4.0 signature: one-time only. Picked or drawn on the form, kept in memory for that one document, then cleared. Never saved anywhere. ----
let SIG=null,seSrc=null,SIGFOR=null; // SIGFOR: "mileage" | "expense" (which form the in-memory signature belongs to)
const sigNote=k=>SIG&&SIGFOR===k?"Signature ready for this document only. It is cleared after Finalize.":`<span style="color:#8a5a00">No signature for this document yet, so it will be unsigned.</span> <a href="#" data-help="h-sign">How signing works</a>`;
function clearSig(){SIG=null;SIGFOR=null;for(const id of ["#mSigPrev","#eSigPrev"]){const im=$(id);if(im){im.removeAttribute("src");im.hidden=true}}
 for(const id of ["#mSigFile","#eSigFile"]){const f=$(id);if(f)f.value=""}const ed=$("#sigEd");if(ed)ed.hidden=true;const dw=$("#sigDraw");if(dw)dw.hidden=true;seSrc=null;showSigNotes()}
function showSigNotes(){for(const [id,k] of [["#mSigner","mileage"],["#eSigner","expense"]]){const el=$(id);if(el)el.innerHTML=sigNote(k)}
 for(const [id,k] of [["#mSigPrev","mileage"],["#eSigPrev","expense"]]){const im=$(id);if(!im)continue;if(SIG&&SIGFOR===k){im.src=SIG;im.hidden=false}else{im.removeAttribute("src");im.hidden=true}}}
function seProcess(){const sc=Math.min(1,2000/seSrc.width),c=document.createElement("canvas");c.width=Math.round(seSrc.width*sc);c.height=Math.round(seSrc.height*sc);const g=c.getContext("2d");g.drawImage(seSrc,0,0,c.width,c.height);
 const id=g.getImageData(0,0,c.width,c.height),d=id.data,thr=+$("#seThr").value,white=$("#seWhite").checked,dark=$("#seDark").checked;let x0=c.width,y0=c.height,x1=-1,y1=-1;
 for(let i=0;i<d.length;i+=4){const l=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];if(white){if(l>=thr)d[i+3]=0;else if(l>thr-40)d[i+3]=Math.round(d[i+3]*(thr-l)/40)}
  if(dark&&d[i+3]>0){d[i]*=0.6;d[i+1]*=0.6;d[i+2]*=0.75}
  if(d[i+3]>40&&l<thr){const p=i/4,x=p%c.width,y=(p/c.width)|0;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}}
 g.putImageData(id,0,0);if(!$("#seCrop").checked||x1<0)return c;const pad=Math.round(Math.max(x1-x0,y1-y0)*0.03)+4;x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(c.width-1,x1+pad);y1=Math.min(c.height-1,y1+pad);
 const o=document.createElement("canvas");o.width=x1-x0+1;o.height=y1-y0+1;o.getContext("2d").drawImage(c,x0,y0,o.width,o.height,0,0,o.width,o.height);return o}
function seFinal(){let c=seProcess();if(c.width>1200){const o=document.createElement("canvas");o.width=1200;o.height=Math.round(c.height*1200/c.width);o.getContext("2d").drawImage(c,0,0,o.width,o.height);c=o}return c}
function seDraw(){const c=seFinal(),v=$("#seCanvas");v.width=c.width;v.height=c.height;v.getContext("2d").drawImage(c,0,0);const r=c.width/c.height,tips=[];
 if(c.width<600||c.height<150)tips.push("It's small, so it may look fuzzy. A bigger, sharper photo works better.");if(r<1.8||r>6)tips.push("Most signatures are about 3 times wider than tall. Try Crop to the signature, or crop the photo.");
 $("#seInfo").textContent=`Result: ${c.width} × ${c.height} px. `+(tips.join(" ")||"Looks good.")}
for(const k of["#seWhite","#seThr","#seCrop","#seDark"])$(k).oninput=()=>seSrc&&seDraw();
$("#seCancel").onclick=()=>{$("#sigEd").hidden=true;seSrc=null};
$("#seSave").onclick=()=>{if(!seSrc)return;SIG=seFinal().toDataURL("image/png");SIGFOR=seFor;$("#sigEd").hidden=true;seSrc=null;showSigNotes()};
$("#mSigClear").onclick=$("#eSigClear").onclick=()=>clearSig();
for(const [id,k] of [["#mSigFile","mileage"],["#eSigFile","expense"]])$(id).onchange=async e=>{const f=e.target.files[0];e.target.value="";if(!f)return;try{let blob=f;if(isHeic(f.name,f.type,new Uint8Array(await f.slice(0,32).arrayBuffer())))blob=(await heicToJpeg(new Uint8Array(await f.arrayBuffer()),f.name)).blob;
 seSrc=await createImageBitmap(blob);seFor=k;const ed=$("#sigEd");$("#"+k[0]+"SigHost").appendChild(ed);ed.hidden=false;$("#sigDraw").hidden=true;seDraw()}catch(x){alert("Couldn't read that picture: "+x.message)}};
// draw pad
let seFor=null,dwOn=false,dwLast=null,dwInk=false;
function dwCtx(){const c=$("#dwCanvas");return c.getContext("2d")}
function dwReset(){const c=$("#dwCanvas"),g=dwCtx();g.clearRect(0,0,c.width,c.height);dwInk=false}
for(const [id,k] of [["#mSigDraw","mileage"],["#eSigDraw","expense"]])$(id).onclick=()=>{seFor=k;const dw=$("#sigDraw");$("#"+k[0]+"SigHost").appendChild(dw);dw.hidden=false;$("#sigEd").hidden=true;dwReset()};
{const c=$("#dwCanvas"),pos=e=>{const r=c.getBoundingClientRect();return[(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]};
 c.onpointerdown=e=>{dwOn=true;dwLast=pos(e);c.setPointerCapture(e.pointerId)};
 c.onpointermove=e=>{if(!dwOn)return;const p=pos(e),g=dwCtx();g.strokeStyle="#1a1a1a";g.lineWidth=3;g.lineCap="round";g.lineJoin="round";g.beginPath();g.moveTo(...dwLast);g.lineTo(...p);g.stroke();dwLast=p;dwInk=true};
 c.onpointerup=c.onpointercancel=()=>{dwOn=false}}
$("#dwClear").onclick=()=>dwReset();
$("#dwCancel").onclick=()=>{$("#sigDraw").hidden=true;dwReset()};
$("#dwUse").onclick=async()=>{if(!dwInk)return alert("Draw your signature first.");
 const c=$("#dwCanvas"),g=dwCtx(),d=g.getImageData(0,0,c.width,c.height).data;let x0=c.width,y0=c.height,x1=-1,y1=-1;
 for(let i=3;i<d.length;i+=4)if(d[i]>20){const p=(i-3)/4,x=p%c.width,y=(p/c.width)|0;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
 const pad=6;x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(c.width-1,x1+pad);y1=Math.min(c.height-1,y1+pad);
 const o=document.createElement("canvas");o.width=x1-x0+1;o.height=y1-y0+1;o.getContext("2d").drawImage(c,x0,y0,o.width,o.height,0,0,o.width,o.height);
 SIG=o.toDataURL("image/png");SIGFOR=seFor;$("#sigDraw").hidden=true;dwReset();showSigNotes()};

$("#dAdd").onclick=()=>{const n=$("#dName").value.trim(),c=$("#dCode").value.trim();if(!n)return;S().departments.push({name:n,code:c});audit("settings",`Added department ${n} (${c})`);$("#dName").value=$("#dCode").value="";save();renderAll()};
$("#dT").addEventListener("change",e=>{const i=e.target.dataset.dcode;if(i==null)return;audit("settings",`Code for ${S().departments[i].name}: ${S().departments[i].code} → ${e.target.value}`);S().departments[i].code=e.target.value.trim();save()});
$("#plAdd").onclick=()=>{const n=$("#plName").value.trim();if(!n)return;if(n.includes("|"))return alert("Names can't contain |");if(placeNames().includes(n))return alert("That name already exists.");S().places.push({name:n,kind:$("#plKind").value,addr:$("#plAddr").value.trim()});audit("settings","Added place "+n);$("#plName").value=$("#plAddr").value="";save();renderAll()};
function xLook(){const a=$("#xA").value.trim(),b=$("#xB").value.trim(),l=a&&b?miles(a,b):null;$("#xLook").textContent=a&&b?(l?`Currently ${l.miles} mi (${l.src==="override"?"your table":"built-in"})`:"Not in the table yet"):""}
$("#xA").oninput=$("#xB").oninput=xLook;
$("#xAdd").onclick=()=>{const a=$("#xA").value.trim(),b=$("#xB").value.trim(),m=+$("#xMi").value;if(!a||!b||a===b)return alert("Pick two different places.");if(!(m>0&&m<=S().maxMilesRow*3))return alert("Enter miles above 0.");
 for(const n of[a,b])if(!placeNames().includes(n)){if(!confirm(`“${n}” isn't in Sites & custom places. Add it as a custom place?`))return;S().places.push({name:n,kind:"custom",addr:""})}
 const k=routeKey(a,b);audit("settings",`Distance ${a} ↔ ${b}: ${miles(a,b)?.miles??"none"} → ${m}`);S().dist[k]={miles:Math.round(m*100)/100,note:$("#xNote").value.trim(),at:new Date().toISOString()};for(const s of["#xMi","#xNote"])$(s).value="";save();renderAll();xLook()};
$("#btSearch").oninput=btFilter;
$("#bkNow").onclick=async()=>{if(!dir)return alert("Connect the app folder first (or use Download data file).");await backup();alert("Backup saved in backups/.")};
$("#bkDl").onclick=()=>{scrubSig(data);dl(`${DATA_FILE.replace(".json","")}_${stamp()}.json`,new Blob([JSON.stringify(data,null,1)],{type:"application/json"}))};
$("#bkRestore").onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const d=JSON.parse(await f.text());if(!d.schema)throw Error("Not an Expense Builder data file");if(!confirm("Replace everything on screen with this file? (A backup of the current data is saved first.)"))return;if(dir)await backup();data=migrate(d);audit("restore","Restored from "+f.name);await save(true);renderAll()}catch(x){alert(x.message)}e.target.value=""};
function dl(name,blob){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000)}
// ---- PDF output ----
const P=()=>window.PDFLib;
const WIN=new Set([..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"]);
const pdfSafe=s=>[...String(s??"")].map(c=>{const o=c.charCodeAt(0);return(o>=32&&o<127)||(o>=160&&o<256)||WIN.has(c)?c:c==="\n"?" ":"?"}).join("");
function fit(font,text,size,maxW,min=5){text=pdfSafe(text);while(size>min&&font.widthOfTextAtSize(text,size)>maxW)size-=0.25;return size}
function wrap(font,text,size,maxW){const words=pdfSafe(text).split(/\s+/),lines=[];let cur="";for(const w of words){const t=cur?cur+" "+w:w;if(font.widthOfTextAtSize(t,size)>maxW&&cur){lines.push(cur);cur=w}else cur=t}if(cur)lines.push(cur);return lines}
function txt(pg,font,text,x,y,size,opt={}){text=pdfSafe(text);const w=font.widthOfTextAtSize(text,size);const X=opt.align==="center"?x-w/2:opt.align==="right"?x-w:x;pg.drawText(text,{x:X,y,size,font,color:opt.color||P().rgb(0,0,0)})}
async function sigImage(doc,kind){if(!SIG||SIGFOR!==kind)return null;const b=Uint8Array.from(atob(SIG.split(",")[1]),c=>c.charCodeAt(0));return/^data:image\/jpe?g/.test(SIG)?doc.embedJpg(b):doc.embedPng(b)}
async function buildMileagePdf(f){const{PDFDocument,StandardFonts,rgb}=P(),doc=await PDFDocument.create(),tpl=await PDFDocument.load(Uint8Array.from(atob(MILEAGE_TEMPLATE_B64),c=>c.charCodeAt(0)));
 const F=await doc.embedFont(StandardFonts.Helvetica),B=await doc.embedFont(StandardFonts.HelveticaBold),rows=f.rows.filter(r=>r.date||r.start||r.end||r.miles||r.purpose),pages=chunk(rows,15),rates=S().rates,sig=f.sign?await sigImage(doc,"mileage"):null,blue=rgb(0.18,0.24,0.6);
 const all=mileageTotals(rows,rates);
 for(let pi=0;pi<pages.length;pi++){const[pg]=await doc.copyPages(tpl,[0]);doc.addPage(pg);const pr=pages[pi],t=mileageTotals(pr,rates);
  txt(pg,F,f.name,114,704,fit(F,f.name,12,290));txt(pg,F,f.dept,114,675,fit(F,f.dept,12,290));
  pr.forEach((r,i)=>{const y0=567-i*27.643,by=y0+9,rowRate=t.mixed&&r.date?rateForDate(r.date,rates):null;
   txt(pg,F,mdy(r.date),80.5,by,fit(F,mdy(r.date),9.5,56),{align:"center"});const ms=r.miles===""?"":(+num(r.miles)).toFixed(2);
   txt(pg,F,ms,165,rowRate!=null?by+3:by-1,fit(F,ms,rowRate!=null?11:13,52),{align:"right"});
   if(rowRate!=null)txt(pg,F,"@$"+rowRate,165,y0+3,6.5,{align:"right"})
   for(const[k,x0,x1]of[["start",169,289],["end",290,409]]){const s=r[k]||"",sz=fit(F,s,9,x1-x0-4,6.5);if(F.widthOfTextAtSize(pdfSafe(s),sz)<=x1-x0-4)txt(pg,F,s,(x0+x1)/2,by,sz,{align:"center"});else{const L=wrap(F,s,6.5,x1-x0-4).slice(0,2);L.forEach((l,j)=>txt(pg,F,l,(x0+x1)/2,y0+15-j*8,6.5,{align:"center"}))}}
   const p=r.purpose||"",psz=fit(F,p,9,145,7.5);if(F.widthOfTextAtSize(pdfSafe(p),psz)<=145)txt(pg,F,p,485.5,by,psz,{align:"center"});else{const L=wrap(F,p,7,145).slice(0,3);L.forEach((l,j)=>txt(pg,F,l,485.5,y0+18-j*7.5-(L.length<3?3:0),7,{align:"center"}))}});
  txt(pg,F,t.miles.toFixed(2),165,159,fit(F,t.miles.toFixed(2),14,52),{align:"right"});
  const d="$ "+t.dollars.toFixed(2);txt(pg,F,d,116,105,fit(F,d,13,50));
  if(t.mixed){pg.drawRectangle({x:38,y:95,width:74,height:13,color:rgb(1,1,1)});txt(pg,B,"mixed rates =",104,98,6.5,{align:"right"});
   const lines=t.breakdown.map(g=>`${g.miles.toFixed(2)} mi × $${g.rate} = $${g.dollars.toFixed(2)}`);
   lines.forEach((l,j)=>txt(pg,B,l,200,136-j*11,8))}
  else{const rate=t.breakdown[0]?t.breakdown[0].rate:currentRate(rates);if(Math.abs(rate-0.725)>1e-9){pg.drawRectangle({x:38,y:95,width:74,height:13,color:rgb(1,1,1)});txt(pg,B,`x  $${rate} =`,104,98,8,{align:"right"})}}
  txt(pg,B,f.code||"",485.5,104,16,{align:"center",color:blue});
  if(pages.length>1){txt(pg,F,`Page ${pi+1} of ${pages.length}`,560,140,8,{align:"right"});if(pi===pages.length-1){const sum=all.mixed?all.breakdown.map(g=>`${g.miles.toFixed(2)} mi × $${g.rate} = $${g.dollars.toFixed(2)}`).join("; ")+`; total $${all.dollars.toFixed(2)}`:`${all.miles.toFixed(2)} miles x $${all.breakdown[0].rate} = $${all.dollars.toFixed(2)}`;txt(pg,B,`All pages: ${sum}`,560,130,8,{align:"right"})}}
  if(sig){const h=40,w=h*sig.width/sig.height;pg.drawImage(sig,{x:250,y:64,width:w,height:h})}if(f.sign&&(sig||S().dateNoSig!==false))txt(pg,B,mdy(f.signDate||todayCT()),452,75,9)}
 if((f.notes||"").trim()){const pg=doc.addPage([612,792]);txt(pg,B,"Additional Details:",40,740,12);let y=712;for(const para of f.notes.split(/\n/)){for(const l of wrap(F,para,11,530)){txt(pg,F,l,40,y,11);y-=15;if(y<50)break}y-=6}}
 await appendAtts(doc,f.atts,F);return{bytes:await doc.save(),totals:all,rows}}
async function buildExpensePdf(f){const{PDFDocument,StandardFonts,rgb}=P(),doc=await PDFDocument.create(),F=await doc.embedFont(StandardFonts.Helvetica),B=await doc.embedFont(StandardFonts.HelveticaBold);
 const pages=paginateExpense(f.items),grey=rgb(0.753,0.753,0.753),blk=rgb(0,0,0),line=f.line||"none",sig=line!=="none"?await sigImage(doc,"expense"):null,all=expenseTotals(f.items);
 const L=22,colA=180,cw=55.3,xs=[L,L+colA,...[1,2,3,4,5,6].map(i=>L+colA+i*cw)],R=xs[7]+55,top=792-200,hdrH=37,dateH=12,rowH=11.7;
 for(let pi=0;pi<pages.length;pi++){const pg=doc.addPage([612,792]),p=pages[pi];
  txt(pg,B,(S().orgName||"").toUpperCase(),305,792-144,8.5,{align:"center"});txt(pg,B,"EXPENSE REIMBURSEMENT REQUEST FORM",305,792-155,8.5,{align:"center"});
  const yH=top-hdrH,yD=yH-dateH,yItems=yD-17*rowH,yTot=yItems-rowH;
  pg.drawRectangle({x:L,y:yH,width:R-L,height:hdrH,color:grey});pg.drawRectangle({x:L,y:yD,width:colA,height:dateH,color:grey});pg.drawRectangle({x:xs[7],y:yItems,width:R-xs[7],height:yH-yItems,color:grey});pg.drawRectangle({x:L,y:yTot,width:R-L,height:rowH,color:grey});
  const ln=(x1,y1,x2,y2,t=0.5)=>pg.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},thickness:t,color:blk});
  for(let r=0;r<=17;r++)ln(L,yD-r*rowH,xs[7],yD-r*rowH);ln(L,yTot,R,yTot,1.2);ln(xs[1],yH,xs[7],yH);
  for(let c=1;c<7;c++)ln(xs[c],yH,xs[c],yTot);ln(xs[7],top,xs[7],yTot,1.2);pg.drawRectangle({x:L,y:yTot,width:R-L,height:top-yTot,borderColor:blk,borderWidth:1});
  const desc=wrap(F,f.desc||"",7.5,colA+6*cw-10).slice(0,3);desc.forEach((l,j)=>txt(pg,F,l,L+16,top-12-j*9,7.5));txt(pg,B,"TOTAL",(xs[7]+R)/2,yH+hdrH/2-8,7.5,{align:"center"});
  p.dates.forEach((d,c)=>txt(pg,B,mdy(d),(xs[c+1]+xs[c+2])/2,yD+3,7,{align:"center"}));
  const colTot=[0,0,0,0,0,0];p.items.forEach((it,r)=>{const y=yD-(r+1)*rowH+3,c=p.dates.indexOf(it.date),a=num(it.amount);colTot[c]=r2(colTot[c]+a);txt(pg,F,it.desc,L+2,y,fit(F,it.desc,7.5,colA-4,5));txt(pg,F,money(a),xs[c+2]-2,y,7.5,{align:"right"})});
  txt(pg,B,"TOTAL",(L+xs[1])/2,yTot+3,7.5,{align:"center"});colTot.forEach((t,c)=>txt(pg,B,money(t),xs[c+2]-2,yTot+3,7.5,{align:"right"}));const pt=r2(colTot.reduce((s,x)=>s+x,0));txt(pg,B,money(pt),R-2,yTot+3,7.5,{align:"right"});
  if(pages.length>1){txt(pg,F,`Page ${pi+1} of ${pages.length}`,R,yTot-12,7.5,{align:"right"});if(pi===pages.length-1)txt(pg,B,`GRAND TOTAL ALL PAGES: ${money(all.total)}`,R,yTot-24,9,{align:"right"})}
  const lx1=422,lx2=589,yM=792-604,yM2=792-627,sd=mdy(f.signDate||todayCT());
  txt(pg,F,"Signature of Manager/Date:",lx1-3,yM+3,8,{align:"right"});ln(lx1,yM,lx2,yM,0.6);ln(lx1,yM2,lx2,yM2,0.6);
  if(sig&&line==="manager"){const h=40,w=h*sig.width/sig.height;pg.drawImage(sig,{x:lx1+2,y:yM-6,width:w,height:h})}if(line==="manager"&&(sig||S().dateNoSig!==false)){txt(pg,B,sd,(lx1+lx2)/2,yM2+3,11,{align:"center"})}}
 const atts=[...f.items.flatMap(it=>it.atts),...f.atts];await appendAtts(doc,atts,F);return{bytes:await doc.save(),totals:all,pages:pages.length}}
async function appendAtts(doc,atts,F){const{PDFDocument}=P();for(const a of atts){const b=await attBytes(a);
  if(/pdf/.test(a.type)||/\.pdf$/i.test(a.name)){let src;try{src=await PDFDocument.load(b,{ignoreEncryption:true})}catch(e){throw Error(`Couldn't read PDF “${a.name}”: ${e.message}`)}const ps=await doc.copyPages(src,src.getPageIndices());ps.forEach(p=>doc.addPage(p))}
  else{const img=await embedAnyImage(doc,b,a);const pg=doc.addPage([612,792]),m=30,cap=14,mw=612-2*m,mh=792-2*m-cap,s=Math.min(mw/img.width,mh/img.height,1.5),w=img.width*s,h=img.height*s;
   txt(pg,F,"Receipt: "+a.name,m,792-m-9,8,{color:P().rgb(.35,.35,.35)});pg.drawImage(img,{x:(612-w)/2,y:792-m-cap-h,width:w,height:h})}}}
async function embedAnyImage(doc,b,a){const isJ=b[0]===0xFF&&b[1]===0xD8,isP=b[0]===0x89&&b[1]===0x50;
 let bmp;try{bmp=await createImageBitmap(new Blob([b],{type:a.type||""}))}catch(e){if(isJ)return doc.embedJpg(b);if(isP)return doc.embedPng(b);throw Error(`Can't read image “${a.name}”. Save it as JPG, PNG or PDF (iPhone HEIC photos: share/export as JPG).`)}
 const big=Math.max(bmp.width,bmp.height)>2400;if(!big&&isJ&&jpegOrientation(b)<=1)return doc.embedJpg(b);if(!big&&isP)return doc.embedPng(b);
 const sc=Math.min(1,2400/Math.max(bmp.width,bmp.height)),c=document.createElement("canvas");c.width=Math.round(bmp.width*sc);c.height=Math.round(bmp.height*sc);const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(bmp,0,0,c.width,c.height);
 const blob=await new Promise(r=>c.toBlob(r,"image/jpeg",0.85));return doc.embedJpg(new Uint8Array(await blob.arrayBuffer()))}
function dateSpan(ds){ds=ds.filter(Boolean).sort();return ds.length?ds[0]===ds[ds.length-1]?mdy(ds[0]):mdy(ds[0])+" – "+mdy(ds[ds.length-1]):""}
async function outPdf(kind,final){const k=kind==="mileage"?"m":"e",f=kind==="mileage"?M():X(),v=showVal(k),out=$(`#${k}Out`);
 if(final&&v.errors.length){out.innerHTML=`<span class="x">Fix the items in red first.</span>`;return}if(final&&v.warnings.length&&!confirm("Please check:\n- "+v.warnings.join("\n- ")+"\n\nSave anyway?"))return;
 $("#busy").hidden=false;try{const r=kind==="mileage"?await buildMileagePdf(f):await buildExpensePdf(f),blob=new Blob([r.bytes],{type:"application/pdf"}),url=URL.createObjectURL(blob);window.__lastPdf={kind,bytes:r.bytes,totals:r.totals};
  const ds=kind==="mileage"?f.rows.map(x=>x.date):f.items.map(x=>x.date),span=dateSpan(ds),d0=ds.filter(Boolean).sort();
  const name=`${kind==="mileage"?"Mileage":"Expense"}_${safeName(f.name)}_${(d0[0]||todayCT()).replace(/-/g,"")}${d0.length>1&&d0[0]!==d0[d0.length-1]?"-"+d0[d0.length-1].replace(/-/g,""):""}_${stamp()}.pdf`;
  if(!final){out.innerHTML=`<a href="${url}" target="_blank">Open preview</a>`+((kind==="mileage"?f.sign:(f.line||"none")!=="none")&&!(SIG&&SIGFOR===kind)?` <span style="color:#8a5a00">· unsigned (no signature added for this document)</span>`:"");window.open(url,"_blank");return}
  let file=null;if(dir){file=`History/${todayCT().slice(0,4)}/${name}`;await writeFile(file,blob)}else dl(name,blob);
  data.history.push({id:uid(),at:new Date().toISOString(),type:kind,employee:f.name,dates:span,total:kind==="mileage"?r.totals.dollars:r.totals.total,miles:kind==="mileage"?r.totals.miles:null,file,snapshot:JSON.parse(JSON.stringify(f))});
  audit(kind,`Saved ${name} (${money(kind==="mileage"?r.totals.dollars:r.totals.total)})`);await save();
  const hadSig=!!(SIG&&SIGFOR===kind);clearSig();
  const wantSig=kind==="mileage"?f.sign:(f.line||"none")!=="none",note=wantSig&&!hadSig?` <span style="color:#8a5a00">· Made unsigned (no signature was added for this document). <a href="#" data-help="h-sign">How signing works</a></span>`:(hadSig?` <span class="mut">· Signed. The signature was cleared from the app.</span>`:"");
  out.innerHTML=`✓ Saved ${file?esc(file):"(downloaded: "+esc(name)+")"} · <a href="${url}" target="_blank">Open</a> · <a href="${url}" download="${esc(name)}">Download copy</a>${note}`}
 catch(e){out.innerHTML=`<span class="x">${esc(e.message)}</span>`}finally{$("#busy").hidden=true}}
$("#mPreview").onclick=()=>outPdf("mileage",false);$("#mFinal").onclick=()=>outPdf("mileage",true);$("#ePreview").onclick=()=>outPdf("expense",false);$("#eFinal").onclick=()=>outPdf("expense",true);
async function openHistory(id){const h=data.history.find(x=>x.id===id);try{window.open(URL.createObjectURL(await readFile(h.file)),"_blank")}catch(e){alert("Couldn't open: "+e.message)}}
function loadHistory(id){const h=data.history.find(x=>x.id===id);if(!h||!confirm("Copy this saved form into the "+h.type+" screen? (Replaces what's there now.)"))return;const s=JSON.parse(JSON.stringify(h.snapshot));
 if(h.type==="mileage"){s.rows.forEach(r=>r.id=uid());data.drafts.mileage=s}else{s.items.forEach(r=>r.id=uid());data.drafts.expense=s}renderAll();$(`#topnav button[data-v="${h.type}"]`).click();save()}
// ---- Excel export of the expense form // (layout of the blank expense sheet) ----
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c}return b=>{let c=~0;for(const x of b)c=t[(c^x)&255]^(c>>>8);return~c>>>0}})();
function zip(files){const enc=new TextEncoder(),parts=[],cen=[];let off=0;
 for(const[name,txt]of files){const n=enc.encode(name),d=enc.encode(txt),crc=CRC(d),h=new DataView(new ArrayBuffer(30)),c=new DataView(new ArrayBuffer(46));
  h.setUint32(0,0x04034b50,1);h.setUint16(4,20,1);h.setUint32(14,crc,1);h.setUint32(18,d.length,1);h.setUint32(22,d.length,1);h.setUint16(26,n.length,1);
  c.setUint32(0,0x02014b50,1);c.setUint16(4,20,1);c.setUint16(6,20,1);c.setUint32(16,crc,1);c.setUint32(20,d.length,1);c.setUint32(24,d.length,1);c.setUint16(28,n.length,1);c.setUint32(42,off,1);
  parts.push(h,n,d);cen.push(c,n);off+=30+n.length+d.length}
 const cs=cen.reduce((s,x)=>s+x.byteLength,0),e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,1);e.setUint16(8,files.length,1);e.setUint16(10,files.length,1);e.setUint32(12,cs,1);e.setUint32(16,off,1);
 return new Blob([...parts,...cen,e],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})}
const xe=s=>esc(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"");
const serial=iso=>Math.round((Date.parse(iso+"T00:00:00Z")-Date.UTC(1899,11,30))/864e5);
function expenseSheet(p,f,last,all){const C="BCDEFG",cells={},put=(ref,xml)=>cells[ref]=xml,str=(ref,s,st)=>put(ref,`<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${xe(s)}</t></is></c>`),nm=(ref,v,st)=>put(ref,`<c r="${ref}" s="${st}"><v>${v}</v></c>`),fm=(ref,f,v,st)=>put(ref,`<c r="${ref}" s="${st}"><f>${f}</f><v>${v}</v></c>`);
 str("A1",(S().orgName||"").toUpperCase(),1);str("A2","EXPENSE REIMBURSEMENT REQUEST FORM",1);str("A6",f.desc||"",4);str("H6","TOTAL",5);
 for(let r=6;r<=7;r++)for(const c of"BCDEFG")if(!cells[c+r])put(c+r,`<c r="${c+r}" s="${r===6?4:6}"/>`);put("A7",`<c r="A7" s="4"/>`);put("H7",`<c r="H7" s="5"/>`);
 p.dates.forEach((d,i)=>nm(C[i]+"7",serial(d),6));const tot=[0,0,0,0,0,0];
 for(let r=8;r<=24;r++){const it=p.items[r-8];str("A"+r,it?it.desc:"",2);for(let i=0;i<6;i++){const c=C[i];if(it&&p.dates.indexOf(it.date)===i){nm(c+r,num(it.amount),3);tot[i]=r2(tot[i]+num(it.amount))}else put(c+r,`<c r="${c+r}" s="3"/>`)}put("H"+r,`<c r="H${r}" s="7"/>`)}
 str("A25","TOTAL",8);for(let i=0;i<6;i++)fm(C[i]+"25",`SUM(${C[i]}8:${C[i]}24)`,tot[i],9);fm("H25","SUM(B25:G25)",r2(tot.reduce((s,x)=>s+x,0)),9);
 if(last&&all!=null)str("E27",`Grand total all pages: ${money(all)}`,10);
 const line=f.line||"none",sd=f.signDate||todayCT();str("E35","Signature of Manager/Date:",0);for(const c of"FGH"){put(c+"36",`<c r="${c}36" s="11"/>`);put(c+"37",`<c r="${c}37" s="11"/>`)}
 if(line==="manager"){str("F36",S().signer,12);nm("F37",serial(sd),13)}
 const rows={};for(const ref in cells){const r=+ref.replace(/^[A-Z]+/,"");(rows[r]??=[]).push([ref,cells[ref]])}const colN=ref=>ref.replace(/\d+/,"").charCodeAt(0);
 return'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="0"/></sheetPr><cols><col min="1" max="1" width="41.71" customWidth="1"/><col min="2" max="7" width="12.71" customWidth="1"/><col min="8" max="8" width="12.71" customWidth="1"/></cols><sheetData>'+
  Object.keys(rows).map(Number).sort((a,b)=>a-b).map(r=>`<row r="${r}"${r===6?' ht="30" customHeight="1"':""}>`+rows[r].sort((a,b)=>colN(a[0])-colN(b[0])).map(x=>x[1]).join("")+"</row>").join("")+
  '</sheetData><mergeCells count="4"><mergeCell ref="A1:H1"/><mergeCell ref="A2:H2"/><mergeCell ref="A6:A7"/><mergeCell ref="H6:H7"/></mergeCells><pageMargins left="0.25" right="0.25" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><pageSetup orientation="portrait" scale="86"/></worksheet>'}
function buildExpenseXlsx(f){const pages=paginateExpense(f.items),all=expenseTotals(f.items).total,X0='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',R="http://schemas.openxmlformats.org/officeDocument/2006/relationships/",names=pages.map((p,i)=>pages.length>1?"Page "+(i+1):"Expense");
 const styles=X0+'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="mm/dd/yyyy"/></numFmts>'+
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC0C0C0"/></patternFill></fill></fills>'+
  '<borders count="3"><border/><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border><border><bottom style="thin"/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="14">'+
  '<xf/><xf fontId="1" applyFont="1"><alignment horizontal="center"/></xf><xf borderId="1" applyBorder="1"/><xf numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1"/>'+
  '<xf fillId="2" borderId="1" applyFill="1" applyBorder="1"><alignment wrapText="1" vertical="center" horizontal="center"/></xf><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>'+
  '<xf numFmtId="165" fontId="1" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"><alignment horizontal="center"/></xf><xf fillId="2" borderId="1" applyFill="1" applyBorder="1"/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>'+
  '<xf numFmtId="164" fontId="1" fillId="2" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/><xf fontId="1" applyFont="1"/><xf borderId="2" applyBorder="1"/><xf fontId="0" borderId="2" applyBorder="1"/><xf numFmtId="165" fontId="1" applyNumberFormat="1" applyFont="1"><alignment horizontal="center"/></xf></cellXfs></styleSheet>';
 return zip([["[Content_Types].xml",X0+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+names.map((n,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")+"</Types>"],
  ["_rels/.rels",X0+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ["xl/workbook.xml",X0+`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R.slice(0,-1)}"><sheets>`+names.map((n,i)=>`<sheet name="${n}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")+`</sheets><definedNames>`+names.map((n,i)=>`<definedName name="_xlnm.Print_Area" localSheetId="${i}">'${n}'!$A$1:$H$39</definedName>`).join("")+`</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
  ["xl/_rels/workbook.xml.rels",X0+`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`+names.map((n,i)=>`<Relationship Id="rId${i+1}" Type="${R}worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("")+`<Relationship Id="rId${names.length+1}" Type="${R}styles" Target="styles.xml"/></Relationships>`],
  ["xl/styles.xml",styles],...pages.map((p,i)=>[`xl/worksheets/sheet${i+1}.xml`,expenseSheet(p,f,i===pages.length-1&&pages.length>1,all)])])}
$("#eXlsx").onclick=()=>{const f=X(),v=showVal("e");if(v.errors.length&&!confirm("The form still has errors. Export anyway?"))return;const name=`Expense_${safeName(f.name)}_${stamp()}.xlsx`,b=buildExpenseXlsx(f);window.__lastXlsx=b;
 if(dir)writeFile(`History/${todayCT().slice(0,4)}/${name}`,b).then(()=>$("#eOut").textContent="Excel saved to History/ and downloaded.");dl(name,b)};
// ---- help ----
const HELP=[["h-folder","App folder and data folder","Pick two folders once (OneDrive is fine). App folder (…\\Expense and Mileage Tool): ExpenseBuilder.html itself, History/ (every finalized PDF, by year) and backups/ (a copy of the data file every 10 minutes of work, last 40 kept). Data folder (…\\Expense and Mileage Tool\\Data): the data file expense-builder-data.json at its top level, plus Receipts/ (copies of every file you attach). Use Pick data folder in the top bar. Until a data folder is picked, the data file and Receipts/ stay in the app folder as before. When loading, the app looks for the data file in the data folder, then the data folder's Data/ subfolder, then the app folder's Data/ subfolder, then the app folder's top level (older layouts); older copies are left in place. Edge asks you to click Reconnect once per session; one click reconnects both folders."],
 ["h-mileage","Mileage form","Pick a saved employee or type the name, then the department (the code fills in). Add trips: date, Start, End. Miles fill in from the distance table; a tag shows table / your table / manual / not in table. Type miles for routes that aren't in the table. ↩ Return adds the trip back. Each trip is reimbursed at the rate in effect on that trip's date (see Parameters). If a form has trips on both sides of a rate-change date, each row uses its own rate and the form shows a breakdown. Totals round to the cent."],
 ["h-calc","Refill miles from table","Same as the old Calculate Mileage button: puts the table distance in every row with a known route. It asks before replacing miles you typed yourself."],
 ["h-expense","Expense form","One row per receipt: date, vendor/description, amount, and attach the receipt on that row. The PDF looks like the expense Excel form: up to 6 date columns and 17 lines per page, with totals per date and a grand total. More dates or lines add pages and a grand total on the last page."],
 ["h-sign","Signature (one-time only)","Signatures are one-time only. On the mileage or expense form, under Signature, choose a signature picture or click Draw signature, just before you Finalize. The app keeps it in memory only, stamps it on that one PDF, and clears it right after Finalize. It is never saved in the data file, backups, browser storage or any folder, and it is not built into the app. Mileage: it goes on the Supervisor Approval line with the date to the right. Expense: pick the Manager line (staff expenses) or the Employee line (your own), with the date. If you switch to another tab or start a new form before finalizing, the signature is cleared and you add it again. With no signature the PDF is made unsigned (the line stays blank; the date can still print, see Parameters) and the app shows a reminder. The finished PDF in History/ does contain the signature, because it is the signed document."],
 ["h-sigfile","How to make a signature file","1) Sign your name in black or dark blue ink on plain white paper. Use a pen, not pencil, and sign a little bigger than usual. 2) Take a photo straight on in good light (no shadows), or scan it. 3) Crop it close around the signature. 4) On the form, under Signature, choose the picture. The app can make the white background see-through (Make white background transparent; move Strength until the paper disappears but the ink stays), crop to the signature, and darken faint ink. Click Use this signature. Or click Draw signature and sign with the mouse, a pen or your finger. Best result: a PNG with a transparent background, about 1200 × 400 pixels (at least 600 × 200), about 3 times wider than tall, under 1 MB. Other ways to remove the background: Windows Photos (Edit → Background → Remove) or Paint (Remove background), then save as PNG. Keep your signature file private, and don't leave copies in shared folders."],
 ["h-heic","iPhone photos (HEIC)","You can attach iPhone .HEIC/.HEIF photos directly. Edge can't show HEIC itself (even when Windows Photos opens them, because the browser doesn't use the Windows HEIF/HEVC extensions), so the app converts them to JPG with a built-in converter that works offline. It uses the main picture if the file holds several, and keeps it the right way up. Both the original HEIC and the JPG copy are saved in Receipts/. Big photos take a few seconds."],

 ["h-pdf","Preview and Finalize","Preview opens the PDF without saving. Finalize checks the form, then saves ONE PDF: the form, then every attached receipt (images become pages; PDFs are appended page by page). It goes to History/ and the History tab."],
 ["h-check","Checks (red and yellow)","Red items block saving: missing name, date, Start/End, miles or amount; future dates; numbers out of range (limits in Parameters). Yellow items are reminders: old dates, blank purpose, a line with no receipt, same Start and End."],
 ["h-dist","Distance table","Built in: 253 site-to-site distances from the 2026 PDF form, the same both ways. In Parameters you can add routes (for example a hotel to a site) or override a built-in distance; yours always win."],
 ["h-places","Sites and custom places","The sites in the built-in site list plus your own places such as hotels. Add a place, then add its distances."],
 ["h-routes","Common routes","Save routes you use often on Employees & routes, then add them to a mileage form in one click (or as a round trip)."],
 ["h-emp","Employee profiles","Saved names with their home department, so the department code fills in for you. One employee per form."],
 ["h-history","History","Every finalized PDF with its total. Open reads the PDF from the History/ folder. Copy into form reuses a past form as a starting point."],
 ["h-excel","Export Excel","Writes the expense form as an .xlsx in the expense form layout with SUM formulas. The PDF is the signed copy; the Excel file has the signer name from Parameters typed on the line instead of the image."],
 ["h-backup","Backups and restore","Back up now writes a copy to backups/. Download data file saves a copy anywhere. Restore loads a data/backup file (it backs up first)."],
 ["h-rate","Rate","The rate depends on the trip date. Default table: $0.725 per mile through 6/30/2026, and $0.76 per mile from 7/1/2026 (when that rate went into effect). Edit the table on the Parameters page. A trip uses the rate whose effective date is on or before the trip date. If you change a rate, or a form mixes two rates, the PDF covers the printed “x $0.725 =” label and shows the rate(s) used."],
 ["h-limits","Limits","Works in Edge or Chrome (folder saving needs them). Without a folder, data stays in this browser and receipts only last for the session. Password-protected PDFs may not append. Very large HEIC photos need a few seconds and some memory to convert."]];
function renderHelp(){const q=($("#hSearch").value||"").toLowerCase(),list=HELP.filter(h=>(h[1]+h[2]).toLowerCase().includes(q)).sort((a,b)=>a[1].localeCompare(b[1]));
 $("#helpBody").innerHTML=`<p class="mut">${list.map(h=>`<a href="#${h[0]}">${esc(h[1])}</a>`).join(" · ")}</p><dl>`+list.map(h=>`<dt id="${h[0]}">${esc(h[1])}</dt><dd>${esc(h[2])}</dd>`).join("")+"</dl>"}
$("#hSearch").oninput=renderHelp;

// ---- v1.5.0: reliable searchable site/place dropdown popover ----
let popInput=null,popItems=[],popIdx=-1;
const placePopEl=()=>$("#placePop");
function closePlacePop(){const p=placePopEl();if(p)p.hidden=true;popInput=null;popIdx=-1}
function openPlacePop(inp,showAll){
 if(!inp)return;popInput=inp;const p=placePopEl(),all=placeNames(),q=(inp.value||"").trim().toLowerCase();
 const exact=all.some(n=>n.toLowerCase()===q);
 popItems=(showAll||!q||exact)?all:all.filter(n=>n.toLowerCase().includes(q));
 if(!popItems.length){p.hidden=true;return}
 const siteSet=new Set((BUILTIN_SITES||[]).map(s=>s.name));
 p.innerHTML=popItems.map((n,idx)=>`<div class="po" data-pi="${idx}"><span>${esc(n)}</span><small>${siteSet.has(n)?"site":"saved"}</small></div>`).join("");
 const rc=inp.getBoundingClientRect();
 p.style.left=Math.max(6,Math.min(rc.left,window.innerWidth-Math.max(rc.width,240)-10))+"px";
 p.style.width=Math.max(rc.width,240)+"px";
 const below=window.innerHeight-rc.bottom-10;
 if(below>=160){p.style.top=(rc.bottom+2)+"px";p.style.bottom=""}else{p.style.top=Math.max(6,rc.top-Math.min(250,popItems.length*30+10))+"px"}
 p.hidden=false;popIdx=-1}
function choosePlace(val){if(!popInput)return;const inp=popInput;inp.value=val;closePlacePop();inp.dispatchEvent(new Event("change",{bubbles:true}));inp.focus()}
document.addEventListener("focusin",e=>{const el=e.target;if(el&&el.tagName==="INPUT"&&(el.dataset.k==="start"||el.dataset.k==="end"||el.id==="rStart"||el.id==="rEnd"||el.id==="xA"||el.id==="xB"))openPlacePop(el,false)});
document.addEventListener("input",e=>{const el=e.target;if(el&&el===popInput)openPlacePop(el,false)});
document.addEventListener("mousedown",e=>{
 const dd=e.target.closest&&e.target.closest("button[data-dd]");
 if(dd){e.preventDefault();const inp=document.getElementById(dd.dataset.dd);if(inp){if(popInput===inp&&!placePopEl().hidden)closePlacePop();else{inp.focus();openPlacePop(inp,true)}}return}
 const po=e.target.closest&&e.target.closest("#placePop .po");
 if(po){e.preventDefault();choosePlace(popItems[+po.dataset.pi]);return}
 if(popInput&&e.target!==popInput&&!placePopEl().contains(e.target))closePlacePop()});
document.addEventListener("keydown",e=>{
 if(!popInput||placePopEl().hidden)return;
 const opts=$("#placePop .po");if(!opts.length)return;
 if(e.key==="ArrowDown"){e.preventDefault();popIdx=(popIdx+1)%opts.length;opts.forEach((o,i)=>o.classList.toggle("act",i===popIdx));opts[popIdx].scrollIntoView({block:"nearest"})}
 else if(e.key==="ArrowUp"){e.preventDefault();popIdx=(popIdx-1+opts.length)%opts.length;opts.forEach((o,i)=>o.classList.toggle("act",i===popIdx));opts[popIdx].scrollIntoView({block:"nearest"})}
 else if(e.key==="Enter"&&popIdx>=0){e.preventDefault();choosePlace(popItems[popIdx])}
 else if(e.key==="Escape"){closePlacePop()}});
window.addEventListener("scroll",()=>{if(popInput&&!placePopEl().hidden)closePlacePop()},true);

// ---- v1.5.0: offline zip/xlsx/parquet/csv roster reader ----
async function unzipBuf(buf){const dv=new DataView(buf),u8=new Uint8Array(buf),td=new TextDecoder();let e=buf.byteLength-22;while(e>=0&&dv.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw Error("Not a valid .zip / .xlsx file");
 const files={};for(let i=0,p=dv.getUint32(e+16,true),n=dv.getUint16(e+10,true);i<n;i++){const nl=dv.getUint16(p+28,true);files[td.decode(u8.subarray(p+46,p+46+nl))]={m:dv.getUint16(p+10,true),size:dv.getUint32(p+20,true),off:dv.getUint32(p+42,true)};p+=46+nl+dv.getUint16(p+30,true)+dv.getUint16(p+32,true)}
 const get=async(name,mode)=>{const f=files[name];if(!f)return null;const st=f.off+30+dv.getUint16(f.off+26,true)+dv.getUint16(f.off+28,true),d=u8.subarray(st,st+f.size);
  const r=f.m?new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw"))):new Response(d.slice());return mode==="buf"?r.arrayBuffer():r.text()};get.names=Object.keys(files);return get}
const xmlDoc=s=>new DOMParser().parseFromString(s,"application/xml"),xmlTags=(n,t)=>[...n.getElementsByTagNameNS("*",t)];
const colIdx=ref=>{const m=ref.match(/^([A-Z]+)/);let n=0;for(const ch of(m?m[1]:""))n=n*26+(ch.charCodeAt(0)-64);return n-1};
async function readXlsxRows(buf){const get=await unzipBuf(buf),wb=xmlDoc(await get("xl/workbook.xml")),relsTxt=await get("xl/_rels/workbook.xml.rels"),ssTxt=await get("xl/sharedStrings.xml");
 const ss=ssTxt?xmlTags(xmlDoc(ssTxt),"si").map(si=>xmlTags(si,"t").filter(t=>t.parentNode.localName!=="rPh").map(t=>t.textContent).join("")):[];
 const rels=relsTxt?xmlTags(xmlDoc(relsTxt),"Relationship").map(r=>({id:r.getAttribute("Id"),target:r.getAttribute("Target").replace(/^\//,"")})):[];
 const sh=xmlTags(wb,"sheet")[0];if(!sh)throw Error("No worksheet found in .xlsx");
 const rid=[...sh.attributes].find(a=>a.localName==="id").value,rel=rels.find(r=>r.id===rid);
 const path=rel?(rel.target.startsWith("xl/")?rel.target:"xl/"+rel.target):"xl/worksheets/sheet1.xml";
 const doc=xmlDoc(await get(path)),rows=[];
 for(const rEl of xmlTags(doc,"row")){const row=[];for(const c of xmlTags(rEl,"c")){const ref=c.getAttribute("r")||"",ci=colIdx(ref),t=c.getAttribute("t"),v=xmlTags(c,"v")[0],vt=v?v.textContent:null;
   row[ci]=t==="s"?ss[+vt]:t==="inlineStr"?xmlTags(c,"t").map(x=>x.textContent).join(""):vt??""}if(row.some(x=>String(x??"").trim()!==""))rows.push(row)}
 return rows}
async function readParquetObjs(buf){const H=window.HYPARQUET;if(!H||!H.parquetReadObjects)throw Error("Parquet reader not loaded.");
 const u8=new Uint8Array(buf);if(buf.byteLength<12||String.fromCharCode(...u8.subarray(0,4))!=="PAR1")throw Error("Not a valid Parquet file.");
 const file={byteLength:buf.byteLength,slice:(s,e)=>buf.slice(s,e==null?buf.byteLength:e)};
 return H.parquetReadObjects({file,compressors:H.compressors})}
async function importRosterFile(file){
 const name=file.name||"roster",low=name.toLowerCase();
 $("#busy").hidden=false;$("#busy").textContent="Reading Workday roster…";
 try{let parsed;
  if(low.endsWith(".parquet")){const objs=await readParquetObjs(await file.arrayBuffer());parsed=parseRoster(objs,S().departments)}
  else if(low.endsWith(".xlsx")){const rows=await readXlsxRows(await file.arrayBuffer());parsed=parseRoster(rows,S().departments)}
  else if(low.endsWith(".csv")||low.endsWith(".txt")){const rows=parseCsv(await file.text());parsed=parseRoster(rows,S().departments)}
  else if(low.endsWith(".zip")){const get=await unzipBuf(await file.arrayBuffer());const inner=get.names.find(n=>/organization\.xlsx$/i.test(n))||get.names.find(n=>/\.(parquet|xlsx|csv)$/i.test(n));
   if(!inner)throw Error("No .parquet, .xlsx, or .csv roster found inside this .zip.");
   const ibuf=await get(inner,"buf");
   if(/\.parquet$/i.test(inner))parsed=parseRoster(await readParquetObjs(ibuf),S().departments);
   else if(/\.xlsx$/i.test(inner))parsed=parseRoster(await readXlsxRows(ibuf),S().departments);
   else parsed=parseRoster(parseCsv(new TextDecoder().decode(ibuf)),S().departments)}
  else throw Error("Unsupported file type. Pick a .parquet, .xlsx, .csv, or .zip file.");
  if(!parsed.employees.length)throw Error("No employees found in "+name+".");
  data.roster=parsed.employees;data.rosterMeta={fileName:name,loadedAt:new Date().toISOString(),count:parsed.employees.length};
  audit("roster",`Imported ${parsed.employees.length} employee(s) from ${name}`);
  await save();renderAll();if(!$("#empModal").hidden)renderEmpPicker();
  return parsed.employees.length}
 catch(e){alert("Couldn't import roster: "+e.message);return 0}
 finally{$("#busy").hidden=true;$("#busy").textContent="Working…"}}
async function scanFolderForRoster(){
 if(!window.showDirectoryPicker&&!window.__testPickRosterDir)return alert("Folder scanning requires Edge or Chrome. Use the file picker next to it instead.");
 try{const root=window.__testPickRosterDir?await window.__testPickRosterDir():await showDirectoryPicker({id:"expense-workday-data",mode:"read"});
  const found=[];
  async function walk(dh,prefix,depth){if(depth>3)return;for await(const[n,h]of dh.entries()){
   if(h.kind==="file"&&/\.(parquet|xlsx|csv)$/i.test(n)&&(/organization|workday|employee|roster|staff/i.test(n)||/workday/i.test(prefix)))found.push({path:prefix+n,handle:h,score:/organization\.parquet$/i.test(n)?3:/organization\.xlsx$/i.test(n)?2:1});
   else if(h.kind==="directory"&&!/^(receipts|backups|history|candid|abc|340b|houserx|nucleus|oncoemr|reference|_archive|_manifests|staff photos)$/i.test(n))await walk(h,prefix+n+"/",depth+1)}}
  await walk(root,"",0);
  if(!found.length)return alert("No Workday roster (.parquet, .xlsx, or .csv) found in that folder. Try picking the Workday subfolder or use the file picker.");
  found.sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path));
  const f=await found[0].handle.getFile();
  const cnt=await importRosterFile(f);
  if(cnt)$("#epMeta").textContent=`Loaded ${cnt} from ${found[0].path}`}
 catch(e){if(e.name!=="AbortError")alert(e.message)}}

// ---- v1.5.0: Workday Employee Picker Modal (searchable, recent-first) ----
let epTarget="mileage",epCombined=[];
function openEmpPicker(target){epTarget=target||"mileage";$("#epSearch").value="";$("#empModal").hidden=false;renderEmpPicker();setTimeout(()=>$("#epSearch").focus(),20)}
function closeEmpPicker(){$("#empModal").hidden=true}
function buildCombinedEmployees(){
 const map=new Map();
 for(const e of data.employees||[]){const k=(e.name||"").trim().toLowerCase();if(!k)continue;map.set(k,{name:e.name,empId:e.empId||"",title:e.title||"",dept:e.dept||"",site:e.site||"",saved:true,inRoster:false,lastUsedAt:data.recentEmp[k]||e.lastUsedAt||""})}
 for(const r of data.roster||[]){const k=(r.name||"").trim().toLowerCase();if(!k)continue;
  if(map.has(k)){const ex=map.get(k);ex.inRoster=true;if(!ex.empId&&r.empId)ex.empId=r.empId;if(!ex.title&&r.title)ex.title=r.title;if(!ex.dept&&r.dept)ex.dept=r.dept;if(!ex.site&&r.site)ex.site=r.site}
  else map.set(k,{name:r.name,empId:r.empId||"",title:r.title||"",dept:r.dept||"",site:r.site||"",saved:false,inRoster:true,lastUsedAt:data.recentEmp[k]||""})}
 return[...map.values()]}
function renderEmpPicker(){
 const q=($("#epSearch").value||"").trim().toLowerCase();
 $("#epMeta").textContent=data.roster.length?`Roster: ${data.roster.length} (${data.rosterMeta?data.rosterMeta.fileName:"imported"})`:"No Workday roster loaded yet — import one above.";
 const all=buildCombinedEmployees().filter(p=>!q||[p.name,p.empId,p.title,p.dept,p.site].some(v=>(v||"").toLowerCase().includes(q)));
 const recent=sortEmployeesRecentFirst(all.filter(p=>p.lastUsedAt),data.recentEmp);
 const rest=all.filter(p=>!p.lastUsedAt).sort((a,b)=>a.name.localeCompare(b.name));
 epCombined=[...recent,...rest];
 const rowHtml=(p,idx)=>`<div class="ep-item" tabindex="0" data-epi="${idx}"><div><div class="ep-name">${esc(p.name)}${p.empId?` <span class="mut">(${esc(p.empId)})</span>`:""}</div><div class="ep-sub">${esc([p.title,p.dept||p.site].filter(Boolean).join(" · ")||"—")}</div></div><div>${p.lastUsedAt?'<span class="bdg bdg-rec">Recent</span> ':""}${p.saved?'<span class="bdg bdg-sav">Saved</span>':""}${p.inRoster&&!p.saved?'<span class="bdg bdg-wd">Workday</span>':""}</div></div>`;
 let html="";
 if(recent.length){html+=`<div class="ep-sec">Recently used (${recent.length})</div>`+recent.map((p,i)=>rowHtml(p,i)).join("")}
 if(rest.length){html+=`<div class="ep-sec">All employees (${rest.length})</div>`+rest.map((p,i)=>rowHtml(p,recent.length+i)).join("")}
 if(!html)html=`<div style="padding:16px" class="mut">No matching employees. Import a Workday extract (.parquet, .xlsx, .csv, or .zip) above, or add a profile on Employees &amp; routes.</div>`;
 $("#epList").innerHTML=html}
function pickEmpFromModal(idx){const p=epCombined[idx];if(!p)return;
 touchRecentEmp(p.name);
 const autoSave=$("#epAutoSave").checked;
 if(autoSave||epTarget==="people"){saveEmployeeProfile({name:p.name,dept:p.dept,empId:p.empId,title:p.title,site:p.site})}
 if(epTarget==="mileage"){const f=M();f.name=p.name;if(p.dept){f.dept=p.dept;f.code=deptCode(p.dept)}renderAll();saveSoon()}
 else if(epTarget==="expense"){const f=X();f.name=p.name;renderAll();saveSoon()}
 else{renderAll();saveSoon()}
 closeEmpPicker()}
$("#mEmpPick").onclick=()=>openEmpPicker("mileage");
$("#eEmpPick").onclick=()=>openEmpPicker("expense");
$("#pEmpPick").onclick=()=>openEmpPicker("people");
$("#epClose").onclick=closeEmpPicker;
$("#empModal").addEventListener("click",e=>{if(e.target===$("#empModal"))closeEmpPicker();const it=e.target.closest&&e.target.closest(".ep-item");if(it)pickEmpFromModal(+it.dataset.epi)});
$("#epSearch").oninput=renderEmpPicker;
$("#epSearch").addEventListener("keydown",e=>{if(e.key==="Escape")closeEmpPicker();if(e.key==="Enter"&&epCombined.length){e.preventDefault();pickEmpFromModal(0)}});
$("#epFile").onchange=async e=>{const f=e.target.files[0];e.target.value="";if(f)await importRosterFile(f)};
$("#pRosterFile").onchange=async e=>{const f=e.target.files[0];e.target.value="";if(f)await importRosterFile(f)};
$("#epScan").onclick=scanFolderForRoster;
$("#pRosterScan").onclick=scanFolderForRoster;

boot();

// organization name (printed on the expense form)
{const o=document.querySelector("#sOrg");if(o)o.addEventListener("change",()=>{S().orgName=o.value.trim();saveSoon()})}
