// Builds ../ExpenseBuilder.html from src.html + engine.js + app.js and the bundled libraries.
// Organization details are NOT built in: places, distances and the organization name are set in the app (Parameters)
// or loaded from sample files. See README.md.
const VERSION="1.5.1";
const fs=require("fs"),path=require("path"),d=__dirname,b64=f=>fs.readFileSync(f).toString("base64");
const P=new Intl.DateTimeFormat("en-US",{year:"numeric",month:"2-digit",day:"2-digit",hour:"numeric",minute:"2-digit",hour12:true}).formatToParts(new Date()).reduce((o,x)=>(o[x.type]=x.value,o),{});
const BUILD=P.year+"-"+P.month+"-"+P.day+" "+P.hour+":"+P.minute+" "+P.dayPeriod;
const pick=(a,b)=>fs.existsSync(d+"/"+a)?d+"/"+a:d+"/"+b;
const csv=fs.readFileSync(pick("sites.csv","sites.example.csv"),"utf8").trim().split("\n").slice(1).filter(Boolean).map(l=>{const m=l.match(/^(.*?),"?(.*?)"?$/);return{name:m[1],addr:m[2]}});
let s=fs.readFileSync(d+"/src.html","utf8");const rep=(k,v)=>{if(!s.includes(k))throw k;s=s.replace(k,()=>v)};
rep("/*PDFLIB*/",fs.readFileSync(require.resolve("pdf-lib/dist/pdf-lib.min.js",{paths:[d]}),"utf8"));
rep("/*DIST*/",fs.readFileSync(pick("mileageLookup.json","mileageLookup.example.json"),"utf8"));rep("/*SITES*/",JSON.stringify(csv));
rep("/*HYPARQUET*/",fs.readFileSync(d+"/vendor/hyparquet-bundle.js","utf8"));
rep("/*LIBHEIF*/",fs.readFileSync(require.resolve("libheif-js/libheif-wasm/libheif-bundle.js",{paths:[d]}),"utf8"));rep("/*TPL*/",b64(d+"/template-mileage.pdf"));
rep("/*APP*/","const APP_VERSION="+JSON.stringify(VERSION)+",APP_BUILD="+JSON.stringify(BUILD)+";\n"+fs.readFileSync(d+"/engine.js","utf8")+"\n"+fs.readFileSync(d+"/app.js","utf8"));
fs.writeFileSync(d+"/../ExpenseBuilder.html",s);console.log("built v"+VERSION,BUILD,s.length,"bytes");
