// Draws a neutral mileage reimbursement form with the same layout as the original template.
const {PDFDocument,StandardFonts,rgb}=require(process.env.DEPS+"/pdf-lib");const fs=require("fs");
(async()=>{const d=await PDFDocument.create(),p=d.addPage([612,792]);
const B=await d.embedFont(StandardFonts.HelveticaBold),F=await d.embedFont(StandardFonts.Helvetica);
const grey=rgb(0.85,0.85,0.85),blk=rgb(0,0,0);
const rect=(x,y,w,h,fill)=>p.drawRectangle({x,y,width:w,height:h,color:fill,borderWidth:0});
const center=(f,t,cx,y,s)=>p.drawText(t,{x:cx-f.widthOfTextAtSize(t,s)/2,y,size:s,font:f});
const right=(f,t,rx,y,s)=>p.drawText(t,{x:rx-f.widthOfTextAtSize(t,s),y,size:s,font:f});
center(B,"MILEAGE REIMBURSEMENT FORM",306,792-43.09+3.2,14);
right(B,"NAME:",108.95,792-90.55+4.2,12);
right(B,"DEPARTMENT:",108.8,792-118.14+4.2,12);
// shaded bands: header, total row, and the small bands under the table
rect(50.16,594,511.2,27.72,rgb(0.753,0.753,0.753));rect(50.16,152.4,511.2,27.72,rgb(0.89,0.89,0.89));
// underline after NAME: and DEPARTMENT:
p.drawLine({start:{x:111,y:700},end:{x:520,y:700},thickness:0.6,color:blk});p.drawLine({start:{x:111,y:672.5},end:{x:520,y:672.5},thickness:0.6,color:blk});
const lines="111 152.16 0.6 469.2 re;111 96.96 0.6 28.201 re;111.6 124.56 57.48 0.6 re;111.6 96.96 57.48 0.6 re;168.48 152.16 0.6 469.2 re;168.48 96.96 0.6 27.6 re;288.96 152.16 0.599 469.2 re;409.44 152.16 0.6 469.2 re;409.44 96.96 0.6 28.201 re;410.04 124.56 151.56 0.6 re;410.04 96.96 151.56 0.6 re;49.44 152.16 0.6 469.8 re;50.04 152.16 511.56 0.599 re;50.04 179.76 511.56 0.6 re;50.04 207.36 511.56 0.6 re;50.04 234.96 511.56 0.599 re;50.04 262.56 511.56 0.6 re;50.04 290.16 511.56 0.6 re;50.04 317.76 511.56 0.599 re;50.04 345.36 511.56 0.6 re;50.04 372.96 511.56 0.6 re;50.04 400.56 511.56 0.599 re;50.04 428.16 511.56 0.6 re;50.04 455.76 511.56 0.6 re;50.04 483.36 511.56 0.599 re;50.04 510.96 511.56 0.6 re;50.04 538.56 511.56 0.6 re;50.04 566.16 511.56 0.599 re;50.04 593.76 511.56 0.6 re;50.04 621.36 511.56 0.6 re;561 152.16 0.6 469.2 re;561 96.96 0.6 27.6 re".split(";");
for(const l of lines){const [x,y,w,h]=l.replace(" re","").split(" ").map(Number);rect(x,y,w,h,blk)}
center(B,"Date",77.9,792-191.7+4.3,11);center(B,"Miles",139.8,792-191.7+4.3,11);center(B,"Start",228.5,792-191.97+4.3,11);
center(B,"End",349.1,792-191.7+4.3,11);center(B,"Purpose",483.7,792-190.6+4.3,11);
center(B,"TOTAL",79.6,792-634.07+4.3,11);
p.drawText("TOTAL MILES",{x:37.6,y:792-681.13+3.5,size:10,font:B});
p.drawText("x  $0.725  =",{x:43.6,y:792-698.17+3.5,size:10,font:F});
p.drawText("DEPARTMENT CODE:",{x:298.7,y:792-689.58+3.5,size:10,font:B});
p.drawText("Supervisor Approval:___________________________________",{x:52.35,y:792-724.47+4.2,size:12,font:B});
p.drawText("Send the completed form to the person who handles reimbursements.",{x:62,y:792-742.24+3.5,size:9,font:F});
fs.writeFileSync(process.argv[2],await d.save());console.log("template written");})();
