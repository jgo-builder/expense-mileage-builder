// FAKE data only. Usage: node clickthrough.test.js <outdir>
const{chromium}=require("playwright-core"),fs=require("fs"),http=require("http"),path=require("path"),out=process.argv[2]||"/tmp/ebtest";fs.mkdirSync(out,{recursive:true});
const html=path.resolve(__dirname,"../ExpenseBuilder.html");
(async()=>{const srv=http.createServer((q,r)=>{r.setHeader("content-type","text/html");r.end(fs.readFileSync(html))}).listen(+(process.env.PORT||0));
const TPORT=()=>srv.address().port;
 const b=await chromium.launch({executablePath:process.env.CHROME||"/usr/bin/google-chrome",args:["--no-sandbox"]}),errs=[];let fails=0;
 const step=async(n,f)=>{try{await f();console.log("ok -",n)}catch(e){fails++;console.log("FAIL -",n,String(e))}};
 // 1) file:// smoke (how a user opens it)
 {const ctx=await b.newContext(),p=await ctx.newPage();p.on("pageerror",e=>errs.push("file:"+e));p.on("console",m=>m.type()==="error"&&errs.push("file:"+m.text()));await p.goto("file://"+html);
  await step("file:// loads, footer shows version",async()=>{const t=await p.textContent("#ver");const ver=(fs.readFileSync(__dirname+"/build.js","utf8").match(/VERSION="([^"]+)"/)||[])[1];if(!ver||!t.includes("v"+ver))throw t});
  await step("file:// HEIC: built-in decoder, orientation applied, multi-image uses primary",async()=>{for(const f of["fake-receipt-rotated.heic","fake-receipt-multi.heic","fake-receipt.heic"]){
   const r=await p.evaluate(async b=>{const j=await heicToJpeg(new Uint8Array(b),"x.heic"),bmp=await createImageBitmap(j.blob),c=new OffscreenCanvas(bmp.width,bmp.height),g=c.getContext("2d");g.drawImage(bmp,0,0);const px=(x,y)=>[...g.getImageData(x,y,1,1).data].slice(0,3);return{how:j.how,w:j.width,h:j.height,bottom:px(400,1060)}},[...fs.readFileSync(__dirname+"/fixtures/"+f)]);
   if(r.how!=="built-in decoder"||r.w!==800||r.h!==1200)throw f+JSON.stringify(r);if(!(r.bottom[2]>200&&r.bottom[0]<60))throw f+" arrow not at bottom (wrong orientation) "+JSON.stringify(r)}});
  await step("file:// autofill miles",async()=>{await p.fill("#m-start-0","South Clinic – Main");await p.press("#m-start-0","Tab");await p.fill("#m-end-0","Central Office – Main");await p.press("#m-end-0","Tab");if(await p.inputValue("#m-miles-0")!=="18.59")throw await p.inputValue("#m-miles-0")});await ctx.close()}
 // 2) full run on http (OPFS stands in for the picked OneDrive folder)
 const ctx=await b.newContext({viewport:{width:1300,height:1000},acceptDownloads:true}),p=await ctx.newPage();p.on("pageerror",e=>errs.push(String(e)));p.on("console",m=>m.type()==="error"&&errs.push(m.text()));p.on("dialog",d=>d.accept());
 p.on("popup",pp=>pp.close().catch(()=>{}));
 await p.addInitScript(()=>{window.__testPickDir=async()=>{const r=await navigator.storage.getDirectory();return r.getDirectoryHandle("FakeAppFolder",{create:true})}});
 await p.goto(`http://localhost:${TPORT()}/`);
 await step("pick app folder creates subfolders + data file",async()=>{await p.click("#bFolder2");await p.waitForTimeout(500);const ls=await p.evaluate(async()=>{const d=await (await navigator.storage.getDirectory()).getDirectoryHandle("FakeAppFolder"),n=[];for await(const[k]of d.entries())n.push(k);return n.sort()});
  for(const k of["Data","Receipts","History","backups"])if(!ls.includes(k))throw ls;if(ls.includes("expense-builder-data.json"))throw"data file written at root: "+ls;
  const dd=await p.evaluate(async()=>{const d=await (await (await navigator.storage.getDirectory()).getDirectoryHandle("FakeAppFolder")).getDirectoryHandle("Data"),n=[];for await(const[k]of d.entries())n.push(k);return n});if(!dd.includes("expense-builder-data.json"))throw"no Data/expense-builder-data.json: "+dd});
 await step("parameters: add custom place + distance",async()=>{await p.click('#topnav [data-v="params"]');await p.fill("#plName","Hotel – Fake Inn");await p.fill("#plAddr","FAKE test place");await p.click("#plAdd");
  await p.fill("#xA","Hotel – Fake Inn");await p.fill("#xB","East Lab – Main");await p.fill("#xMi","53");await p.fill("#xNote","fake test");await p.click("#xAdd");if(!(await p.textContent("#ovT")).includes("53"))throw"override"});
 await step("employees & routes: fake profile + route",async()=>{await p.click('#topnav [data-v="people"]');await p.fill("#pName","Test Employee Alpha");await p.selectOption("#pDept","South Clinic");await p.click("#pAdd");
  await p.fill("#rName","South Clinic to Central");await p.fill("#rStart","South Clinic – Main");await p.fill("#rEnd","Central Office – Main");await p.fill("#rPurp","Off site coverage (test)");await p.click("#rAdd");if(!(await p.textContent("#rtT")).includes("18.59"))throw"route miles"});
 await step("mileage: fill fake form",async()=>{await p.click('#topnav [data-v="mileage"]');const id=await p.$eval("#mEmpSel",s=>[...s.options].find(o=>o.text==="Test Employee Alpha").value);await p.selectOption("#mEmpSel",id);
  if(await p.inputValue("#mCode")!=="300")throw"dept code";await p.fill("#m-date-0","2026-10-20");await p.press("#m-date-0","Tab");await p.selectOption("#mRouteSel",{label:"South Clinic to Central"});await p.click("#mRouteAddRT");
  await p.fill("#m-date-2","2026-10-21");await p.fill("#m-start-2","Hotel – Fake Inn");await p.press("#m-start-2","Tab");await p.fill("#m-end-2","East Lab – Main");await p.press("#m-end-2","Tab");await p.fill("#m-purp-2","Commute from hotel (test)");await p.press("#m-purp-2","Tab");
  await p.click("#mAdd");await p.fill("#m-date-3","2026-10-22");await p.fill("#m-start-3","Fake Office");await p.press("#m-start-3","Tab");await p.fill("#m-end-3","West Depot – Main");await p.press("#m-end-3","Tab");
  if(!(await p.textContent("#mVal")).includes("Row 4: miles missing"))throw"unknown route should be flagged";await p.fill("#m-miles-3","12.5");await p.press("#m-miles-3","Tab");await p.fill("#m-purp-3","Training (test)");await p.press("#m-purp-3","Tab");
  const mi=await p.textContent("#mTotMi"),d=await p.textContent("#mTotD");if(mi!=="102.68"||d!=="$78.04")throw mi+" "+d;
  await p.fill("#mNotes","FAKE test note: hotel commute because no hotels in town.");await p.press("#mNotes","Tab");await p.setViewportSize({width:1300,height:1500});await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:out+"/screenshot-mileage.png"});await p.setViewportSize({width:1300,height:1000})});
 const pdfOut=async(name)=>{const b=await p.evaluate(()=>Array.from(window.__lastPdf.bytes));fs.writeFileSync(out+"/"+name,Buffer.from(b))};
 await step("mileage: finalize with NO signature file -> unsigned PDF + notice",async()=>{await p.click("#mFinal");await p.waitForSelector("#mOut:has-text('Saved')",{timeout:15000});await pdfOut("test-mileage.pdf");if(!(await p.textContent("#mOut")).includes("Made unsigned"))throw"no unsigned notice";
  const f=await p.evaluate(async()=>{const h=window.data?null:null;const d=await (await (await navigator.storage.getDirectory()).getDirectoryHandle("FakeAppFolder")).getDirectoryHandle("History");const n=[];for await(const[k,v]of d.entries())if(v.kind==="directory")for await(const[k2]of v.entries())n.push(k+"/"+k2);return n});if(!f.some(x=>/^2026\/Mileage_Test_Employee_Alpha_20261020-20261022_.*\.pdf$/.test(x)))throw f});
 // v1.4.0 helpers (FAKE signature only)
 const {execFileSync}=require("child_process");
 const pdfImgs=f=>execFileSync("pdfimages",["-list",f]).toString().trim().split("\n").slice(2).filter(l=>/^\s*\d+\s+\d+\s+image\s/.test(l));
 const dumpStorage=p=>p.evaluate(async()=>{const out={ls:{},idb:{},files:{}};
  for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);out.ls[k]=localStorage.getItem(k)}
  try{const db=await new Promise((res,rej)=>{const r=indexedDB.open("expense-builder");r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
   const keys=await new Promise(res=>{const q=db.transaction("h").objectStore("h").getAllKeys();q.onsuccess=()=>res(q.result)});
   for(const k of keys){const v=await new Promise(res=>{const q=db.transaction("h").objectStore("h").get(k);q.onsuccess=()=>res(q.result)});out.idb[k]=v&&v.kind?`handle:${v.kind}:${v.name}`:JSON.stringify(v)}}catch(e){out.idb.error=String(e)}
  const walk=async(d,pre)=>{for await(const[k,v] of d.entries()){if(v.kind==="directory")await walk(v,pre+k+"/");else{const f=await v.getFile();const b=new Uint8Array(await f.arrayBuffer());let t="";if(/\.(json|txt)$/i.test(k))t=new TextDecoder().decode(b);out.files[pre+k]={size:b.length,text:t}}}};
  await walk(await navigator.storage.getDirectory(),"");return out});
 const sigLeak=async(p,label)=>{const d=await dumpStorage(p),bad=[];const sigKeys=/"sigImg"|"sigPath"|"signature"|"sigData"/;
  for(const[k,v] of Object.entries(d.ls))if(sigKeys.test(v)||/data:image\/(png|jpeg)/.test(v))bad.push("localStorage "+k);
  if(Object.keys(d.idb).some(k=>k!=="dir"&&k!=="ddir"))bad.push("IndexedDB keys "+Object.keys(d.idb));
  for(const[k,v] of Object.entries(d.idb))if(typeof v==="string"&&(sigKeys.test(v)||/data:image/.test(v)))bad.push("IndexedDB "+k);
  for(const[k,v] of Object.entries(d.files)){if(/(^|\/)Signature(\/|$)/i.test(k)||/signature/i.test(k.split("/").pop()))bad.push("file "+k);
   if(v.text&&(sigKeys.test(v.text)||/data:image\/(png|jpeg)/.test(v.text)))bad.push("json "+k)}
  const mem=await p.evaluate(()=>({sig:SIG,for:SIGFOR}));if(mem.sig)bad.push("in-memory SIG still set");
  if(bad.length)throw label+": "+bad.join(", ");return Object.keys(d.files).sort()};
 await step("signature (v1.4.0): pick fake signature on the EXPENSE form, cleaned up, kept in memory only",async()=>{await p.click('#topnav [data-v="expense"]');await p.setInputFiles("#eSigFile",__dirname+"/fixtures/fake-signature.jpg");await p.waitForSelector("#sigEd:not([hidden])");
  const info=await p.textContent("#seInfo");await p.screenshot({path:out+"/screenshot-signature-editor.png"});await p.click("#seSave");await p.waitForTimeout(500);
  const st=await p.evaluate(async()=>{const im=document.querySelector("#eSigPrev");const bmp=await createImageBitmap(await (await fetch(im.src)).blob());const c=new OffscreenCanvas(bmp.width,bmp.height),g=c.getContext("2d");g.drawImage(bmp,0,0);return{w:bmp.width,h:bmp.height,corner:g.getImageData(1,1,1,1).data[3],hidden:im.hidden,for:SIGFOR,note:document.querySelector("#eSigner").textContent}});
  if(st.corner!==0)throw"corner not transparent "+JSON.stringify(st);if(st.w/st.h<2)throw"not cropped "+JSON.stringify(st);if(st.hidden||st.for!=="expense")throw JSON.stringify(st);
  if(!(await p.textContent("#eSigner")).includes("ready for this document only"))throw"note";
  await sigLeak(p,"before finalize").catch(e=>{if(!/in-memory SIG still set/.test(String(e))||String(e).split(", ").length>1)throw e});console.log("   signature",st.w+"x"+st.h,"|",info)});
 await step("expense: fill fake form with receipts",async()=>{await p.click('#topnav [data-v="expense"]');await p.fill("#eName","Test Employee Alpha");await p.press("#eName","Tab");await p.fill("#eDesc","FAKE test: PTO coverage off site (sample data)");await p.press("#eDesc","Tab");
  const rows=[["2026-10-20","Fake Inn – 1 night","116.59"],["2026-10-21","Fake Diner meal","46"],["2026-10-21","Fake Taxi","12.35"],["2026-10-22","Fake Parking","9.42"]];
  for(let i=0;i<rows.length;i++){if(i>=3)await p.click("#eAdd");await p.fill(`#e-date-${i}`,rows[i][0]);await p.fill(`#e-desc-${i}`,rows[i][1]);await p.fill(`#e-amt-${i}`,rows[i][2]);await p.press(`#e-amt-${i}`,"Tab")}
  await p.setInputFiles('#eTbl tr[data-i="0"] input[type=file]',__dirname+"/fixtures/fake-receipt.png");await p.waitForTimeout(400);await p.setInputFiles('#eTbl tr[data-i="3"] input[type=file]',__dirname+"/fixtures/fake-receipt.pdf");await p.waitForTimeout(400);
  await p.setInputFiles('#eTbl tr[data-i="1"] input[type=file]',__dirname+"/fixtures/fake-receipt-rotated.heic");await p.waitForSelector('#eTbl tr[data-i="1"] .att',{timeout:20000});
  await p.setInputFiles('#eTbl tr[data-i="2"] input[type=file]',__dirname+"/fixtures/fake-receipt-multi.heic");await p.waitForSelector('#eTbl tr[data-i="2"] .att',{timeout:20000});
  if(!(await p.textContent('#eTbl tr[data-i="1"]')).includes("fake-receipt-rotated.jpg"))throw"heic chip";
  await p.selectOption("#eLine","manager");const t=await p.textContent("#eTot");if(t!=="$184.36")throw t;await p.screenshot({path:out+"/screenshot-expense.png",fullPage:true})});
 await step("expense: finalize -> signed PDF with receipts appended",async()=>{await p.click("#eFinal");await p.waitForSelector("#eOut:has-text('Saved')",{timeout:30000});await pdfOut("test-expense.pdf");if((await p.textContent("#eOut")).includes("unsigned"))throw"should be signed";const im=pdfImgs(out+"/test-expense.pdf");if(im.length!==4||!im.some(l=>/^\s*1\s+\d+\s+image\s+1200\s+323\s/.test(l)))throw"expected 3 receipt images + the 1200x323 signature image in PDF: "+im.join(" / ");console.log("   images in signed expense PDF:",im.length)});
 await step("signature (v1.4.0): cleared after finalize; nothing saved in json, backups, localStorage, IndexedDB or folders",async()=>{await p.waitForTimeout(800);
  const files=await sigLeak(p,"after expense finalize");if(files.some(f=>/Signature/i.test(f)))throw files;if(!files.some(f=>/^FakeAppFolder\/backups\/.*\.json$/.test(f))&&!files.some(f=>/backups\//.test(f)))console.log("   (no backup yet:",files.join(", "),")");
  if(!(await p.evaluate(()=>document.querySelector("#eSigPrev").hidden)))throw"preview still shown";console.log("   files checked:",files.length)});
 await step("signature (v1.4.0): unsigned mileage PDF has no signature image (compare later with signed one)",async()=>{console.log("   images in unsigned mileage PDF:",pdfImgs(out+"/test-mileage.pdf").length)});
 await step("expense: export xlsx",async()=>{const[d]=await Promise.all([p.waitForEvent("download"),p.click("#eXlsx")]);await d.saveAs(out+"/test-expense.xlsx")});
 await step("receipts copied to Receipts/",async()=>{const n=await p.evaluate(async()=>{const walk=async(d,pre)=>{let o=[];for await(const[k,v]of d.entries())o=v.kind==="directory"?o.concat(await walk(v,pre+k+"/")):o.concat(pre+k);return o};return walk(await (await (await navigator.storage.getDirectory()).getDirectoryHandle("FakeAppFolder")).getDirectoryHandle("Receipts"),"")});if(n.length!==6||n.filter(x=>/\.heic$/.test(x)).length!==2||n.filter(x=>/\.jpg$/.test(x)).length!==2)throw n});
 await step("history lists both + reload keeps data",async()=>{await p.reload();await p.waitForTimeout(800);await p.click('#topnav [data-v="history"]');const t=await p.textContent("#hT");if(!t.includes("$78.04")||!t.includes("$184.36"))throw t;await p.screenshot({path:out+"/screenshot-history.png",fullPage:true})});
 await step("validation blocks bad expense",async()=>{await p.click('#topnav [data-v="expense"]');await p.click("#eAdd");const i=(await p.$$("#eTbl tbody tr")).length-1;await p.fill(`#e-date-${i}`,"2099-01-01");await p.fill(`#e-amt-${i}`,"-5");await p.press(`#e-amt-${i}`,"Tab");
  const v=await p.textContent("#eVal");if(!v.includes("future")||!v.includes("above 0"))throw v;await p.click('#eTbl tbody tr:last-child button[data-a="del"]')});
 await step("params + help screenshots",async()=>{await p.click('#topnav [data-v="params"]');await p.screenshot({path:out+"/screenshot-params.png",fullPage:true});await p.click('#topnav [data-v="help"]');await p.screenshot({path:out+"/screenshot-help.png"})});
 // 3) v1.2.1 Data/ layout (FAKE data only): Data/ wins; old layout (root data file only) loads from root, then saves into Data/, root file untouched
 const rd=async(p,path)=>p.evaluate(async path=>{let d=await navigator.storage.getDirectory();const ps=path.split("/"),n=ps.pop();for(const x of ps)d=await d.getDirectoryHandle(x);return(await (await d.getFileHandle(n)).getFile()).text()},path);
 const lsDir=async(p,path)=>p.evaluate(async path=>{let d=await navigator.storage.getDirectory();for(const x of path.split("/"))d=await d.getDirectoryHandle(x);const n=[];for await(const[k]of d.entries())n.push(k);return n.sort()},path);
 const mkOld=async(p,folder,root,inData)=>{await p.evaluate(async({folder,root,inData})=>{const r=await navigator.storage.getDirectory(),d=await r.getDirectoryHandle(folder,{create:true});
   const put=async(dd,n,t)=>{const w=await (await dd.getFileHandle(n,{create:true})).createWritable();await w.write(t);await w.close()};
   if(root)await put(d,"expense-builder-data.json",JSON.stringify(root));if(inData)await put(await d.getDirectoryHandle("Data",{create:true}),"expense-builder-data.json",JSON.stringify(inData));window.__testFolderName=folder},{folder,root,inData})};
 const fakeData=(who)=>({schema:1,settings:{},employees:[{id:"f"+who,name:"Fake "+who}],routes:[],history:[],audit:[],drafts:{}});
 const names=async p=>p.evaluate(()=>data.employees.map(e=>e.name).join("|"));
 {const c3=await b.newContext({acceptDownloads:true}),q=await c3.newPage(),e3=[];q.on("pageerror",e=>e3.push(String(e)));q.on("dialog",d=>d.accept());
  await q.addInitScript(()=>{window.__testPickDir=async()=>{const r=await navigator.storage.getDirectory();return r.getDirectoryHandle(window.__testFolderName||"FakeNew",{create:true})}});
  await q.goto(`http://localhost:${TPORT()}/`);
  await step("Data/: new folder saves its data file in Data/, not at the root",async()=>{await q.click("#bFolder2");await q.waitForTimeout(600);const r=await lsDir(q,"FakeNew");if(!r.includes("Data")||r.includes("expense-builder-data.json"))throw r;const d=await lsDir(q,"FakeNew/Data");if(!d.includes("expense-builder-data.json"))throw d});
  await step("Data/: old layout (root data file only) loads the root file and copies it into Data/; root left as is",async()=>{await mkOld(q,"FakeOld",fakeData("Root"),null);const before=await rd(q,"FakeOld/expense-builder-data.json");
   await q.click("#bFolder");await q.waitForTimeout(900);const n=await names(q);if(n!=="Fake Root")throw"loaded: "+n;
   const d=await lsDir(q,"FakeOld/Data");if(!d.includes("expense-builder-data.json"))throw"not saved to Data/: "+d;
   if(!JSON.parse(await rd(q,"FakeOld/Data/expense-builder-data.json")).employees.some(e=>e.name==="Fake Root"))throw"Data/ copy lacks root data";
   if(await rd(q,"FakeOld/expense-builder-data.json")!==before)throw"root file changed"});
  await step("Data/: when Data/ has a data file, it wins over the root file",async()=>{await mkOld(q,"FakeBoth",fakeData("Root"),fakeData("Data"));
   await q.click("#bFolder");await q.waitForTimeout(900);const n=await names(q);if(n!=="Fake Data")throw"loaded: "+n});
  await step("Data/: reload reconnects to the same folder and loads Data/",async()=>{await q.reload();await q.waitForTimeout(900);const n=await names(q);if(n!=="Fake Data")throw"loaded: "+n;if(e3.length)throw e3.join("\n")});
  await c3.close()}
 // 4) v1.3.0 two-folder layout (FAKE data only): app folder = History/, Signature/, backups/; data folder = data json at its root + Receipts/
 const walk=async(p,path)=>p.evaluate(async path=>{let d=await navigator.storage.getDirectory();for(const x of path.split("/").filter(Boolean))d=await d.getDirectoryHandle(x);const w=async(d,pre)=>{let o=[];for await(const[k,v]of d.entries())o=v.kind==="directory"?o.concat(await w(v,pre+k+"/")):o.concat(pre+k);return o};return(await w(d,"")).sort()},path);
 const seed=async(p,path,who)=>p.evaluate(async({path,who})=>{let d=await navigator.storage.getDirectory();const ps=path.split("/"),n=ps.pop();for(const x of ps)d=await d.getDirectoryHandle(x,{create:true});const w=await (await d.getFileHandle(n,{create:true})).createWritable();
   await w.write(JSON.stringify({schema:1,settings:{},employees:[{id:"f"+who,name:"Fake "+who}],routes:[],history:[],audit:[],drafts:{}}));await w.close()},{path,who});
 const exists=async(p,path)=>(await walk(p,path.split("/").slice(0,-1).join("/"))).includes(path.split("/").pop());
 {const c4=await b.newContext({acceptDownloads:true}),q=await c4.newPage(),e4=[];q.on("pageerror",e=>e4.push(String(e)));q.on("dialog",d=>d.accept());
  await q.addInitScript(()=>{window.__testPickDir=async()=>{const r=await navigator.storage.getDirectory();return r.getDirectoryHandle(window.__tApp||"T_App",{create:true})};window.__testPickDataDir=async()=>{const r=await navigator.storage.getDirectory();return r.getDirectoryHandle(window.__tData||"T_Data",{create:true})}});
  await q.goto(`http://localhost:${TPORT()}/`);
  await step("two folders: banner asks for both folders at first",async()=>{const t=await q.textContent("#setupMsg");if(!/app folder/.test(t)||!/data folder/.test(t))throw t;if(await q.isHidden("#bDataFolder2"))throw"no data folder button"});
  await step("two folders: pick app folder -> banner asks for the data folder",async()=>{await q.click("#bFolder2");await q.waitForTimeout(600);if(await q.isHidden("#setup"))throw"banner hidden";const t=await q.textContent("#setupMsg");if(!/pick the data folder/i.test(t))throw t;
   const a=await lsDir(q,"T_App");for(const k of["Data","Receipts","History","backups"])if(!a.includes(k))throw"app folder: "+a});
  await step("two folders: pick data folder -> data json at data folder root, banner hidden",async()=>{await q.click("#bDataFolder2");await q.waitForTimeout(800);
   const d=await lsDir(q,"T_Data");if(!d.includes("expense-builder-data.json")||!d.includes("Receipts"))throw"data folder: "+d;
   if(!(await q.isHidden("#setup")))throw"banner still shown: "+await q.textContent("#setupMsg");const st=await q.textContent("#folderSt");if(!st.includes("Data folder: T_Data"))throw st});
  await step("two folders: receipts land in the data folder's Receipts/, not the app folder",async()=>{await q.click('#topnav [data-v="expense"]');await q.fill("#eName","Fake Receipt Owner");await q.press("#eName","Tab");
   await q.setInputFiles('#eTbl tr[data-i="0"] input[type=file]',__dirname+"/fixtures/fake-receipt.png");await q.waitForTimeout(500);await q.press("#eName","Tab");await q.waitForTimeout(800);
   const dr=await walk(q,"T_Data/Receipts");if(dr.length!==1)throw"data Receipts: "+dr;const ar=await walk(q,"T_App/Receipts");if(ar.length)throw"app Receipts got files: "+ar});
  await step("two folders: reload reconnects both folders (OPFS grants without prompt)",async()=>{await q.reload();await q.waitForTimeout(900);const v=await q.textContent("#ver");if(!v.includes("app folder: T_App")||!v.includes("data folder: T_Data"))throw v});
  // fallbacks, each in fresh folders; order: data root -> data Data/ -> app Data/ -> app root
  const scen=async(tag,files)=>{await q.evaluate(t=>{window.__tApp=t+"_App";window.__tData=t+"_Data"},tag);for(const[where,who]of files)await seed(q,`${tag}_${where}/expense-builder-data.json`,who);
   await q.click("#bFolder");await q.waitForTimeout(700);await q.click("#bDataFolder");await q.waitForTimeout(900);return names(q)};
  const snap=async(tag,list)=>{const o={};for(const w of list)o[w]=await rd(q,`${tag}_${w}/expense-builder-data.json`).catch(()=>null);return JSON.stringify(o)};
  const all=["Data","Data/Data","App","App/Data"];
  await step("fallback: data folder root wins over everything",async()=>{const n=await scen("F1",[["Data","DRoot"],["Data/Data","DSub"],["App/Data","ASub"],["App","ARoot"]]);if(n!=="Fake DRoot")throw"loaded: "+n});
  await step("fallback: data folder's Data/ subfolder next; copied to data root, old copies untouched",async()=>{for(const[w,who]of [["Data/Data","DSub"],["App/Data","ASub"],["App","ARoot"]])await seed(q,`F2_${w}/expense-builder-data.json`,who);
   const before=await snap("F2",all.filter(x=>x!=="Data"));await q.evaluate(()=>{window.__tApp="F2_App";window.__tData="F2_Data"});
   await q.click("#bFolder");await q.waitForTimeout(700);await q.click("#bDataFolder");await q.waitForTimeout(900);const n=await names(q);if(n!=="Fake DSub")throw"loaded: "+n;
   const root=JSON.parse(await rd(q,"F2_Data/expense-builder-data.json"));if(!root.employees.some(e=>e.name==="Fake DSub"))throw"not copied to data root";
   if(await snap("F2",all.filter(x=>x!=="Data"))!==before)throw"an old copy changed"});
  await step("fallback: app folder's Data/ subfolder next",async()=>{const n=await scen("F3",[["App/Data","ASub"],["App","ARoot"]]);if(n!=="Fake ASub")throw"loaded: "+n;
   const root=JSON.parse(await rd(q,"F3_Data/expense-builder-data.json"));if(!root.employees.some(e=>e.name==="Fake ASub"))throw"not copied to data root"});
  await step("fallback: app folder root last (old layout)",async()=>{for(const[w,who]of [["App","ARoot"]])await seed(q,`F4_${w}/expense-builder-data.json`,who);const before=await rd(q,"F4_App/expense-builder-data.json");
   await q.evaluate(()=>{window.__tApp="F4_App";window.__tData="F4_Data"});await q.click("#bFolder");await q.waitForTimeout(700);await q.click("#bDataFolder");await q.waitForTimeout(900);const n=await names(q);if(n!=="Fake ARoot")throw"loaded: "+n;
   const root=JSON.parse(await rd(q,"F4_Data/expense-builder-data.json"));if(!root.employees.some(e=>e.name==="Fake ARoot"))throw"not copied to data root";
   if(await rd(q,"F4_App/expense-builder-data.json")!==before)throw"app root copy changed"});
  await step("fallback: the current layout (app = old tool folder, data = json at data root) loads the data root",async()=>{const n=await scen("F5",[["Data","DRoot"],["App","ARoot"]]);if(n!=="Fake DRoot")throw"loaded: "+n;
   const a=await lsDir(q,"F5_App");if(a.includes("Data"))throw"created Data/ in app folder: "+a});
  await step("two folders: no page errors",async()=>{if(e4.length)throw e4.join("\n")});
  await c4.close()}
 // 5) v1.4.0 one-time signatures (FAKE data only): drawn signature, tab switch clears, old saved signature fields scrubbed on load
 {const c5=await b.newContext({acceptDownloads:true}),q=await c5.newPage(),e5=[];q.on("pageerror",e=>e5.push(String(e)));q.on("dialog",d=>d.accept());q.on("popup",pp=>pp.close().catch(()=>{}));
  await q.addInitScript(()=>{window.__testPickDir=async()=>{const r=await navigator.storage.getDirectory();return r.getDirectoryHandle("SigApp",{create:true})};window.__testPickDataDir=async()=>{const r=await navigator.storage.getDirectory();return r.getDirectoryHandle("SigData",{create:true})}});
  await q.goto(`http://localhost:${TPORT()}/`);
  await step("signature: old data with saved signature fields is scrubbed on load; saved copies are clean",async()=>{
   await q.evaluate(async()=>{const r=await navigator.storage.getDirectory(),d=await r.getDirectoryHandle("SigData",{create:true});
    const old={schema:1,settings:{signer:"Fake Signer",sigPath:"Signature/signature.png",sigImg:"data:image/png;base64,RkFLRVNJRw=="},employees:[{id:"e1",name:"Fake Person",dept:"",signature:"data:image/png;base64,RkFLRVNJRw=="}],routes:[],history:[],audit:[],drafts:{}};
    const w=await (await d.getFileHandle("expense-builder-data.json",{create:true})).createWritable();await w.write(JSON.stringify(old));await w.close();
    localStorage["expense-builder-data"]=JSON.stringify(old)});
   await q.reload();await q.waitForTimeout(600);
   await q.click("#bFolder2");await q.waitForTimeout(600);await q.click("#bDataFolder2");await q.waitForTimeout(900);
   const t=await q.evaluate(async()=>{const d=await (await navigator.storage.getDirectory()).getDirectoryHandle("SigData");return(await (await d.getFileHandle("expense-builder-data.json")).getFile()).text()});
   const o=JSON.parse(t);if(o.settings.signer!=="Fake Signer"||!o.employees.some(e=>e.name==="Fake Person"))throw"old data not loaded";
   if(/sigImg|sigPath|signature|data:image/.test(t))throw"saved data still has signature fields";
   const l=await q.evaluate(()=>localStorage["expense-builder-data"]);if(/sigImg|sigPath|signature|data:image/.test(l))throw"localStorage still has signature fields";
   if(await q.$("#sSigFile"))throw"Parameters still has a stored-signature picker"});
  const fillMileage=async()=>{await q.click('#topnav [data-v="mileage"]');const opt=await q.$eval("#mEmpSel",s=>[...s.options].find(o=>o.text==="Fake Person").value);await q.selectOption("#mEmpSel",opt);
   await q.fill("#m-date-0","2026-10-20");await q.press("#m-date-0","Tab");await q.fill("#m-start-0","South Clinic – Main");await q.press("#m-start-0","Tab");await q.fill("#m-end-0","Central Office – Main");await q.press("#m-end-0","Tab");await q.fill("#m-purp-0","Test");await q.press("#m-purp-0","Tab");await q.selectOption("#mDept","South Clinic")};
  await step("signature: draw a signature on the mileage form, finalize -> signed PDF, then cleared",async()=>{await fillMileage();
   await q.click("#mSigDraw");await q.waitForSelector("#sigDraw:not([hidden])");const box=await q.locator("#dwCanvas").boundingBox();
   await q.mouse.move(box.x+40,box.y+120);await q.mouse.down();for(let i=1;i<=30;i++)await q.mouse.move(box.x+40+i*12,box.y+120+Math.sin(i/2)*50);await q.mouse.up();
   await q.click("#dwUse");await q.waitForTimeout(300);if(await q.evaluate(()=>SIGFOR)!=="mileage")throw"drawn signature not kept";
   await q.click("#mFinal");try{await q.waitForSelector("#mOut:has-text('Saved')",{timeout:15000})}catch(e){throw "mOut: "+await q.textContent("#mOut")+" | val: "+await q.textContent("#mVal")+" | name: "+await q.inputValue("#mName")}
   const b=await q.evaluate(()=>Array.from(window.__lastPdf.bytes));fs.writeFileSync(out+"/test-mileage-drawn-signed.pdf",Buffer.from(b));
   const signed=pdfImgs(out+"/test-mileage-drawn-signed.pdf").length,unsigned=pdfImgs(out+"/test-mileage.pdf").length;if(signed!==unsigned+1)throw`signed mileage images ${signed} vs unsigned ${unsigned}`;
   if(!(await q.textContent("#mOut")).includes("signature was cleared"))throw await q.textContent("#mOut");
   await q.waitForTimeout(800);await sigLeak(q,"after drawn mileage finalize")});
  await step("signature: switching tabs before Finalize clears the signature",async()=>{await q.click('#topnav [data-v="expense"]');await q.setInputFiles("#eSigFile",__dirname+"/fixtures/fake-signature.jpg");await q.waitForSelector("#sigEd:not([hidden])");await q.click("#seSave");await q.waitForTimeout(300);
   if(await q.evaluate(()=>SIGFOR)!=="expense")throw"not set";await q.click('#topnav [data-v="mileage"]');await q.waitForTimeout(200);if(await q.evaluate(()=>SIG))throw"signature kept after tab switch"});
  await step("signature: reload does not bring any signature back",async()=>{await q.reload();await q.waitForTimeout(900);if(await q.evaluate(()=>SIG))throw"signature after reload";await sigLeak(q,"after reload");if(e5.length)throw e5.join("\n")});
  await c5.close()}
 await step("no page errors",async()=>{if(errs.length)throw errs.join("\n")});
 await b.close();srv.close();console.log(fails?fails+" FAILED":"all passed");process.exit(fails?1:0)})();
