const {PDFDocument,StandardFonts}=require('pdf-lib'),fs=require('fs');
(async()=>{const d=await PDFDocument.create(),f=await d.embedFont(StandardFonts.Helvetica),p=d.addPage([612,792]);
['FAKE TEST RECEIPT (PDF)','Sample Parking Garage (fake)','Parking 10/22/2026  $9.42','NOT A REAL RECEIPT'].forEach((t,i)=>p.drawText(t,{x:60,y:700-i*24,size:16,font:f}));
fs.writeFileSync(__dirname+'/fake-receipt.pdf',await d.save())})();
