const {JSDOM}=require('jsdom');
const fs=require('fs');
const path=require('path');
const zlib=require('zlib');
const R=path.resolve(__dirname,'..')+'/';
let fails=0, passes=0;
const check=(n,ok,extra)=>{ if(ok){passes++;console.log('PASS '+n);} else {fails++;console.log('FAIL '+n+(extra!==undefined?'  -> '+JSON.stringify(extra):''));} };
const wait=ms=>new Promise(r=>setTimeout(r,ms));

function makeDom(){
  return new JSDOM(fs.readFileSync(R+'public/sheet-cleaner.html','utf8'),{runScripts:'dangerously',url:'http://localhost/',
    beforeParse(w){
      w.TextEncoder=TextEncoder; w.TextDecoder=TextDecoder;
      w.URL.createObjectURL=()=>'blob:x'; w.URL.revokeObjectURL=()=>{};
      w.Blob=Blob;
    }});
}
function ev(win,s){ return win.eval(s); }
function click(el){ el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click',{bubbles:true})); }

function unzipBytes(buf){
  const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
  let e=-1;
  for(let i=buf.length-22;i>=0;i--){ if(dv.getUint32(i,true)===0x06054b50){e=i;break;} }
  const count=dv.getUint16(e+10,true);
  let p=dv.getUint32(e+16,true);
  const out=new Map();
  for(let i=0;i<count;i++){
    const method=dv.getUint16(p+10,true);
    const size=dv.getUint32(p+20,true);
    const nlen=dv.getUint16(p+28,true), elen=dv.getUint16(p+30,true), clen=dv.getUint16(p+32,true);
    const off=dv.getUint32(p+42,true);
    const name=new TextDecoder().decode(buf.subarray(p+46,p+46+nlen));
    const nl=dv.getUint16(off+26,true), el2=dv.getUint16(off+28,true);
    const start=off+30+nl+el2;
    const raw=buf.subarray(start,start+size);
    out.set(name,Buffer.from(method===0?raw:zlib.inflateRawSync(raw)));
    p+=46+nlen+elen+clen;
  }
  return out;
}
function unzipStored(buf){
  const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
  let e=-1;
  for(let i=buf.length-22;i>=0;i--){ if(dv.getUint32(i,true)===0x06054b50){e=i;break;} }
  const count=dv.getUint16(e+10,true);
  let p=dv.getUint32(e+16,true);
  const out=new Map();
  for(let i=0;i<count;i++){
    const method=dv.getUint16(p+10,true);
    const size=dv.getUint32(p+20,true);
    const nlen=dv.getUint16(p+28,true), elen=dv.getUint16(p+30,true), clen=dv.getUint16(p+32,true);
    const off=dv.getUint32(p+42,true);
    const name=new TextDecoder().decode(buf.subarray(p+46,p+46+nlen));
    const nl=dv.getUint16(off+26,true), el2=dv.getUint16(off+28,true);
    const start=off+30+nl+el2;
    const raw=buf.subarray(start,start+size);
    if(method!==0&&method!==8) throw new Error('method '+method+' '+name);
    out.set(name,new TextDecoder().decode(method===0?raw:zlib.inflateRawSync(raw)));
    p+=46+nlen+elen+clen;
  }
  return out;
}

(async()=>{
  let dom=makeDom(), win=dom.window, doc=win.document;
  const disp=sel=>ev(win,`getComputedStyle(document.querySelector('${sel}')).display`);
  const wouldWarn=()=>{ const e=new win.Event('beforeunload',{cancelable:true}); win.dispatchEvent(e); return e.defaultPrevented; };
  check('closing with no table does not warn',wouldWarn()===false);
  check('columns card hidden at start',disp('#colsCard')==='none',disp('#colsCard'));
  check('save card hidden at start',disp('#saveCard')==='none');
  check('undo starts disabled',doc.querySelector('#undoBtn').disabled===true);
  check('the money lists wait for a table',doc.querySelector('#mergeWrap').hidden===true&&doc.querySelector('#mergeRow').hidden===true);
  check('drop and keep start disabled',doc.querySelector('#dropPickedBtn').disabled&&doc.querySelector('#keepPickedBtn').disabled);

  click(doc.querySelector('#demoBtn'));
  const total=()=>ev(win,`(()=>{const m=matrix();const i=state.cols.filter(c=>c.on).findIndex(c=>c.orig===state.sumCol);return m.total?m.total[i]:null})()`);
  const rows=()=>ev(win,`matrix().body.filter(r=>!r.subtotal).length`);
  check('sample loads 12 rows',rows()===12,rows());
  check('sample grand total is 8930.5',total()===8930.5,total());
  check('preview has a pick column',doc.querySelectorAll('#preview th.pick').length===1);
  check('every data row has a pick box',doc.querySelectorAll('#preview input.pickBox').length===12,doc.querySelectorAll('#preview input.pickBox').length);
  check('save info names what is saved',/Only the cleaned table/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  check('the save note counts all 12 rows and the total row',/13 rows go into the saved file/.test(doc.querySelector('#saveInfo').textContent)&&!/filters hide/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  check('a file with no workbook names no lost formats',!/colours|Not copied/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  check('save name defaults to the file',doc.querySelector('#saveName').value==='sente-sales',doc.querySelector('#saveName').value);

  ev(win,`(()=>{const e=document.querySelector('#fFrom');e.value='2026-11-10';e.dispatchEvent(new Event('input'));})()`);
  check('date filter keeps 6 rows',rows()===6,rows());
  check('date filter total 3533.5',total()===3533.5,total());
  ev(win,`(()=>{const e=document.querySelector('#fFrom');e.value='';e.dispatchEvent(new Event('input'));const f=document.querySelector('#fFind');f.value='gcash';f.dispatchEvent(new Event('input'));})()`);
  await wait(250);
  check('find gcash keeps 3 rows',rows()===3,rows());
  check('the save note follows the filter',/The filters hide 9 rows\./.test(doc.querySelector('#saveInfo').textContent)&&/4 rows go into the saved file/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  ev(win,`(()=>{const f=document.querySelector('#fFind');f.value='';f.dispatchEvent(new Event('input'));})()`);
  await wait(250);
  check('clearing find restores 12 rows',rows()===12,rows());
  check('the save note clears the filter line',/13 rows go into the saved file/.test(doc.querySelector('#saveInfo').textContent)&&!/filters hide/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);

  const setSel=(sel,v)=>ev(win,`(()=>{const e=document.querySelector('${sel}');e.value='${v}';e.dispatchEvent(new Event('change'));})()`);
  setSel('#sumCol',String(ev(win,`state.headers.indexOf('Amount')`)));
  setSel('#groupCol',String(ev(win,`state.headers.indexOf('Payment')`)));
  const subs=()=>ev(win,`matrix().body.filter(r=>r.subtotal).map(r=>r.join('|'))`);
  let s=subs();
  check('three payment subtotals',s.length===3,JSON.stringify(s));
  check('Cash subtotal 6466',s.some(x=>/Subtotal · Cash/.test(x)&&/6466/.test(x)),JSON.stringify(s));
  check('GCash subtotal 964.5',s.some(x=>/Subtotal · GCash/.test(x)&&/964\.5/.test(x)),JSON.stringify(s));
  check('Maya subtotal 1500',s.some(x=>/Subtotal · Maya/.test(x)&&/1500/.test(x)),JSON.stringify(s));
  check('grand total stays 8930.5 with subtotals',total()===8930.5,total());

  setSel('#group2Col',String(ev(win,`state.headers.indexOf('Category')`)));
  s=subs();
  check('two-level adds outer totals',s.some(x=>/Subtotal · Cash total/.test(x)),JSON.stringify(s));
  check('two-level grand total stays 8930.5',total()===8930.5,total());
  check('two-level Cash total is 6466',s.some(x=>/Cash total/.test(x)&&/6466/.test(x)),JSON.stringify(s));
  setSel('#group2Col','-1');

  const hideFirst=()=>{ const b=doc.querySelector('#colList input[type=checkbox]'); b.checked=false; b.dispatchEvent(new win.Event('change',{bubbles:true})); };
  const stackBefore=ev(win,'undoStack.length');
  hideFirst();
  check('untick hides a column',ev(win,'state.cols.filter(c=>!c.on).length')===1);
  check('undo button enabled after a change',doc.querySelector('#undoBtn').disabled===false);
  check('the change added one undo step',ev(win,'undoStack.length')===stackBefore+1);
  click(doc.querySelector('#undoBtn'));
  check('undo shows the column again',ev(win,'state.cols.filter(c=>!c.on).length')===0);
  check('undo took one step back',ev(win,'undoStack.length')===stackBefore);

  const firstName=()=>ev(win,'state.cols[0].title');
  const firstBefore=firstName();
  ev(win,`(()=>{const t=document.querySelector('#colList input.title');t.value='When';t.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('rename changes the title',firstName()==='When');
  ev(win,`document.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}))`);
  check('Ctrl+Z undoes the rename',firstName()===firstBefore,firstName());

  const orderBefore=ev(win,'state.cols.map(c=>c.orig).join(",")');
  click(doc.querySelectorAll('#colList button[data-move="1"]')[0]);
  check('arrow moves a column',ev(win,'state.cols.map(c=>c.orig).join(",")')!==orderBefore);
  click(doc.querySelector('#undoBtn'));
  check('undo restores the column order',ev(win,'state.cols.map(c=>c.orig).join(",")')===orderBefore);

  const total0=total();
  ev(win,`(()=>{const b=[...document.querySelectorAll('#preview input.pickBox')].slice(0,2);for(const x of b){x.checked=true;x.dispatchEvent(new Event('change',{bubbles:true}));}})()`);
  check('pick status counts 2',/2 rows chosen/.test(doc.querySelector('#pickStatus').textContent),doc.querySelector('#pickStatus').textContent);
  click(doc.querySelector('#dropPickedBtn'));
  check('drop removes 2 rows',rows()===10,rows());
  check('drop lowers the total',total()!==total0,total());
  click(doc.querySelector('#undoBtn'));
  check('undo brings the rows back',rows()===12&&total()===total0,[rows(),total()]);

  ev(win,`(()=>{const x=document.querySelector('#preview input.pickBox');x.checked=true;x.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  click(doc.querySelector('#keepPickedBtn'));
  check('keep only leaves 1 row',rows()===1,rows());
  click(doc.querySelector('#undoBtn'));
  check('undo restores 12 rows after keep',rows()===12,rows());

  const cell=doc.querySelector('#preview tbody tr td[data-src]');
  const src=cell.getAttribute('data-src'), col=cell.getAttribute('data-col');
  const oldVal=ev(win,`state.rows[${src}][${col}]`);
  const totalBeforeEdit=total();
  cell.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
  const box=doc.querySelector('#preview input.cellEdit');
  check('double-click opens a cell box',!!box);
  box.value='2500.00';
  box.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  check('cell edit saves the new value',ev(win,`state.rows[${src}][${col}]`)==='2500.00',ev(win,`state.rows[${src}][${col}]`));
  click(doc.querySelector('#undoBtn'));
  check('undo restores the old cell',ev(win,`state.rows[${src}][${col}]`)===oldVal,[ev(win,`state.rows[${src}][${col}]`),oldVal]);
  check('undo restores the total',total()===totalBeforeEdit,total());

  const colIdx=2;
  ev(win,`(()=>{state.rows=state.rows.map(r=>r.slice());state.rows[0][${colIdx}]='  Rice  ';render();})()`);
  const setClean=(act,sep)=>{ev(win,`(()=>{document.querySelector('#cleanCol').value='${colIdx}';document.querySelector('#cleanAct').value='${act}';document.querySelector('#cleanSep').value='${sep||','}';})()`);click(doc.querySelector('#cleanBtn'));};
  setClean('trim');
  check('trim removes outer spaces',ev(win,`state.rows[0][${colIdx}]`)==='Rice',ev(win,`state.rows[0][${colIdx}]`));
  setClean('upper');
  check('upper case works',ev(win,`state.rows[0][${colIdx}]`)==='RICE',ev(win,`state.rows[0][${colIdx}]`));
  ev(win,`(()=>{state.rows[0][${colIdx}]='Rice, Big bag';})()`);
  const h0=ev(win,'state.headers.length');
  setClean('split',',');
  check('split adds a column',ev(win,'state.headers.length')===h0+1,ev(win,'state.headers.length'));
  check('split fills both parts',ev(win,`state.rows[0][${colIdx}]+'/'+state.rows[0][${h0}]`)==='Rice/Big bag',ev(win,`state.rows[0][${colIdx}]+'/'+state.rows[0][${h0}]`));
  click(doc.querySelector('#undoBtn'));
  check('undo removes the split column',ev(win,'state.headers.length')===h0,ev(win,'state.headers.length'));
  setClean('join',' / ');
  check('join merges with the next column',ev(win,`state.rows[0][${colIdx}]`)==='Rice, Big bag / Grocery',ev(win,`state.rows[0][${colIdx}]`));
  click(doc.querySelector('#undoBtn'));
  check('undo restores the joined column',ev(win,`state.rows[0][${colIdx}]`)==='Rice, Big bag',ev(win,`state.rows[0][${colIdx}]`));

  /* text numbers are read, and the clean action makes them real */
  const tn=v=>ev(win,'textNumber('+JSON.stringify(v)+')');
  check('a spaced comma number reads in a total',ev(win,"num('1 234,50')")===1234.5,ev(win,"num('1 234,50')"));
  check('a comma decimal reads',ev(win,"num('12,5')")===12.5,ev(win,"num('12,5')"));
  check('a thousands comma still reads',ev(win,"num('1,234')")===1234,ev(win,"num('1,234')"));
  check('a currency sign is dropped',tn('$45')===45,tn('$45'));
  check('brackets mean a minus',tn('(20)')===-20,tn('(20)'));
  check('a dot decimal with comma groups reads',tn('1,234.56')===1234.56,tn('1,234.56'));
  check('a comma decimal with dot groups reads',tn('1.234,56')===1234.56,tn('1.234,56'));
  check('a code with letters stays text',tn('INV-1043')===null,tn('INV-1043'));
  check('a code with a leading zero stays text',tn('007')===null,tn('007'));
  check('one mark and three digits groups thousands',tn('1.250')===1250&&tn('$$ 1,250')===1250,tn('1.250')+'/'+tn('$$ 1,250'));
  check('two marks of one kind stay text',tn('1.2.3')===null,tn('1.2.3'));
  check('a yen sign and a plus are read',tn('\u00A545')===45&&tn('+45')===45,tn('\u00A545')+'/'+tn('+45'));
  const amountCol=ev(win,`state.headers.indexOf('Amount')`);
  const totalBeforeNum=total();
  ev(win,`(()=>{state.rows[0][${amountCol}]='1 234,50';render()})()`);
  check('the spaced number adds to the total',total()===totalBeforeNum-2500+1234.5,total());
  ev(win,`(()=>{document.querySelector('#cleanCol').value='${amountCol}';document.querySelector('#cleanAct').value='number';})()`);
  click(doc.querySelector('#cleanBtn'));
  check('the action makes the text amount a real number',ev(win,`state.rows[0][${amountCol}]`)===1234.5,ev(win,`state.rows[0][${amountCol}]`));
  check('the action says what changed',/12 text numbers made real/.test(doc.querySelector('#cleanStatus').textContent),doc.querySelector('#cleanStatus').textContent);
  check('the total is the same after the change',total()===totalBeforeNum-2500+1234.5,total());
  click(doc.querySelector('#undoBtn'));
  check('undo puts the text amount back',ev(win,`state.rows[0][${amountCol}]`)==='1 234,50',ev(win,`state.rows[0][${amountCol}]`));
  setClean('number');
  check('a column with no text numbers says so',/No text numbers/.test(doc.querySelector('#cleanStatus').textContent),doc.querySelector('#cleanStatus').textContent);

  const before=rows();
  ev(win,`(()=>{state.rows=state.rows.slice();state.rows.push(state.rows[0].slice());refresh();})()`);
  check('a duplicate row is added for the test',rows()===before+1,rows());
  click(doc.querySelector('#dedupeBtn'));
  check('duplicate rows are removed',rows()===before,rows());
  click(doc.querySelector('#undoBtn'));
  check('undo restores the duplicate',rows()===before+1,rows());

  doc.querySelector('#saveName').value='Nov sales';
  doc.querySelector('#saveSheet').value='November';
  const blob=ev(win,`xlsxBlob('November')`);
  const buf=new Uint8Array(await blob.arrayBuffer());
  const files=unzipStored(buf);
  const wb=files.get('xl/workbook.xml');
  check('workbook uses the chosen sheet name',/name="November"/.test(wb),wb.slice(0,220));
  check('sheet has text cells',/inlineStr/.test(files.get('xl/worksheets/sheet1.xml')));
  check('a fresh file still gets its styles',/ s="/.test(files.get('xl/worksheets/sheet1.xml'))&&/<xf numFmtId="4"/.test(files.get('xl/styles.xml')),[files.get('xl/worksheets/sheet1.xml').slice(0,150),files.get('xl/styles.xml').slice(0,120)]);
  check('CSV name is made safe',ev(win,`cleanFileName('a/b:c')`)==='a-b-c',ev(win,`cleanFileName('a/b:c')`));
  check('sheet name is cut to 31',ev(win,`cleanSheetName('x'.repeat(50)).length`)===31);

  const sig=ev(win,'sigOf()');
  const titles=ev(win,'state.cols.map(c=>state.headers[c.orig])');
  const json=JSON.stringify({app:'sheet-cleaner',v:1,recipes:[{sig,cols:titles.map(t=>({title:t,on:true,kind:''})),sort:'',sum:'',group:'',group2:'',dir:'asc',dateMode:'auto'}]});
  await doc.querySelector('#impFile').onchange({target:{files:[{text:async()=>json}],value:''}});
  await wait(50);
  check('settings import stores a recipe',ev(win,'recipes().length')===1,ev(win,'recipes().length'));
  check('settings import reports it',/Loaded 1 saved setting/.test(doc.querySelector('#cleanStatus').textContent),doc.querySelector('#cleanStatus').textContent);

  /* ================= fixtures ================= */
  const readFixture=f=>new Uint8Array(fs.readFileSync(R+'fixtures/'+f));
  const rawText=(bytes,name)=>{ win.__kr=bytes;
    return ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kr));return z.text(${JSON.stringify(name)});})()`); };
  const load=async(name,bytes)=>{
    await doc.querySelector('#file').onchange({target:{files:[{
      name, arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
    }]}});
    await wait(30);
  };
  await load('sales.xlsx',readFixture('sales.xlsx'));
  check('workbook shows the sheet picker',doc.querySelector('#sheetWrap').hidden===false);
  check('workbook has two sheets',doc.querySelectorAll('#sheetSel option').length===2,doc.querySelectorAll('#sheetSel option').length);
  check('workbook total is 6092',total()===6092,total());
  check('save info says the other sheet is kept',/other sheet is copied/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);

  /* the saved file keeps the other sheets of the workbook */
  const keepBytes=new Uint8Array(await ev(win,`xlsxBlob('Sales')`).arrayBuffer());
  win.__kb=keepBytes;
  const kept=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kb));return {names:z.names(),wb:z.text('xl/workbook.xml'),
    notes:z.text('xl/worksheets/sheet2.xml'),sales:z.text('xl/worksheets/sheet1.xml'),styles:z.text('xl/styles.xml')};})()`);
  check('the saved file keeps both sheets',kept.names.filter(n=>/^xl\/worksheets\//.test(n)).length===2,kept.names);
  check('the other sheet is unchanged',/Second sheet, plain text/.test(kept.notes),kept.notes);
  check('the cleaned sheet has the total',/TOTAL/.test(kept.sales)&&/6092/.test(kept.sales));
  check('the file formats survive',/dd\/mm\/yyyy/.test(kept.styles)&&/yyyy-mm-dd/.test(kept.styles));
  check('workbook still lists both names',/name="Sales"/.test(kept.wb)&&/name="Notes"/.test(kept.wb),kept.wb);
  click(doc.querySelector('#xlsxBtn'));
  check('save says how many sheets are kept',/1 other sheet kept/.test(doc.querySelector('#saveStatus').textContent),doc.querySelector('#saveStatus').textContent);

  const sheetName2=doc.querySelectorAll('#sheetSel option')[1].textContent;
  ev(win,`(()=>{const s=document.querySelector('#sheetSel');s.value='1';s.dispatchEvent(new Event('change'));})()`);
  check('second sheet opens',ev(win,'state.sheetName')===sheetName2,[ev(win,'state.sheetName'),sheetName2]);
  check('save sheet name follows the source',doc.querySelector('#saveSheet').value===sheetName2,doc.querySelector('#saveSheet').value);

  /* cleaning the second sheet keeps the first, and renames only this one */
  doc.querySelector('#saveSheet').value='Summary';
  const keep2=new Uint8Array(await ev(win,`xlsxBlob('Summary')`).arrayBuffer());
  win.__kb2=keep2;
  const keptTwo=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kb2));return {wb:z.text('xl/workbook.xml'),
    s1:z.text('xl/worksheets/sheet1.xml'),s2:z.text('xl/worksheets/sheet2.xml')};})()`);
  check('replacing the second sheet keeps the first',/t="s"/.test(keptTwo.s1)&&!/<cols>/.test(keptTwo.s1)&&/<cols>/.test(keptTwo.s2)&&/inlineStr/.test(keptTwo.s2),[keptTwo.s1.slice(0,90),keptTwo.s2.slice(0,90)]);

  /* a table on the cleaned sheet is kept, so other sheets' table formulas still work */
  await load('table.xlsx',readFixture('table.xlsx'));
  win.__kbt=new Uint8Array(await ev(win,`xlsxBlob('Sales')`).arrayBuffer());
  const keptT=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kbt));return {names:z.names(),
    ct:z.text('[Content_Types].xml'),rels:z.text('xl/worksheets/_rels/sheet1.xml.rels'),
    notes:z.text('xl/worksheets/sheet2.xml'),sales:z.text('xl/worksheets/sheet1.xml'),
    tbl:z.text('xl/tables/table1.xml')};})()`);
  check('the source sheet really had a table',/tableParts/.test(rawText(readFixture('table.xlsx'),'xl/worksheets/sheet1.xml')));
  check('the table part is kept',keptT.names.includes('xl/tables/table1.xml'),keptT.names);
  check('the table keeps its name',/name="SalesTable"/.test(keptT.tbl),keptT.tbl);
  check('the table covers the written rows',/ref="A1:C4"/.test(keptT.tbl),keptT.tbl);
  check('the table columns are the written headers',/name="Item"[\s\S]*name="Qty"[\s\S]*name="Price"/.test(keptT.tbl),keptT.tbl);
  check('the table filter covers the same range',/autoFilter ref="A1:C4"/.test(keptT.tbl),keptT.tbl);
  const tpart=/<tablePart r:id="([^"]+)"/.exec(keptT.sales);
  check('the cleaned sheet points at its table',!!tpart,keptT.sales.slice(0,200));
  check('the sheet link names the table part',!!tpart&&/\/table"/.test(keptT.rels||'')&&new RegExp('Id="'+tpart[1]+'"').test(keptT.rels||''),keptT.rels);
  check('the sheet has no second filter',!/<autoFilter/.test(keptT.sales),keptT.sales.slice(0,200));
  check('the content type still names the table',/tables\/table1\.xml/.test(keptT.ct),keptT.ct);
  check('the other sheet still comes through',/Keep me/.test(keptT.notes),keptT.notes);

  /* the kept table follows an unticked column and a new sheet name */
  await load('table.xlsx',readFixture('table.xlsx'));
  ev(win,`(()=>{const b=document.querySelectorAll('#colList input[type=checkbox]')[1];b.checked=false;b.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  doc.querySelector('#saveSheet').value='Sales clean';
  doc.querySelector('#saveSheet').dispatchEvent(new win.Event('input'));
  check('the note keeps quiet about the kept table',!/Excel table/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  win.__kbr=new Uint8Array(await ev(win,`xlsxBlob('Sales clean')`).arrayBuffer());
  const keptR=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kbr));return {wb:z.text('xl/workbook.xml'),
    sheet:z.text('xl/worksheets/sheet1.xml'),tbl:z.text('xl/tables/table1.xml')};})()`);
  check('the saved sheet gets the new name',/name="Sales clean"/.test(keptR.wb)&&!/name="Sales"/.test(keptR.wb),keptR.wb);
  check('the renamed sheet still points at the table',/tableParts/.test(keptR.sheet),keptR.sheet.slice(-200));
  check('the saved sheet has the two kept columns',(keptR.sheet.match(/<col /g)||[]).length===2,keptR.sheet.slice(0,300));
  check('the kept table follows the unticked column',/ref="A1:B4"/.test(keptR.tbl),keptR.tbl);
  check('the kept table lists only the kept headers',/name="Item"/.test(keptR.tbl)&&/name="Price"/.test(keptR.tbl)&&!/name="Qty"/.test(keptR.tbl),keptR.tbl);
  check('the table filter follows the new range',/autoFilter ref="A1:B4"/.test(keptR.tbl),keptR.tbl);
  check('the table keeps its own name',/name="SalesTable"/.test(keptR.tbl),keptR.tbl);

  /* grouped subtotal rows land inside the kept table, so the note warns that a table sum adds them again */
  await load('table.xlsx',readFixture('table.xlsx'));
  setSel('#sumCol',String(ev(win,`state.headers.indexOf('Price')`)));
  setSel('#groupCol',String(ev(win,`state.headers.indexOf('Item')`)));
  const subNote=doc.querySelector('#saveInfo').textContent;
  check('the note says the table holds the subtotal rows',/The table now holds the subtotal rows\./.test(subNote)&&/A table sum counts those rows twice\./.test(subNote),subNote);
  check('the row count includes the subtotal rows and the total row',new RegExp('\\b'+(ev(win,`matrix().body.length`)+1)+' rows go into the saved file').test(subNote),subNote);
  const refN=ev(win,`matrix().body.length`);
  const lastCol=ev(win,`colName(visible().length-1)`);
  win.__kbr=new Uint8Array(await ev(win,`xlsxBlob('Sales')`).arrayBuffer());
  const subT=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kbr));return z.text('xl/tables/table1.xml')})()`);
  check('the kept table covers the subtotal rows',refN>3&&subT.includes('ref="A1:'+lastCol+(1+refN)+'"'),subT);
  setSel('#sumCol','-1');
  check('the subtotal note goes away without grouping',!/subtotal rows/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);

  /* subtotal rows at the end: the table stops before them, so the note stays quiet */
  await load('table.xlsx',readFixture('table.xlsx'));
  setSel('#fFindCol','0');
  ev(win,`(()=>{const f=document.querySelector('#fFind');f.value='Pen';f.dispatchEvent(new Event('input'));})()`);
  await wait(250);
  setSel('#sumCol',String(ev(win,`state.headers.indexOf('Price')`)));
  setSel('#groupCol','0');
  const endNote=doc.querySelector('#saveInfo').textContent;
  check('a subtotal row after the data stays out of the table',!/subtotal rows/.test(endNote),endNote);
  const endCol=ev(win,`colName(visible().length-1)`);
  win.__kbr=new Uint8Array(await ev(win,`xlsxBlob('Sales')`).arrayBuffer());
  const endT=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kbr));return z.text('xl/tables/table1.xml')})()`);
  check('the kept table ends at the last data row',endT.includes('ref="A1:'+endCol+'2"')&&endT.includes('autoFilter ref="A1:'+endCol+'2"'),endT);

  /* two-level grouping puts subtotal rows between data rows: the table covers them and the note warns */
  await load('table.xlsx',readFixture('table.xlsx'));
  ev(win,`(()=>{const b=document.querySelectorAll('#colList input[type=checkbox]')[1];if(!b.checked){b.checked=true;b.dispatchEvent(new Event('change',{bubbles:true}));}})()`);
  setSel('#sumCol',String(ev(win,`state.headers.indexOf('Price')`)));
  setSel('#groupCol','0');
  setSel('#group2Col',String(ev(win,`state.headers.indexOf('Qty')`)));
  const deep=ev(win,`matrix().body.map(r=>r.subtotal?'S':'D').join('')`);
  check('two-level grouping puts subtotals between data rows',/D.*S.*D/.test(deep),deep);
  const deepNote=doc.querySelector('#saveInfo').textContent;
  check('the note warns that the table holds the subtotal rows',/The table now holds the subtotal rows\./.test(deepNote)&&/A table sum counts those rows twice\./.test(deepNote),deepNote);
  const deepN=ev(win,`matrix().body.length`);
  const deepCol=ev(win,`colName(visible().length-1)`);
  win.__kbr=new Uint8Array(await ev(win,`xlsxBlob('Sales')`).arrayBuffer());
  const deepT=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kbr));return z.text('xl/tables/table1.xml')})()`);
  check('the table covers the subtotal rows between the data',deepT.includes('ref="A1:'+deepCol+(1+deepN)+'"'),deepT);

  /* styles that cannot be patched: plain cells, no style ids the file lacks */
  const fbTest=ev(win,`(()=>{const plain=sheetXml(['A','B'],[['x',2]],[],[],null);
    return {plain,noFonts:addStyles('<styleSheet><cellXfs count="1"><xf/></cellXfs></styleSheet>'),
      noXfs:addStyles('<styleSheet><fonts count="1"><font/></fonts></styleSheet>')};})()`);
  check('a sheet without styles has no style ids',!/ s="/.test(fbTest.plain)&&/inlineStr/.test(fbTest.plain),fbTest.plain);
  check('styles without fonts give no patch',fbTest.noFonts===null);
  check('styles without cellXfs give no patch',fbTest.noXfs===null);
  /* counts written in the file are not trusted: our styles follow the real ones */
  const fixed=ev(win,`addStyles('<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>'
    +'<fonts count="9"><font><sz val="11"/></font></fonts><cellStyleXfs count="1"><xf/></cellStyleXfs>'
    +'<cellXfs count="7"><xf/><xf numFmtId="164"/></cellXfs></styleSheet>')`);
  check('a wrong font count is fixed',/fonts count="2"/.test(fixed.xml),fixed.xml);
  check('styles land after the real cell styles',fixed.base===2,fixed.base);
  check('the cell style count matches the styles',/cellXfs count="11"/.test(fixed.xml),fixed.xml);
  check('the number format count matches',/numFmts count="4"/.test(fixed.xml),fixed.xml);
  check('styles without a base style give no patch',ev(win,`addStyles('<styleSheet><fonts count="1"><font/></fonts><cellXfs count="1"><xf/></cellXfs></styleSheet>')`)===null);

  await load('badstyles.xlsx',readFixture('badstyles.xlsx'));
  win.__kbb=new Uint8Array(await ev(win,`xlsxBlob('Sales')`).arrayBuffer());
  const keptB=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kbb));return {names:z.names(),
    styles:z.text('xl/styles.xml'),sales:z.text('xl/worksheets/sheet1.xml')};})()`);
  check('the source really has no cell styles',!/cellXfs/.test(rawText(readFixture('badstyles.xlsx'),'xl/styles.xml')));
  check('an unpatched file keeps its own styles part',!/numFmts|cellXfs/.test(keptB.styles),keptB.styles);
  check('the cleaned sheet then has no style ids',!/ s="/.test(keptB.sales),keptB.sales.slice(0,150));
  check('the save still holds both sheets',keptB.names.filter(n=>/^xl\/worksheets\/[^/]+\.xml$/.test(n)).length===2,keptB.names);
  check('only the cleaned sheet is renamed',/name="Summary"/.test(keptTwo.wb)&&/name="Sales"/.test(keptTwo.wb)&&!/name="Notes"/.test(keptTwo.wb),keptTwo.wb);

  /* the save note says what the cleaned sheet loses */
  const noteSrc=`(()=>{
    const enc=new TextEncoder(), ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      rns='xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="'+target+'"/>';
    const sheet=extra=>'<worksheet '+ns+' '+rns+'>'+extra+'<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Qty</t></is></c></row>'
      +'<row r="2"><c r="A2" t="inlineStr"><is><t>Pen</t></is></c><c r="B2"><v>3</v></c></row></sheetData></worksheet>';
    const files=[
      ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'],
      ['xl/workbook.xml','<workbook '+ns+' '+rns+'><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','worksheet','worksheets/sheet2.xml')+'</Relationships>'],
      ['xl/worksheets/sheet1.xml',sheet('<drawing r:id="rId2"/><mergeCells count="1"><mergeCell ref="A2:B2"/></mergeCells><tableParts count="1"><tablePart r:id="rId3"/></tableParts>')],
      ['xl/worksheets/_rels/sheet1.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rel('rId1','comments','../comments1.xml')+rel('rId2','drawing','../drawings/drawing1.xml')+rel('rId3','table','../tables/table1.xml')+'</Relationships>'],
      ['xl/worksheets/sheet2.xml',sheet('<hyperlinks><hyperlink ref="A2" location="Data!A1"/></hyperlinks>'
        +'<dataValidations count="1"><dataValidation type="list" sqref="B2"><formula1>"3,4"</formula1></dataValidation></dataValidations>'
        +'<conditionalFormatting sqref="B2"><cfRule type="cellIs" operator="greaterThan" priority="1"><formula>1</formula></cfRule></conditionalFormatting>')]
    ];
    return zip(files.map(f=>({name:f[0],data:enc.encode(f[1])})));
  })()`;
  await load('note.xlsx',new Uint8Array(await ev(win,noteSrc).arrayBuffer()));
  const note1=doc.querySelector('#saveInfo').textContent;
  check('the note says the comments are dropped',/^Comments$/m.test(note1),note1);
  check('a sheet with no links gets no link line',!/point at this sheet|use this sheet's Excel table/.test(note1),note1);
  check('the note says the drawings are dropped',/\nPictures and drawings\n/.test(note1),note1);
  check('the note still says the other sheet is kept',/other sheet is copied/.test(note1),note1);
  ev(win,`(()=>{const s=document.querySelector('#sheetSel');s.value='1';s.dispatchEvent(new Event('change'));})()`);
  const note2=doc.querySelector('#saveInfo').textContent;
  check('a sheet without them gets no such line',!/comments|pictures/.test(note2),note2);
  check('the note says the merged cells are dropped',/^Merged cells$/m.test(note1),note1);
  check('the note says the Excel table is dropped',/\bExcel table/.test(note1),note1);
  check('no line for the links, rules or formats of another sheet',!/hyperlinks|data validation|conditional formatting/.test(note1),note1);
  check('no line for merges or tables of another sheet',!/merged cells|Excel table/.test(note2),note2);
  check('the note says the hyperlinks are dropped',/^Hyperlinks$/m.test(note2),note2);
  check('the note says the data validation is dropped',/^Data validation$/m.test(note2),note2);
  check('the note says the conditional formatting is dropped',/^Conditional formatting$/m.test(note2),note2);
  check('the plain formats go in the list too',/^Colours, borders and fonts$/m.test(note2),note2);
  check('the note says it all in one list',(note2.match(/Not copied from the cleaned sheet/g)||[]).length===1,note2);

  /* an unticked column is left out of the saved file, and the note says so */
  ev(win,`(()=>{const s=document.querySelector('#sheetSel');s.value='0';s.dispatchEvent(new Event('change'));})()`);
  const title0=ev(win,'state.cols[0].title');
  const tick=(i,on)=>ev(win,`(()=>{const b=document.querySelectorAll('#colList input[type=checkbox]')[${i}];b.checked=${on};b.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  tick(0,false);
  const note3=doc.querySelector('#saveInfo').textContent;
  check('the note says one unticked column is left out',
    /^You unticked one column\.\nIt is left out of the saved file\.\nIt is not just hidden\.$/m.test(note3),note3);
  win.__hn=new Uint8Array(await ev(win,`xlsxBlob('Data')`).arrayBuffer());
  const hidXml=ev(win,`readZip(Uint8Array.from(window.__hn)).text('xl/worksheets/sheet1.xml')`);
  check('the unticked column is really gone from the saved sheet',hidXml.indexOf(title0)<0,[title0,hidXml.slice(0,160)]);
  tick(1,false);
  const note4=doc.querySelector('#saveInfo').textContent;
  check('two unticked columns use the plural',/^You unticked 2 columns\.\nThey are left out of the saved file\.\nThey are not just hidden\.$/m.test(note4),note4);
  tick(0,true); tick(1,true);
  const note5=doc.querySelector('#saveInfo').textContent;
  check('ticking every column clears the line',!/unticked/.test(note5),note5);

  /* other sheets and workbook names that point at the cleaned sheet */
  const linkSrc=`(()=>{
    const enc=new TextEncoder(), ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      rns='xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="'+target+'"/>';
    const sheet=(body,extra)=>'<worksheet '+ns+' '+rns+'>'+extra+'<sheetData>'+body+'</sheetData></worksheet>';
    const files=[
      ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'],
      ['xl/workbook.xml','<workbook '+ns+' '+rns+'><sheets><sheet name="Clean" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets>'
        +'<definedNames><definedName name="Share">Clean!$A$2:$A$4</definedName></definedNames></workbook>'],
      ['xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','worksheet','worksheets/sheet2.xml')+rel('rId3','table','tables/table1.xml')+'</Relationships>'],
      ['xl/worksheets/sheet1.xml',sheet('<row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c></row>'
        +'<row r="2"><c r="A2" t="inlineStr"><is><t>Pen</t></is></c><c r="B2"><v>3</v></c></row>','<tableParts count="1"><tablePart r:id="rId3"/></tableParts>')],
      ['xl/worksheets/_rels/sheet1.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rel('rId3','table','../tables/table1.xml')+'</Relationships>'],
      ['xl/worksheets/sheet2.xml',sheet('<row r="1"><c r="A1"><f>SUM(Clean!B2:B4)</f><v>0</v></c></row>'
        +'<row r="2"><c r="A2"><f>SUM(Table1[Amount])</f><v>0</v></c></row>','')],
      ['xl/tables/table1.xml','<table '+ns+' id="1" name="Table1" displayName="Table1" ref="A1:B2">'
        +'<tableColumns count="2"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Amount"/></tableColumns></table>']
    ];
    return zip(files.map(f=>({name:f[0],data:enc.encode(f[1])})));
  })()`;
  await load('links.xlsx',new Uint8Array(await ev(win,linkSrc).arrayBuffer()));
  const linkNote=doc.querySelector('#saveInfo').textContent;
  check('the note says other sheets still point at this sheet',
    /^Formulas on other sheets point at this sheet\.$/m.test(linkNote),linkNote);
  check('the note says a workbook name still points here',
    /^A workbook name still points at this sheet\.$/m.test(linkNote),linkNote);
  check('the note says the results can change',
    /^Their results can change\.\nThis sheet has fewer rows or columns\.$/m.test(linkNote),linkNote);
  check('a table that can be kept gets no table warning',!/Excel table/.test(linkNote),linkNote);
  check('no width line when the source has no widths or formats',!/keep.* width|Number columns keep/.test(linkNote),linkNote);
  const noteLines=linkNote.split('\n');
  check('the save note gives one short line per idea',
    noteLines.length>=8&&Math.max(...noteLines.map(l=>l.length))<=46,[noteLines.length,Math.max(...noteLines.map(l=>l.length))]);
  check('the lost list has one item per line',
    /^Not copied from the cleaned sheet:\nColours, borders and fonts$/m.test(linkNote),linkNote);
  check('no rename warning while the name stays',!/change the sheet name/.test(linkNote),linkNote);
  check('the sheet name box starts at the source name',doc.querySelector('#saveSheet').value==='Clean',doc.querySelector('#saveSheet').value);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean 2026';e.dispatchEvent(new Event('input'));})()`);
  const renameNote=doc.querySelector('#saveInfo').textContent;
  check('a new sheet name shows the rename warning',
    /^A new sheet name breaks the formulas and names\.$/m.test(renameNote),renameNote);
  check('a new sheet name shows the name the saved file gets',
    /^The cleaned sheet is named:\n“Clean 2026”$/m.test(renameNote),renameNote);
  check('the rename warning comes with the link note',/^A workbook name still points at this sheet\.$/m.test(renameNote),renameNote);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean';e.dispatchEvent(new Event('input'));})()`);
  check('the old name clears the rename warning',!/change the sheet name/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  check('the same name shows no saved name line',
    !/is named/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Other';e.dispatchEvent(new Event('input'));})()`);
  const clashNote=doc.querySelector('#saveInfo').textContent;
  check('a name another sheet holds gets a number, and the note shows it',
    /^The cleaned sheet is named:\n“Other 2”$/m.test(clashNote),clashNote);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean';e.dispatchEvent(new Event('input'));})()`);
  check('a quoted sheet name in a formula is found',ev(win,`pointsAtSheet("SUM('Clean 2026'!A1)",'Clean 2026')`)===true);
  check('a longer sheet name is not a match',ev(win,`pointsAtSheet('SUM(Clean2!A1)','Clean')`)===false);
  check('a table name prefix is not a match',ev(win,`tableMatcher(['Table1'])('SUM(Table10[Amount])')`)===false);
  check('the same table name is a match',ev(win,`tableMatcher(['Table1'])('SUM(Table1[Amount])')`)===true);
  win.__kl=new Uint8Array(await ev(win,`xlsxBlob('Clean')`).arrayBuffer());
  const keptL=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kl));return {tbl:z.text('xl/tables/table1.xml'),sheet:z.text('xl/worksheets/sheet1.xml')};})()`);
  check('the saved file keeps the table for the other sheet',/name="Table1"/.test(keptL.tbl)&&/ref="A1:B2"/.test(keptL.tbl),keptL.tbl);
  check('the kept table has the written headers',/name="Item"/.test(keptL.tbl)&&/name="Amount"/.test(keptL.tbl),keptL.tbl);
  check('the saved sheet still points at the table',/tableParts/.test(keptL.sheet),keptL.sheet.slice(0,200));
  check('a header with a bracket is not kept',ev(win,`keepTable([{rid:'rId3',part:'p',ref:'A1:B2',headerRowCount:'1',xml:'<table ref="A1:B2"></table>'}],['Item','A[B'])`)===null);
  check('a table at A1 is kept',!!ev(win,`keepTable([{rid:'rId3',part:'p',ref:'A1:B2',headerRowCount:'1',xml:'<table ref="A1:B2"></table>'}],['Item','Amount'])`));
  check('the table at A1 wins over a second table',ev(win,`(()=>{const a={rid:'rId3',part:'a',ref:'A1:B2',headerRowCount:'1',xml:'<table ref="A1:B2"></table>'},b={rid:'rId4',part:'b',ref:'D1:E2',headerRowCount:'1',xml:'<table ref="D1:E2"></table>'};return keepTable([b,a],['Item','Amount']).part})()`)==='a');
  check('a table part with no end tag is not kept',ev(win,`keepTable([{rid:'rId3',part:'p',ref:'A1:B2',headerRowCount:'1',xml:'<table ref="A1:B2">'}],['Item','Amount'])`)===null);
  check('a trailing subtotal row stays out of the table',ev(win,`tableStop([{},{subtotal:true}])`)===0);
  check('a subtotal between data rows stays in the table',ev(win,`tableStop([{},{subtotal:true},{}])`)===-1);
  check('with no subtotal rows the table runs to the end',ev(win,`tableStop([{},{}])`)===1);
  check('a total row fits under the last data row',ev(win,`tableSpan([{},{}],[1]).room`)===true);
  check('no total row means no room for one',ev(win,`tableSpan([{},{}],null).room`)===false);
  check('a trailing subtotal row pushes the total row out',ev(win,`tableSpan([{},{subtotal:true}],[1]).room`)===false);
  check('the table row count leaves room for the total row',ev(win,`tableSpan([{},{subtotal:true}],null).row`)===2);

  /* the same book, but only a workbook name points at the cleaned sheet */
  const nameSrc=`(()=>{
    const enc=new TextEncoder(), ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      rns='xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="'+target+'"/>';
    const sheet=(body,extra)=>'<worksheet '+ns+' '+rns+'>'+(extra||'')+'<sheetData>'+body+'</sheetData></worksheet>';
    const head='<row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c></row>'
      +'<row r="2"><c r="A2" t="inlineStr"><is><t>Pen</t></is></c><c r="B2"><v>3</v></c></row>';
    const files=[
      ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'],
      ['xl/workbook.xml','<workbook '+ns+' '+rns+'><sheets><sheet name="Clean" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets>'
        +'<definedNames><definedName name="Share">Clean!$A$2:$A$4</definedName></definedNames></workbook>'],
      ['xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','worksheet','worksheets/sheet2.xml')+'</Relationships>'],
      ['xl/worksheets/sheet1.xml',sheet(head,'')],
      ['xl/worksheets/sheet2.xml',sheet('<row r="1"><c r="A1"><v>7</v></c></row>','')]
    ];
    return zip(files.map(f=>({name:f[0],data:enc.encode(f[1])})));
  })()`;
  await load('names.xlsx',new Uint8Array(await ev(win,nameSrc).arrayBuffer()));
  const nameNote=doc.querySelector('#saveInfo').textContent;
  check('a workbook name alone gets a singular sentence',
    /^A workbook name still points at this sheet\.\nIts result can change\.\nThis sheet has fewer rows or columns\.$/m.test(nameNote),nameNote);
  check('no formula sentence when only a name points here',!/Formulas on other sheets/.test(nameNote),nameNote);
  check('no table sentence when the sheet has no table',!/Excel table/.test(nameNote),nameNote);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean 2026';e.dispatchEvent(new Event('input'));})()`);
  check('the rename warning then names only the names',
    /^A new sheet name breaks the names\.$/m.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);

  /* a book where only a table is used on another sheet */
  const tbSrc=`(()=>{
    const enc=new TextEncoder(), ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      rns='xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="'+target+'"/>';
    const sheet=(body,extra)=>'<worksheet '+ns+' '+rns+'>'+(extra||'')+'<sheetData>'+body+'</sheetData></worksheet>';
    const head='<row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c></row>'
      +'<row r="2"><c r="A2" t="inlineStr"><is><t>Pen</t></is></c><c r="B2"><v>3</v></c></row>';
    const files=[
      ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'],
      ['xl/workbook.xml','<workbook '+ns+' '+rns+'><sheets><sheet name="Clean" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','worksheet','worksheets/sheet2.xml')+'</Relationships>'],
      ['xl/worksheets/sheet1.xml',sheet(head,'<tableParts count="1"><tablePart r:id="rId3"/></tableParts>')],
      ['xl/worksheets/_rels/sheet1.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rel('rId3','table','../tables/table1.xml')+'</Relationships>'],
      ['xl/worksheets/sheet2.xml',sheet('<row r="1"><c r="A1"><f>SUM(Table1[Amount])</f><v>0</v></c></row>','')],
      ['xl/tables/table1.xml','<table '+ns+' id="1" name="Table1" displayName="Table1" ref="A1:B2">'
        +'<tableColumns count="2"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Amount"/></tableColumns></table>']
    ];
    return zip(files.map(f=>({name:f[0],data:enc.encode(f[1])})));
  })()`;
  await load('tableonly.xlsx',new Uint8Array(await ev(win,tbSrc).arrayBuffer()));
  const tbNote=doc.querySelector('#saveInfo').textContent;
  check('a table that can be kept gets no warning',!/Excel table/.test(tbNote),tbNote);
  check('a table alone gets no formula sentence',!/point at this sheet/.test(tbNote),tbNote);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean 2026';e.dispatchEvent(new Event('input'));})()`);
  check('a table alone gets no rename warning',!/change the sheet name/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);

  /* a table that does not start at A1 cannot be moved safely, so it goes and the note says so */
  const tbOff=tbSrc.replace('ref="A1:B2"','ref="B2:C3"').replace('displayName="Table1"','displayName="Table1"');
  await load('tableoff.xlsx',new Uint8Array(await ev(win,tbOff).arrayBuffer()));
  const offNote=doc.querySelector('#saveInfo').textContent;
  check('a table that cannot be kept still gets the warning',
    /^Other sheets use this sheet's Excel table\.$/m.test(offNote),offNote);
  check('the note lists the dropped table',/^Excel table$/m.test(offNote),offNote);
  win.__ko=new Uint8Array(await ev(win,`xlsxBlob('Clean')`).arrayBuffer());
  const keptO=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__ko));return {names:z.names(),sheet:z.text('xl/worksheets/sheet1.xml')};})()`);
  check('the table that cannot be kept is dropped',!keptO.names.includes('xl/tables/table1.xml'),keptO.names);
  check('the cleaned sheet has no table parts then',!/tableParts/.test(keptO.sheet),keptO.sheet.slice(0,200));

  /* two tables on the cleaned sheet: the one at A1 stays, so other sheets' table formulas still work */
  const twoSrc=use=>{
    const f2=use?'SUM(Table2[Extra])':'1+1';
    return `(()=>{
    const enc=new TextEncoder(), ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      rns='xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="'+target+'"/>';
    const sheet=(body,extra)=>'<worksheet '+ns+' '+rns+'>'+(extra||'')+'<sheetData>'+body+'</sheetData></worksheet>';
    const head='<row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c>'
      +'<c r="C1" t="inlineStr"><is><t>Note</t></is></c><c r="D1" t="inlineStr"><is><t>Extra</t></is></c></row>'
      +'<row r="2"><c r="A2" t="inlineStr"><is><t>Pen</t></is></c><c r="B2"><v>3</v></c>'
      +'<c r="C2" t="inlineStr"><is><t>a</t></is></c><c r="D2"><v>5</v></c></row>';
    const ct='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>'
      +'<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>'
      +'<Override PartName="/xl/tables/table2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>';
    const tbl=(id,name,ref,c1,c2)=>'<table '+ns+' id="'+id+'" name="'+name+'" displayName="'+name+'" ref="'+ref+'">'
      +'<tableColumns count="2"><tableColumn id="1" name="'+c1+'"/><tableColumn id="2" name="'+c2+'"/></tableColumns></table>';
    const files=[
      ['[Content_Types].xml',ct],
      ['xl/workbook.xml','<workbook '+ns+' '+rns+'><sheets><sheet name="Clean" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','worksheet','worksheets/sheet2.xml')+'</Relationships>'],
      ['xl/worksheets/sheet1.xml',sheet(head,'<tableParts count="2"><tablePart r:id="rId3"/><tablePart r:id="rId4"/></tableParts>')],
      ['xl/worksheets/_rels/sheet1.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +rel('rId3','table','../tables/table1.xml')+rel('rId4','table','../tables/table2.xml')+'</Relationships>'],
      ['xl/worksheets/sheet2.xml',sheet('<row r="1"><c r="A1"><f>SUM(Table1[Amount])</f><v>0</v></c></row>'
        +'<row r="2"><c r="A2"><f>${f2}</f><v>0</v></c></row>','')],
      ['xl/tables/table1.xml',tbl(1,'Table1','A1:B2','Item','Amount')],
      ['xl/tables/table2.xml',tbl(2,'Table2','C1:D2','Note','Extra')]
    ];
    return zip(files.map(f=>({name:f[0],data:enc.encode(f[1])})));
  })()`;
  };
  await load('two.xlsx',new Uint8Array(await ev(win,twoSrc(false)).arrayBuffer()));
  const twoNote=doc.querySelector('#saveInfo').textContent;
  check('a kept table with a second table gets no table warning',!/Excel table/.test(twoNote),twoNote);
  win.__k2=new Uint8Array(await ev(win,`xlsxBlob('Clean')`).arrayBuffer());
  const keptTw=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__k2));return {names:z.names(),sheet:z.text('xl/worksheets/sheet1.xml'),rels:z.text('xl/worksheets/_rels/sheet1.xml.rels')||'',tbl:z.text('xl/tables/table1.xml')||'',ct:z.text('[Content_Types].xml')||''};})()`);
  check('the A1 table is kept when the sheet has two tables',/name="Table1"/.test(keptTw.tbl)&&/ref="A1:D2"/.test(keptTw.tbl),keptTw.tbl);
  check('the second table part is dropped',!keptTw.names.includes('xl/tables/table2.xml'),keptTw.names);
  check('the cleaned sheet points only at the kept table',/tableParts count="1"/.test(keptTw.sheet)&&/r:id="rId3"/.test(keptTw.sheet)&&!/rId4/.test(keptTw.sheet),keptTw.sheet.slice(0,300));
  check('the second table link is removed',!/table2/.test(keptTw.rels)&&/table1/.test(keptTw.rels),keptTw.rels);
  check('the second table content type is removed',!/table2/.test(keptTw.ct),keptTw.ct);
  await load('twouse.xlsx',new Uint8Array(await ev(win,twoSrc(true)).arrayBuffer()));
  const twoUseNote=doc.querySelector('#saveInfo').textContent;
  check('a dropped table that other sheets use gets the warning',
    /^Other sheets use this sheet's Excel table\.$/m.test(twoUseNote),twoUseNote);

  /* a table with its own total row: it stays when the cleaned sheet has a total row under the data rows */
  const totSrc=`(()=>{
    const enc=new TextEncoder(), ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      rns='xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="'+target+'"/>';
    const sheet=b=>'<worksheet '+ns+' '+rns+'>'+b+'</worksheet>';
    const row=(n,cells)=>'<row r="'+n+'">'+cells+'</row>';
    const str=(ref,v)=>'<c r="'+ref+'" t="inlineStr"><is><t>'+v+'</t></is></c>';
    const num=(ref,v)=>'<c r="'+ref+'"><v>'+v+'</v></c>';
    const files=[
      ['_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +'<Relationship Id="rId0" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>'
        +'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        +'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        +'<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        +'<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>'],
      ['xl/workbook.xml','<workbook '+ns+' '+rns+'><sheets><sheet name="Clean" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','worksheet','worksheets/sheet2.xml')+'</Relationships>'],
      ['xl/worksheets/sheet1.xml',sheet('<sheetData>'+row(1,str('A1','Item')+str('B1','Amount'))
        +row(2,str('A2','Pen')+num('B2',3))+row(3,str('A3','Pen')+num('B3',5))
        +row(4,str('A4','Pen')+num('B4',8))+'</sheetData>'
        +'<tableParts count="1"><tablePart r:id="rId3"/></tableParts>')],
      ['xl/worksheets/_rels/sheet1.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +rel('rId3','table','../tables/table1.xml')+'</Relationships>'],
      ['xl/worksheets/sheet2.xml',sheet('<sheetData>'+row(1,'<c r="A1"><f>SUM(Table1[[#Totals],[Amount]])</f><v>0</v></c>')+'</sheetData>')],
      ['xl/tables/table1.xml','<table '+ns+' id="1" name="Table1" displayName="Table1" ref="A1:B4" totalsRowCount="1" totalsRowShown="1">'
        +'<autoFilter ref="A1:B3"/><tableColumns count="2"><tableColumn id="1" name="Item"/>'
        +'<tableColumn id="2" name="Amount" totalsRowFunction="sum"/></tableColumns></table>']
    ];
    return zip(files.map(f=>({name:f[0],data:enc.encode(f[1])})));
  })()`;
  await load('tottable.xlsx',new Uint8Array(await ev(win,totSrc).arrayBuffer()));
  const selCol=n=>String(ev(win,`state.headers.indexOf('${n}')`));
  setSel('#sumCol',selCol('Amount'));
  const totNote=doc.querySelector('#saveInfo').textContent;
  check('a kept total row gets no gone warning',!/total row is gone/.test(totNote),totNote);
  check('the formula line excepts the total row',
    /^Its other formulas become the values you see\.$/m.test(totNote)
    &&!/^Its formulas become the values/m.test(totNote),totNote);
  check('the note says the total row updates with the data',
    /^The table's total row adds the data up\.$/m.test(totNote)
    &&/^It updates when you change data\.$/m.test(totNote),totNote);
  win.__kt=new Uint8Array(await ev(win,`xlsxBlob('Clean')`).arrayBuffer());
  const keptTot=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kt));return z.text('xl/tables/table1.xml')})()`);
  check('the table keeps its total row',/totalsRowCount="1"/.test(keptTot)&&/totalsRowShown="1"/.test(keptTot)&&/ref="A1:B5"/.test(keptTot),keptTot);
  check('the table filter stops before the total row',/autoFilter ref="A1:B4"/.test(keptTot),keptTot);
  check('the table column adds the data up',/name="Amount" totalsRowFunction="sum"/.test(keptTot),keptTot);
  const keptSheet=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kt));return z.text('xl/worksheets/sheet1.xml')})()`);
  check('the total row holds a live sum',
    /<c r="B5"[^>]*><f>SUBTOTAL\(109,Table1\[Amount\]\)<\/f><v>16<\/v><\/c>/.test(keptSheet),keptSheet);
  /* a header with a special character would need quoting in the formula, so that table keeps the value */
  const hashNote=ev(win,`(()=>{state.cols.find(c=>c.orig===${selCol('Amount')}).title='Amount#';render();`
    +`return document.querySelector('#saveInfo').textContent})()`);
  check('a sheet without a tab colour or print area gets no line',
    !/Tab colour|print area/.test(totNote),totNote);
  check('a header with a hash keeps a fixed value',
    /^The table's total row holds a fixed value\.$/m.test(hashNote)
    &&/^It does not update when you change data\.$/m.test(hashNote)
    &&/^Its formulas become the values you see\.$/m.test(hashNote)
    &&!/adds the data up/.test(hashNote),hashNote);
  win.__kt=new Uint8Array(await ev(win,`xlsxBlob('Clean')`).arrayBuffer());
  const hashParts=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kt));`
    +`return z.text('xl/worksheets/sheet1.xml')+'|'+z.text('xl/tables/table1.xml')})()`);
  check('a header with a hash gets no live sum',!/<f>/.test(hashParts)
    &&/name="Amount#"/.test(hashParts)&&!/totalsRowFunction/.test(hashParts),hashParts);
  ev(win,`(()=>{state.cols.find(c=>c.orig===${selCol('Amount')}).title='Amount';render()})()`);
  setSel('#sumCol','-1');
  const noTotNote=doc.querySelector('#saveInfo').textContent;
  check('the note says the total row is gone',/^The Excel table's total row is gone\.$/m.test(noTotNote)
    &&/^A formula that uses that total can break\.$/m.test(noTotNote)
    &&!/fixed value/.test(noTotNote),noTotNote);
  win.__kt=new Uint8Array(await ev(win,`xlsxBlob('Clean')`).arrayBuffer());
  const noTot=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kt));return z.text('xl/tables/table1.xml')})()`);
  check('the table drops its total row without one',/totalsRowShown="0"/.test(noTot)&&!/totalsRowCount/.test(noTot)&&/ref="A1:B4"/.test(noTot),noTot);
  setSel('#sumCol',selCol('Amount'));
  setSel('#groupCol',selCol('Item'));
  const subTotNote=doc.querySelector('#saveInfo').textContent;
  check('subtotal rows push the total row out',/^The Excel table's total row is gone\.$/m.test(subTotNote),subTotNote);
  win.__kt=new Uint8Array(await ev(win,`xlsxBlob('Clean')`).arrayBuffer());
  const subTot=ev(win,`(()=>{const z=readZip(Uint8Array.from(window.__kt));return z.text('xl/tables/table1.xml')})()`);
  check('the table stops before the subtotal rows',/ref="A1:B4"/.test(subTot)&&/totalsRowShown="0"/.test(subTot)
    &&/autoFilter ref="A1:B4"/.test(subTot),subTot);
  check('the trailing subtotal row stays out of the table',!/The table now holds the subtotal rows\./.test(subTotNote),subTotNote);
  setSel('#groupCol','-1');
  setSel('#sumCol','-1');

  /* the tab colour goes with the sheet part, but a print area is a workbook name and stays where it was */
  const prnSrc=`(()=>{
    const enc=new TextEncoder(), ns='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"',
      rns='xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const rel=(id,type,target)=>'<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="'+target+'"/>';
    const sheet=(pr,b)=>'<worksheet '+ns+' '+rns+'>'+pr+'<sheetData>'+b+'</sheetData></worksheet>';
    const row=(n,cells)=>'<row r="'+n+'">'+cells+'</row>';
    const str=(ref,v)=>'<c r="'+ref+'" t="inlineStr"><is><t>'+v+'</t></is></c>';
    const num=(ref,v)=>'<c r="'+ref+'"><v>'+v+'</v></c>';
    const files=[
      ['_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +'<Relationship Id="rId0" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>'
        +'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        +'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        +'<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
      ['xl/workbook.xml','<workbook '+ns+' '+rns+'><sheets><sheet name="Clean" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets>'
        +'<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Clean!$A$1:$B$9</definedName>'
        +'<definedName name="_xlnm.Print_Area" localSheetId="1">Other!$A$1:$B$3</definedName></definedNames></workbook>'],
      ['xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        +rel('rId1','worksheet','worksheets/sheet1.xml')+rel('rId2','worksheet','worksheets/sheet2.xml')+'</Relationships>'],
      ['xl/worksheets/sheet1.xml',sheet('<sheetPr><tabColor rgb="FFFF0000"/></sheetPr>',
        row(1,str('A1','Item')+str('B1','Amount'))+row(2,str('A2','Pen')+num('B2',3))+row(3,str('A3','Pen')+num('B3',5)))],
      ['xl/worksheets/sheet2.xml',sheet('',row(1,str('A1','Keep me'))+row(2,str('A2','x')+num('B2',1)))]
    ];
    return zip(files.map(f=>({name:f[0],data:enc.encode(f[1])})));
  })()`;
  await load('print.xlsx',new Uint8Array(await ev(win,prnSrc).arrayBuffer()));
  const prnNote=doc.querySelector('#saveInfo').textContent;
  check('the note says the tab colour is not copied',/^Tab colour$/m.test(prnNote),prnNote);
  check('the note says the print area keeps its old cells',
    /^The print area still covers the old cells\.$/m.test(prnNote)&&!/workbook name/.test(prnNote),prnNote);
  setSel('#sheetSel','1');
  const prn2Note=doc.querySelector('#saveInfo').textContent;
  check('a sheet without a tab colour gets no tab line',!/^Tab colour$/m.test(prn2Note),prn2Note);
  check('the other sheet keeps its print area line',
    /^The print area still covers the old cells\.$/m.test(prn2Note),prn2Note);
  setSel('#sheetSel','0');
  check('the same sheet name keeps the rename line away',
    !/new sheet name/.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean 2026';e.dispatchEvent(new Event('input'));})()`);
  const prnRen=doc.querySelector('#saveInfo').textContent;
  check('a new name still says the print area covers the old cells',
    /^The print area still covers the old cells\.$/m.test(prnRen)&&!/old sheet/.test(prnRen),prnRen);
  win.__pr=new Uint8Array(await ev(win,`xlsxBlob('Clean 2026')`).arrayBuffer());
  const prnWb=ev(win,`readZip(Uint8Array.from(window.__pr)).text('xl/workbook.xml')`);
  check('the saved print area takes the new sheet name',
    /'Clean 2026'!\$A\$1:\$B\$9/.test(prnWb)&&/name="Clean 2026"/.test(prnWb),prnWb);
  check('the other sheet keeps its own print area',
    /Other!\$A\$1:\$B\$3/.test(prnWb)&&!/Clean!\$A\$1/.test(prnWb),prnWb);
  /* a print area next to formulas that point at the sheet gets its own short line */
  const prnMix=prnSrc.replace("row(1,str('A1','Keep me'))","row(1,'<c r=\"A1\"><f>SUM(Clean!B2:B3)</f><v>0</v></c>')");
  await load('printmix.xlsx',new Uint8Array(await ev(win,prnMix).arrayBuffer()));
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean 2026';e.dispatchEvent(new Event('input'));})()`);
  const prnMixNote=doc.querySelector('#saveInfo').textContent;
  check('a new name with other breaks keeps one line for each',
    /^A new sheet name breaks the formulas\.$/m.test(prnMixNote)
    &&/^The print area still covers the old cells\.$/m.test(prnMixNote),prnMixNote);
  /* some writers say the print area without the prefix, and the note must still know it */
  const prnPlain=prnSrc.split('name="_xlnm.Print_Area"').join('name="Print_Area"');
  await load('printplain.xlsx',new Uint8Array(await ev(win,prnPlain).arrayBuffer()));
  const prnPlainNote=doc.querySelector('#saveInfo').textContent;
  check('a print area without the prefix is not a workbook name',
    /^The print area still covers the old cells\.$/m.test(prnPlainNote)&&!/workbook name/.test(prnPlainNote),prnPlainNote);
  /* a plain new name needs no quotes in the print area */
  win.__pp=new Uint8Array(await ev(win,`xlsxBlob('Clean2')`).arrayBuffer());
  const prnPlainWb=ev(win,`readZip(Uint8Array.from(window.__pp)).text('xl/workbook.xml')`);
  check('a plain new name needs no quotes in the print area',
    /Clean2!\$A\$1:\$B\$9/.test(prnPlainWb)&&/name="Clean2"/.test(prnPlainWb),prnPlainWb);

  /* a print title belongs to one sheet too, and it is no workbook name, so the note keeps quiet about it */
  const ttlSrc=prnSrc.split('<definedName name="_xlnm.Print_Area" localSheetId="0">Clean!$A$1:$B$9</definedName>')
    .join('<definedName name="_xlnm.Print_Titles" localSheetId="0">Clean!$1:$2</definedName>');
  await load('printtitles.xlsx',new Uint8Array(await ev(win,ttlSrc).arrayBuffer()));
  const ttlNote=doc.querySelector('#saveInfo').textContent;
  check('a print title is no workbook name and needs no print area line',
    !/print area|workbook name|breaks the/.test(ttlNote),ttlNote);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean 2026';e.dispatchEvent(new Event('input'));})()`);
  const ttlRen=doc.querySelector('#saveInfo').textContent;
  check('a new name does not claim the print title breaks',
    !/breaks the|workbook name/.test(ttlRen),ttlRen);
  win.__pt=new Uint8Array(await ev(win,`xlsxBlob('Clean 2026')`).arrayBuffer());
  const ttlWb=ev(win,`readZip(Uint8Array.from(window.__pt)).text('xl/workbook.xml')`);
  check('the saved print title takes the new sheet name',
    /name="_xlnm.Print_Titles" localSheetId="0">'Clean 2026'!\$1:\$2</.test(ttlWb),ttlWb);
  check('the other sheet keeps its print area when only this sheet has titles',
    /Other!\$A\$1:\$B\$3/.test(ttlWb)&&!/Clean!\$1/.test(ttlWb),ttlWb);
  /* a sheet with both names takes the new name in each, and ranges without a sheet stay as they are */
  const bothSrc=ttlSrc.split('<definedName name="_xlnm.Print_Titles" localSheetId="0">Clean!$1:$2</definedName>')
    .join('<definedName name="_xlnm.Print_Area" localSheetId="0">Clean!$A$1:$B$9</definedName>'
      +'<definedName name="_xlnm.Print_Titles" localSheetId="0">Clean!$1:$2,$A:$B</definedName>');
  await load('printboth.xlsx',new Uint8Array(await ev(win,bothSrc).arrayBuffer()));
  const bothNote=doc.querySelector('#saveInfo').textContent;
  check('a print area and a print title give the one print area line',
    (bothNote.match(/^The print area still covers the old cells\.$/gm)||[]).length===1
    &&!/workbook name/.test(bothNote),bothNote);
  ev(win,`(()=>{const e=document.querySelector('#saveSheet');e.value='Clean 2026';e.dispatchEvent(new Event('input'));})()`);
  win.__pb=new Uint8Array(await ev(win,`xlsxBlob('Clean 2026')`).arrayBuffer());
  const bothWb=ev(win,`readZip(Uint8Array.from(window.__pb)).text('xl/workbook.xml')`);
  check('the saved print area and print title both take the new sheet name',
    /name="_xlnm.Print_Area" localSheetId="0">'Clean 2026'!\$A\$1:\$B\$9</.test(bothWb)
    &&/name="_xlnm.Print_Titles" localSheetId="0">'Clean 2026'!\$1:\$2,\$A:\$B</.test(bothWb),bothWb);

  /* a macro file keeps its own name */
  await load('sales.xlsm',readFixture('sales.xlsx'));
  check('a macro file keeps the .xlsm name',ev(win,'state.bookExt')==='xlsm',ev(win,'state.bookExt'));
  click(doc.querySelector('#xlsxBtn'));
  check('the saved macro file is named .xlsm',/sales\.xlsm/.test(doc.querySelector('#saveStatus').textContent),doc.querySelector('#saveStatus').textContent);

  await load('report.csv',readFixture('report.csv'));
  check('csv header picker is shown',doc.querySelector('#headWrap').hidden===false);
  ev(win,`(()=>{const s=document.querySelector('#headSel');s.value='2';s.dispatchEvent(new Event('change'));})()`);
  check('row 3 makes the real header',rows()===3,rows());
  check('report total is 350',total()===350,total());
  const csvNote=doc.querySelector('#saveInfo').textContent;
  check('a CSV save note names no colours',!/colours/.test(csvNote),csvNote);
  check('a CSV save note lists nothing as dropped',!/Not copied/.test(csvNote),csvNote);

  /* a file that is not UTF-8 falls back to the older Windows encoding */
  await load('cp.csv',new Uint8Array(Buffer.from('Item,Total paid\nCaf\u00e9,10\nTea,20\n','latin1')));
  check('a Windows-encoded name reads whole',ev(win,'state.rows[0][0]')==='Caf\u00e9',ev(win,'state.rows[0][0]'));
  check('no replacement mark in the preview',!/\uFFFD/.test(doc.querySelector('#preview').textContent),doc.querySelector('#preview').textContent.slice(0,80));
  check('the total still adds up',total()===30,[total(),ev(win,'state.sumCol'),ev(win,'state.meta')]);
  check('the status line names the Windows encoding',/CSV read as windows-1252/.test(doc.querySelector('#srcStatus').textContent),doc.querySelector('#srcStatus').textContent);
  /* a UTF-8 file keeps its own reading, with the peso sign whole */
  await load('peso.csv',new Uint8Array(Buffer.from('Item,Total paid\n\u20b150,1000\nTea,200\n','utf8')));
  check('a UTF-8 accent reads as UTF-8',/\u20b150/.test(doc.querySelector('#preview').textContent),doc.querySelector('#preview').textContent.slice(0,80));
  check('the UTF-8 total still adds up',total()===1200,[total(),ev(win,'state.sumCol')]);
  check('the status line names UTF-8',/CSV read as UTF-8/.test(doc.querySelector('#srcStatus').textContent),doc.querySelector('#srcStatus').textContent);
  /* Excel "Unicode Text" is UTF-16 with a byte order mark, and often tab separated */
  const u16=Buffer.concat([Buffer.from([0xFF,0xFE]),Buffer.from('Item\tBayad\r\nCaf\u00e9 latte\t\u20b11,000\r\nLech\u00f3n plate\t\u20b1200\r\n','utf16le')]);
  await load('excel16.csv',new Uint8Array(u16));
  check('a UTF-16 file reads its accented name',ev(win,'state.rows[0][0]')==='Caf\u00e9 latte',ev(win,'state.rows[0][0]'));
  check('a UTF-16 file keeps the peso sign',ev(win,'state.rows[0][1]')==='\u20b11,000',ev(win,'state.rows[0][1]'));
  check('a UTF-16 file has no replacement mark',!/\uFFFD/.test(ev(win,'state.rows.flat().join("|")')),ev(win,'state.rows.flat().join("|")'));
  check('a UTF-16 total adds up',total()===1200,[total(),ev(win,'state.sumCol')]);
  check('the status line names UTF-16',/CSV read as UTF-16/.test(doc.querySelector('#srcStatus').textContent),doc.querySelector('#srcStatus').textContent);

  /* a bank export with a repeated title row and a footer */
  const bank='Date,What,Where,Amount\r\n'
    +'2026-11-02,Coffee,Shop,120.00\r\n'
    +'2026-11-03,Salary,Office,15000.00\r\n'
    +'Date,What,Where,Amount\r\n'
    +'Total,,,15120.00\r\n'
    +'End of statement\r\n';
  await load('bank-export.csv',new Uint8Array(Buffer.from(bank,'utf8')));
  check('the summary lines stay in the table',ev(win,'state.rows.length')===5,ev(win,'state.rows.length'));
  check('only the two data rows show',rows()===2,rows());
  check('the amount column is still a number column',ev(win,'state.meta[3].kind')==='num',ev(win,'state.meta[3].kind'));
  check('the money lists show for every table',doc.querySelector('#mergeWrap').hidden===false&&doc.querySelector('#mergeRow').hidden===false);
  check('a table with no money names picks no column',ev(win,"document.querySelector('#outCol').value")==='-1'&&ev(win,"document.querySelector('#inCol').value")==='-1',[ev(win,"document.querySelector('#outCol').value"),ev(win,"document.querySelector('#inCol').value")]);
  check('summary lines are dropped at once',doc.querySelector('#fJunk').checked===true);
  check('the total leaves the summary lines out',total()===15120,total());
  check('the note names the dropped lines',/3 summary or title lines are dropped/.test(doc.querySelector('#previewNote').textContent),doc.querySelector('#previewNote').textContent);
  ev(win,`(()=>{const b=document.querySelector('#fJunk');b.checked=false;b.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('unticking brings the summary lines back',rows()===5,rows());
  check('with the lines back the total is too big',total()===30240,total());
  ev(win,`(()=>{const b=document.querySelector('#fJunk');b.checked=true;b.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('ticking again drops them',total()===15120,total());

  /* a bank export with a Debit and a Credit column */
  const bank2='Date,Details,Debit,Credit\r\n'
    +'2026-11-02,ATM withdrawal,500.00,\r\n'
    +'2026-11-03,Deposit,,2000.00\r\n'
    +'2026-11-04,Shop,120.00,\r\n'
    +'Total,,"1,380.00",\r\n'
    +'End of statement\r\n';
  await load('bank-two-columns.csv',new Uint8Array(Buffer.from(bank2,'utf8')));
  check('the two money columns are offered',doc.querySelector('#mergeWrap').hidden===false);
  check('the money out column is guessed',ev(win,"document.querySelector('#outCol').value")==='2',ev(win,"document.querySelector('#outCol').value"));
  check('the money in column is guessed',ev(win,"document.querySelector('#inCol').value")==='3',ev(win,"document.querySelector('#inCol').value"));
  click(doc.querySelector('#mergeBtn'));
  check('a new amount column is added',ev(win,'state.headers.length')===5,ev(win,'state.headers.length'));
  check('the new column is named Amount',ev(win,'state.headers[4]')==='Amount',ev(win,'state.headers[4]'));
  check('money out is negative',ev(win,'state.rows[0][4]')===-500,ev(win,'state.rows[0][4]'));
  check('money in is positive',ev(win,'state.rows[1][4]')===2000,ev(win,'state.rows[1][4]'));
  check('a second money out row is negative too',ev(win,'state.rows[2][4]')===-120,ev(win,'state.rows[2][4]'));
  check('the total is money in minus money out',total()===1380,total());
  check('the two old columns are hidden',ev(win,"state.cols.filter(c=>!c.on).map(c=>c.title).join(', ')")==='Debit, Credit',ev(win,"state.cols.filter(c=>!c.on).map(c=>c.title).join(', ')"));
  check('the summary lines take no amount',ev(win,'state.rows.slice(3).every(r=>r[4]==="")')===true,ev(win,'state.rows.map(r=>r[4])'));
  check('a summary line is not counted as bad text',!/not a number/.test(doc.querySelector('#mergeStatus').textContent),doc.querySelector('#mergeStatus').textContent);
  check('the summary lines are still dropped',rows()===3&&ev(win,'state.rows.length')===5,[rows(),ev(win,'state.rows.length')]);
  check('the money lists stay on show after a merge',doc.querySelector('#mergeWrap').hidden===false);
  check('a hidden column gives its place back to the guess',ev(win,"document.querySelector('#outCol').value")==='-1'&&ev(win,"document.querySelector('#inCol').value")==='-1',[ev(win,"document.querySelector('#outCol').value"),ev(win,"document.querySelector('#inCol').value")]);
  check('money in is shown above the total',ev(win,'matrix().split.in')===2000,ev(win,'matrix().split.in'));
  check('money out is shown above the total',ev(win,'matrix().split.out')===620,ev(win,'matrix().split.out'));
  check('the preview shows both lines',/Money in/.test(doc.querySelector('#preview').textContent)&&/Money out/.test(doc.querySelector('#preview').textContent));
  check('the note says the total is the net',/TOTAL is the net/.test(doc.querySelector('#previewNote').textContent),doc.querySelector('#previewNote').textContent);
  check('the split lines carry no pick box',doc.querySelectorAll('#preview input.pickBox').length===3,doc.querySelectorAll('#preview input.pickBox').length);
  const bankCsv=ev(win,'csvText()');
  check('the saved CSV keeps the amount column',/^\uFEFFDate,Details,Amount\r$/.test(bankCsv.split('\n')[0]),bankCsv.split('\n')[0]);
  check('the saved CSV total is the net',bankCsv.indexOf('TOTAL,,1380')>0,bankCsv.slice(-40));
  click(doc.querySelector('#undoBtn'));
  check('undo takes the amount column away',ev(win,'state.headers.length')===4,ev(win,'state.headers.length'));
  check('undo shows the two columns again',ev(win,'state.cols.every(c=>c.on)')===true);
  check('undo gives the old total back',total()===2000,total());
  check('undo brings the two money columns back to the guess',ev(win,"document.querySelector('#outCol').value")==='2'&&ev(win,"document.querySelector('#inCol').value")==='3',[ev(win,"document.querySelector('#outCol').value"),ev(win,"document.querySelector('#inCol').value")]);

  /* a bank that writes "Amount Debited" and "Amount Credited" */
  const bank3='Date,Reference,Amount Debited,Amount Credited\r\n'
    +'2026-12-01,Fuel,300.00,\r\n'
    +'2026-12-02,Client payment,,1200.00\r\n'
    +'2026-12-03,Rent,800.00,\r\n'
    +'2026-12-04,Refund,,45.00\r\n'
    +'TOTAL,,"1,100.00","1,245.00"\r\n';
  await load('bank-debited.csv',new Uint8Array(Buffer.from(bank3,'utf8')));
  check('a debited column is guessed as money out',ev(win,"document.querySelector('#outCol').value")==='2',ev(win,"document.querySelector('#outCol').value"));
  check('a credited column is guessed as money in',ev(win,"document.querySelector('#inCol').value")==='3',ev(win,"document.querySelector('#inCol').value"));
  const bankOpts=[...doc.querySelectorAll('#outCol option')].map(o=>o.textContent).join('|');
  check('the bank lists hold only the two number columns',bankOpts==='No column|Amount Debited|Amount Credited',bankOpts);
  check('the lists are on show for this file',doc.querySelector('#mergeWrap').hidden===false);
  check('the summary line is dropped here too',rows()===4,rows());
  click(doc.querySelector('#mergeBtn'));
  check('the debited amount goes out',ev(win,'state.rows[0][4]')===-300,ev(win,'state.rows[0][4]'));
  check('the credited amount comes in',ev(win,'state.rows[1][4]')===1200,ev(win,'state.rows[1][4]'));
  check('the second debit goes out',ev(win,'state.rows[2][4]')===-800,ev(win,'state.rows[2][4]'));
  check('the second credit comes in',ev(win,'state.rows[3][4]')===45,ev(win,'state.rows[3][4]'));
  check('the net of the two columns is 145',total()===145,total());
  check('money in is 1245',ev(win,'matrix().split.in')===1245,ev(win,'matrix().split.in'));
  check('money out is 1100',ev(win,'matrix().split.out')===1100,ev(win,'matrix().split.out'));
  check('the two named columns are hidden',ev(win,"state.cols.filter(c=>!c.on).map(c=>c.title).join(', ')")==='Amount Debited, Amount Credited',ev(win,"state.cols.filter(c=>!c.on).map(c=>c.title).join(', ')"));
  check('the saved file is named after the new column',/Amount\r$/.test(ev(win,'csvText()').split('\n')[0]),ev(win,'csvText()').split('\n')[0]);
  click(doc.querySelector('#undoBtn'));
  check('undo gives the debited total back',total()===1100,total());
  check('undo returns the debited guess',ev(win,"document.querySelector('#outCol').value")==='2',ev(win,"document.querySelector('#outCol').value"));

  /* a plain sales table: "Credit Terms" and "Payment method" are not money */
  const salesT='Date,Item,Qty,Price,Amount,Credit Terms,Payment method\r\n'
    +'2026-12-01,Pen,10,5.00,50.00,30 days,Cash\r\n'
    +'2026-12-02,Book,2,150.00,300.00,60 days,GCash\r\n';
  await load('sales-table.csv',new Uint8Array(Buffer.from(salesT,'utf8')));
  check('a sales table still shows the two money lists',doc.querySelector('#mergeWrap').hidden===false&&doc.querySelector('#mergeRow').hidden===false);
  check('a sales table picks no money out column',ev(win,"document.querySelector('#outCol').value")==='-1',ev(win,"document.querySelector('#outCol').value"));
  check('a sales table picks no money in column',ev(win,"document.querySelector('#inCol').value")==='-1',ev(win,"document.querySelector('#inCol').value"));
  const salesOpts=[...doc.querySelectorAll('#outCol option')].map(o=>o.textContent).join('|');
  check('the sales lists hold only number columns',salesOpts==='No column|Qty|Price|Amount',salesOpts);
  const salesInOpts=[...doc.querySelectorAll('#inCol option')].map(o=>o.textContent).join('|');
  check('the sales money in list holds only number columns',salesInOpts==='No column|Qty|Price|Amount',salesInOpts);
  click(doc.querySelector('#mergeBtn'));
  check('the sales table asks for a column instead of guessing',/Pick a money out or a money in column/.test(doc.querySelector('#mergeStatus').textContent),doc.querySelector('#mergeStatus').textContent);

  /* an invoice table: "Credit Terms" holds numbers such as 30 and 60, but it is not money */
  const invT='Invoice,Date,Customer,Credit Terms,Amount,Payment method\r\n'
    +'1001,2026-12-01,Ana,30,1500.00,Bank transfer\r\n'
    +'1002,2026-12-03,Ben,60,2750.50,GCash\r\n';
  await load('invoice-table.csv',new Uint8Array(Buffer.from(invT,'utf8')));
  check('the invoice terms column is a number column',ev(win,'state.meta[3].kind')==='num',ev(win,'state.meta[3].kind'));
  check('a number column named terms is not money in',ev(win,"document.querySelector('#inCol').value")==='-1',ev(win,"document.querySelector('#inCol').value"));
  check('an invoice table picks no money out column either',ev(win,"document.querySelector('#outCol').value")==='-1',ev(win,"document.querySelector('#outCol').value"));
  check('the invoice lists stay on show',doc.querySelector('#mergeWrap').hidden===false);

  await load('ids.csv',readFixture('ids.csv'));
  const idsFiles=unzipStored(new Uint8Array(await ev(win,`xlsxBlob('Sheet1')`).arrayBuffer()));
  const idsXml=idsFiles.get('xl/worksheets/sheet1.xml');
  check('leading zeros stay as text',/0012345/.test(idsXml)&&/t="inlineStr"/.test(idsXml));
  check('17 digit id stays as text',/12345678901234567/.test(idsXml));

  await load('old.xls',new Uint8Array([0xD0,0xCF,0x11,0xE0,0,0,0,0]));
  check('old or locked file gets a clear message',/password-protected/.test(doc.querySelector('#srcStatus').textContent),doc.querySelector('#srcStatus').textContent);

  click(doc.querySelector('#demoBtn'));
  const baseRows=rows();
  await doc.querySelector('#addFile').onchange({target:{files:[{name:'sales2.csv',
    arrayBuffer:async()=>{const b=readFixture('sales2.csv');return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);}}],value:''}});
  await wait(30);
  check('add rows appends two rows',rows()===baseRows+2,rows());
  check('add rows reports the count',/Added 2 rows/.test(doc.querySelector('#addStatus').textContent),doc.querySelector('#addStatus').textContent);
  await doc.querySelector('#addFile').onchange({target:{files:[{name:'sales.xlsx',
    arrayBuffer:async()=>{const b=readFixture('sales.xlsx');return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);}}],value:''}});
  await wait(30);
  check('adding a workbook shows its sheet picker',doc.querySelector('#addSheetWrap').hidden===false);
  const addRows1=rows();
  ev(win,`(()=>{const s=document.querySelector('#addSheet');s.value='1';s.dispatchEvent(new Event('change'));})()`);
  check('changing the added sheet re-adds rows',rows()!==addRows1,[rows(),addRows1]);

  ev(win,'localStorage.removeItem(RECIPE_KEY)');
  click(doc.querySelector('#demoBtn'));
  check('no saved settings for the sample yet',ev(win,'state.recipeApplied')===false);
  const hideBox=doc.querySelectorAll('#colList input[type=checkbox]')[1];
  hideBox.checked=false; hideBox.dispatchEvent(new win.Event('change',{bubbles:true}));
  check('a recipe is saved',ev(win,'recipes().length')>=1);
  click(doc.querySelector('#demoBtn'));
  check('recipe applied on reload',ev(win,'state.recipeApplied')===true);
  check('recipe note is shown',disp('#recipeNote')==='flex',disp('#recipeNote'));
  click(doc.querySelector('#forgetBtn'));
  check('forget hides the note',disp('#recipeNote')==='none',disp('#recipeNote'));
  click(doc.querySelector('#undoBtn'));
  check('undo of forget brings the recipe back',ev(win,'recipes().length')>=1&&ev(win,'state.recipeApplied')===true,[ev(win,'recipes().length'),ev(win,'state.recipeApplied')]);
  click(doc.querySelector('#redoBtn'));
  check('redo of forget forgets the recipe again',ev(win,'recipes().length')===0&&ev(win,'state.noRemember')===true,[ev(win,'recipes().length'),ev(win,'state.noRemember')]);
  click(doc.querySelector('#demoBtn'));
  check('forgotten recipe is not applied',ev(win,'state.recipeApplied')===false);

  /* forget all, then undo, brings the settings back */
  ev(win,'localStorage.removeItem(RECIPE_KEY)');
  click(doc.querySelector('#demoBtn'));
  const box2=doc.querySelectorAll('#colList input[type=checkbox]')[1];
  box2.checked=false; box2.dispatchEvent(new win.Event('change',{bubbles:true}));
  const recipeCount=ev(win,'recipes().length');
  click(doc.querySelector('#forgetAllBtn'));
  check('forget all clears every recipe',ev(win,'recipes().length')===0,ev(win,'recipes().length'));
  click(doc.querySelector('#undoBtn'));
  check('undo brings the recipes back',ev(win,'recipes().length')===recipeCount,[ev(win,'recipes().length'),recipeCount]);
  click(doc.querySelector('#redoBtn'));
  check('redo of forget all clears every recipe again',ev(win,'recipes().length')===0&&ev(win,'state.noRemember')===true,[ev(win,'recipes().length'),ev(win,'state.noRemember')]);
  click(doc.querySelector('#undoBtn'));
  check('undo after redo brings every recipe back again',ev(win,'recipes().length')===recipeCount,[ev(win,'recipes().length'),recipeCount]);
  click(doc.querySelector('#redoBtn'));
  check('a second redo still clears every recipe',ev(win,'recipes().length')===0,ev(win,'recipes().length'));
  click(doc.querySelector('#undoBtn'));
  check('undo after the second redo brings the recipes back',ev(win,'recipes().length')===recipeCount,[ev(win,'recipes().length'),recipeCount]);

  /* changing a filter clears the ticks */
  ev(win,`(()=>{const x=document.querySelector('#preview input.pickBox');x.checked=true;x.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('a row is ticked before the filter',ev(win,'state.picked.size')===1,ev(win,'state.picked.size'));
  ev(win,`(()=>{const e=document.querySelector('#fFrom');e.value='2026-11-10';e.dispatchEvent(new Event('input'));})()`);
  check('a filter clears the ticks',ev(win,'state.picked.size')===0,ev(win,'state.picked.size'));

  /* settings export reports in the Columns card */
  click(doc.querySelector('#expBtn'));
  check('settings export reports its file name',/sheet-cleaner-settings\.json/.test(doc.querySelector('#cleanStatus').textContent),doc.querySelector('#cleanStatus').textContent);

  /* the saved sheet keeps the source column widths and the amount number format */
  await load('money.xlsx',new Uint8Array(fs.readFileSync(R+'fixtures/money.xlsx')));
  check('the source widths are read',JSON.stringify(ev(win,'state.fromBook.width'))==='[12.5,26,15,20]',ev(win,'state.fromBook.width'));
  check('the source money format is read',ev(win,'state.fromBook.fmt[2]')>=164,ev(win,'state.fromBook.fmt'));
  check('the note says widths and formats stay',/^Columns keep their width and number format\.$/m.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);
  const money=unzipStored(new Uint8Array(await ev(win,"xlsxBlob('Clean')").arrayBuffer()));
  const mSheet=money.get('xl/worksheets/sheet1.xml'), mStyles=money.get('xl/styles.xml');
  check('the saved sheet keeps the column widths',/width="12\.5"/.test(mSheet)&&/width="26"/.test(mSheet),mSheet.slice(0,700));
  const cellXfs=/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(mStyles)[1];
  const ids=[...cellXfs.matchAll(/numFmtId="(\d+)"/g)].map(m=>+m[1]);
  const at=+/<c r="C2" s="(\d+)"/.exec(mSheet)[1], id=ids[at];
  const code=new RegExp('<numFmt numFmtId="'+id+'" formatCode="([^"]*)"').exec(mStyles);
  check('the amount cells keep the money format',!!code&&/#,##0\.00/.test(code[1]),[id,code&&code[1]]);
  check('the total keeps the money format too',ids[+/<c r="C5" s="(\d+)"/.exec(mSheet)[1]]===id,id);

  /* the saved file is read back and compared with the preview */
  const chk=ev(win,'(b,n)=>verifySaved(b,n)');
  const saved=ev(win,"xlsxBlob('Clean')");
  check('a saved file matches the preview',(await chk(saved,'Clean'))==='',await chk(saved,'Clean'));
  const noSheet=await chk(saved,'No such sheet');
  check('a missing sheet name is not read as the first sheet',/could not be read back/.test(noSheet),noSheet);
  /* a CSV save is read back from the text we wrote */
  const csvChk=ev(win,'(t)=>verifyCsv(t)'), sheetCsv=ev(win,'csvText()');
  check('a saved CSV matches the preview',csvChk(sheetCsv)==='',csvChk(sheetCsv));
  click(doc.querySelector('#csvBtn'));
  await wait(300);
  check('the CSV save status says it matches',/it matches the preview/.test(doc.querySelector('#saveStatus').textContent),doc.querySelector('#saveStatus').textContent);
  click(doc.querySelector('#xlsxBtn'));
  await wait(300);
  check('the save status says it matches',/it matches the preview/.test(doc.querySelector('#saveStatus').textContent),doc.querySelector('#saveStatus').textContent);
  ev(win,`(()=>{state.rows=state.rows.map(r=>r.slice());state.rows[1][2]='999';analyze();render();})()`);
  const badSave=await chk(saved,'Clean');
  check('a changed total is caught',/saved total is 1,424\.5 and the preview shows/.test(badSave),badSave);
  const csvBad=csvChk(sheetCsv);
  check('a changed total is caught in a CSV save',/Check the total before you use the file\.$/.test(csvBad),csvBad);
  check('the note keeps the money format lines',/Columns keep their width and number format\./.test(doc.querySelector('#saveInfo').textContent),doc.querySelector('#saveInfo').textContent);

  /* ================= second sort column ================= */
  click(doc.querySelector('#demoBtn'));
  const hAt=t=>String(ev(win,'state.headers.indexOf('+JSON.stringify(t)+')'));
  setSel('#sortCol',hAt('Payment'));
  setSel('#sort2Col',hAt('Amount'));
  setSel('#sort2Dir','desc');
  check('a second sort column orders the ties',
    ev(win,'orderedRows()[0][state.headers.indexOf("Payment")]')==='Cash'
    &&ev(win,'num(orderedRows()[0][state.headers.indexOf("Amount")])')===2500,
    [ev(win,'orderedRows()[0][state.headers.indexOf("Payment")]'),ev(win,'num(orderedRows()[0][state.headers.indexOf("Amount")])')]);
  setSel('#sort2Dir','asc');
  check('the second sort can go up',ev(win,'num(orderedRows()[0][state.headers.indexOf("Amount")])')===210,
    ev(win,'num(orderedRows()[0][state.headers.indexOf("Amount")])'));
  check('the second sort keeps all the rows',rows()===12,rows());
  click(doc.querySelector('#undoBtn'));
  setSel('#sort2Col','-1');

  /* ================= checks before save ================= */
  check('a clean table shows no problems',/No problems found/.test(doc.querySelector('#checkList').textContent),doc.querySelector('#checkList').textContent);
  const dupT='Date,Reference,Amount\r\n'
    +'2026-12-01,INV-1,100\r\n'
    +'2026-12-02,INV-1,50\r\n'
    +'2026-12-03,,25\r\n'
    +'2026-12-03,,25\r\n';
  await load('dup.csv',new Uint8Array(Buffer.from(dupT,'utf8')));
  const checks=doc.querySelector('#checkList').textContent;
  check('a repeated reference is named',/repeats a value in “Reference”/.test(checks),checks);
  check('a blank reference is named',/blank “Reference”/.test(checks),checks);
  check('a copied row is named',/copy of an earlier row/.test(checks),checks);
  check('the heading counts the checks',/3 checks/.test(doc.querySelector('#checkCount').textContent),doc.querySelector('#checkCount').textContent);

  /* ================= a long cell is cut to the Excel limit ================= */
  const longT='Name,Ref,Note\r\nA,1,'+'x'.repeat(35000)+'\r\n';
  await load('long.csv',new Uint8Array(Buffer.from(longT,'utf8')));
  check('a long cell is named before the save',/longer than 32,767 characters/.test(doc.querySelector('#checkList').textContent),doc.querySelector('#checkList').textContent);
  const longZip=unzipStored(new Uint8Array(await ev(win,"xlsxBlob('Long')").arrayBuffer()));
  const longXml=longZip.get('xl/worksheets/sheet1.xml')||'';
  const longCell=(longXml.match(/<t[^>]*>(x*)<\/t>/)||[])[1]||'';
  check('the saved cell stops at 32,767 characters',longCell.length===32767,longCell.length);

  /* ================= a column set to Text is named ================= */
  click(doc.querySelector('#demoBtn'));
  ev(win,`(()=>{const s=[...document.querySelectorAll('#colList select.kindSel')][state.headers.indexOf('Qty')];s.value='text';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('a text column of numbers is named',/“Qty” is set to Text/.test(doc.querySelector('#checkList').textContent),doc.querySelector('#checkList').textContent);
  const textXml=unzipStored(new Uint8Array(await ev(win,"xlsxBlob('Text')").arrayBuffer())).get('xl/worksheets/sheet1.xml')||'';
  check('a text column stays text in the file',/t="inlineStr"/.test(textXml)&&!/<c r="E2"[^>]*><v>2<\/v>/.test(textXml),textXml.slice(0,400));

  /* ================= split one amount into money out and money in ================= */
  const signT='Date,Reference,Amount\r\n2026-12-01,A,-300\r\n2026-12-02,B,1200\r\n2026-12-03,C,0\r\n';
  await load('sign.csv',new Uint8Array(Buffer.from(signT,'utf8')));
  ev(win,`(()=>{document.querySelector('#splitCol').value=String(state.headers.indexOf('Amount'));document.querySelector('#sideCol').value='-1';})()`);
  click(doc.querySelector('#splitBtn'));
  check('the split makes two columns',ev(win,"state.headers.slice(-2).join('|')")==='Money out|Money in',ev(win,"state.headers.join('|')"));
  check('a minus amount goes to money out',String(ev(win,'state.rows[0][3]'))==='300',ev(win,'state.rows[0].join("|")'));
  check('a plus amount goes to money in',Number(ev(win,'state.rows[1][4]'))===1200,ev(win,'state.rows[1].join("|")'));
  check('a zero amount goes to neither',ev(win,'state.rows[2][3]===""&&state.rows[2][4]===""'),ev(win,'state.rows[2].join("|")'));
  check('the split hides the old amount',ev(win,"state.cols.filter(c=>!c.on).map(c=>c.title).join()")==='Amount',ev(win,"state.cols.filter(c=>!c.on).map(c=>c.title).join()"));
  check('the split is in the change list',/Split “Amount”/.test(doc.querySelector('#changeLog').textContent),doc.querySelector('#changeLog').textContent);
  click(doc.querySelector('#undoBtn'));
  check('undo takes the split away',ev(win,'state.headers.length')===3,ev(win,'state.headers.length'));

  /* a DR/CR column decides the side */
  const drT='Date,Reference,Amount,Side\r\n2026-12-01,A,300,DR\r\n2026-12-02,B,1200,CR\r\n';
  await load('drcr.csv',new Uint8Array(Buffer.from(drT,'utf8')));
  ev(win,`(()=>{document.querySelector('#splitCol').value=String(state.headers.indexOf('Amount'));document.querySelector('#sideCol').value=String(state.headers.indexOf('Side'));})()`);
  click(doc.querySelector('#splitBtn'));
  check('DR goes to money out',String(ev(win,'state.rows[0][4]'))==='300',ev(win,'state.rows[0].join("|")'));
  check('CR goes to money in',Number(ev(win,'state.rows[1][5]'))===1200,ev(win,'state.rows[1].join("|")'));
  check('the side column is named in the report',/read the side column/.test(doc.querySelector('#splitStatus').textContent),doc.querySelector('#splitStatus').textContent);

  /* ================= one file per group ================= */
  click(doc.querySelector('#demoBtn'));
  const grabs=[];
  const realUrl=win.URL.createObjectURL;
  win.URL.createObjectURL=b=>{grabs.push(b);return 'blob:x';};
  ev(win,`(()=>{document.querySelector('#perCol').value=String(state.headers.indexOf('Payment'));document.querySelector('#perType').value='xlsx';})()`);
  click(doc.querySelector('#perBtn'));
  await wait(900);
  check('one file per group reports three files',/3 files/.test(doc.querySelector('#perStatus').textContent),doc.querySelector('#perStatus').textContent);
  const perZip=grabs.length?unzipBytes(new Uint8Array(await grabs[grabs.length-1].arrayBuffer())):new Map();
  const perNames=[...perZip.keys()];
  check('the zip holds one file per payment',perNames.length===3&&perNames.some(n=>/Cash\.xlsx$/.test(n))&&perNames.some(n=>/GCash\.xlsx$/.test(n)),perNames);
  const cashBytes=perZip.get(perNames.find(n=>/Cash\.xlsx$/.test(n))||'');
  win.__cash=Array.from(cashBytes||[]);
  const cashRows=ev(win,`(()=>{const b=openXlsx(Uint8Array.from(window.__cash)).read(0);return b.rows.map(r=>r.join('|'))})()`);
  check('the group file holds only its own rows',cashRows.length===10,cashRows.length);
  check('the group file has its own total',/\|6466$/.test(cashRows[cashRows.length-1]),cashRows[cashRows.length-1]);
  win.URL.createObjectURL=realUrl;

  /* ================= clean many files at once ================= */
  const batchBefore=ev(win,'state.rows.length');
  grabs.length=0;
  win.URL.createObjectURL=b=>{grabs.push(b);return 'blob:x';};
  const salesBytes=Buffer.from('Date,Item,Qty,Price,Amount\r\n2026-12-01,Pen,10,5.00,50.00\r\n2026-12-02,Book,2,150.00,300.00\r\n','utf8');
  const bankBytes=Buffer.from('Date,Reference,Amount\r\n2026-12-01,A,-100\r\n2026-12-02,B,250\r\n','utf8');
  const mkFile=(name,bytes)=>({name,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
  Object.defineProperty(doc.querySelector('#batchFile'),'files',{value:[mkFile('sales-batch.csv',salesBytes),mkFile('bank-batch.csv',bankBytes)],configurable:true});
  click(doc.querySelector('#batchBtn'));
  await wait(1200);
  check('the batch cleans two files',/2 files cleaned/.test(doc.querySelector('#batchStatus').textContent),doc.querySelector('#batchStatus').textContent);
  const batchZip=grabs.length?unzipBytes(new Uint8Array(await grabs[grabs.length-1].arrayBuffer())):new Map();
  check('the batch zip holds two clean workbooks',batchZip.size===2&&[...batchZip.keys()].every(n=>/-clean\.xlsx$/.test(n)),[...batchZip.keys()]);
  check('the batch puts the table back',ev(win,'state.rows.length')===batchBefore,[ev(win,'state.rows.length'),batchBefore]);

  /* ================= the batch uses the settings on this screen ================= */
  check('the batch offers the settings on this screen first',doc.querySelector('#batchUse').value==='screen',doc.querySelector('#batchUse').value);
  ev(win,`(()=>{state.cols.forEach(c=>{c.on=state.headers[c.orig]!=='Item';c.kind=null;});
    state.recipeApplied=false;renderCols();renderControls();render();saveRecipe();
    const s=document.querySelector('#sortCol');s.value=String(state.headers.indexOf('Amount'));s.dispatchEvent(new Event('change',{bubbles:true}));
    const d=document.querySelector('#sortDir');d.value='desc';d.dispatchEvent(new Event('change',{bubbles:true}));
    const t=document.querySelector('#sumCol');t.value=String(state.headers.indexOf('Amount'));t.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const planA=Buffer.from('Date,Reference,Item,Qty,Amount\r\n2026-12-02,B,Pen,1,300\r\n2026-12-01,A,Book,2,50\r\n','utf8');
  const planB=Buffer.from('Date,Amount\r\n2026-12-03,700\r\n','utf8');
  const planBefore=ev(win,'state.rows.length');
  Object.defineProperty(doc.querySelector('#batchFile'),'files',{value:[mkFile('plan-a.csv',planA),mkFile('plan-b.csv',planB)],configurable:true});
  doc.querySelector('#batchFile').dispatchEvent(new win.Event('change',{bubbles:true}));
  await wait(400);
  const planText=doc.querySelector('#batchPlan').textContent;
  check('the plan lists both files',/plan-a\.csv/.test(planText)&&/plan-b\.csv/.test(planText),planText);
  check('the plan names the hidden column',/hides Item/.test(planText),planText);
  check('the plan names the sort and the total',/sorts by Amount descending/.test(planText)&&/total for Amount/.test(planText),planText);
  check('the plan names the columns the other file does not have',/does not have 3 of the columns on this screen/.test(planText),planText);
  check('the plan keeps the table on the screen',ev(win,'state.rows.length')===planBefore&&ev(win,'state.headers.length')===8,[ev(win,'state.rows.length'),planBefore]);
  grabs.length=0;
  win.URL.createObjectURL=b=>{grabs.push(b);return 'blob:x';};
  click(doc.querySelector('#batchBtn'));
  await wait(1200);
  check('the batch says it used the screen settings',/used the settings on this screen/.test(doc.querySelector('#batchStatus').textContent),doc.querySelector('#batchStatus').textContent);
  const planZip=grabs.length?unzipBytes(new Uint8Array(await grabs[grabs.length-1].arrayBuffer())):new Map();
  const planName=[...planZip.keys()].find(n=>/plan-a-clean\.xlsx$/.test(n))||'';
  win.__pa=Array.from(planZip.get(planName)||[]);
  const planRows=ev(win,`(()=>{const b=openXlsx(Uint8Array.from(window.__pa)).read(0);return b.rows.map(r=>r.join('|'))})()`);
  const planFlat=planRows.join(' / ');
  check('the clean file drops the hidden column',!/Item/.test(planFlat),planFlat);
  const i300=planRows.findIndex(r=>/\|300$/.test(r)), i50=planRows.findIndex(r=>/\|50$/.test(r));
  check('the clean file is sorted like the screen',i300>=0&&i50>=0&&i300<i50,[i300,i50,planFlat]);
  check('the clean file has the screen total',/\|350$/.test(planRows[planRows.length-1]),planRows[planRows.length-1]);
  ev(win,`(()=>{const u=document.querySelector('#batchUse');u.value='saved';u.dispatchEvent(new Event('change'));})()`);
  await wait(400);
  check('the saved settings can be chosen too',/The saved settings, for 2 files/.test(doc.querySelector('#batchPlanStatus').textContent),doc.querySelector('#batchPlanStatus').textContent);
  ev(win,`(()=>{const u=document.querySelector('#batchUse');u.value='screen';u.dispatchEvent(new Event('change'));})()`);
  await wait(400);
  ev(win,`(()=>{const d=document.querySelector('#sortDir');d.value='asc';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('a settings change asks for a new list',/Press .Show what each file gets. again/.test(doc.querySelector('#batchPlanStatus').textContent),doc.querySelector('#batchPlanStatus').textContent);
  check('the old list is cleared',doc.querySelector('#batchPlan').hidden===true,doc.querySelector('#batchPlan').hidden);
  /* put the sample table back as the rest of the checks expect it */
  ev(win,`(()=>{const d=document.querySelector('#sortDir');d.value='desc';d.dispatchEvent(new Event('change',{bubbles:true}));
    const b=[...document.querySelectorAll('#colList input[type=checkbox]')][state.headers.indexOf('Item')];
    b.checked=true;b.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  doc.querySelector('#batchFile').dispatchEvent(new win.Event('change',{bubbles:true}));
  await wait(400);
  const renameAt=`[...document.querySelectorAll('#colList input.title')].findIndex(i=>i.value==='Item')`;
  ev(win,`(()=>{const t=[...document.querySelectorAll('#colList input.title')][${renameAt}];
    t.value='Item name';t.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('a rename asks for a new list',/The settings changed/.test(doc.querySelector('#batchPlanStatus').textContent),doc.querySelector('#batchPlanStatus').textContent);
  ev(win,`(()=>{const t=[...document.querySelectorAll('#colList input.title')].find(i=>i.value==='Item name');
    t.value='Item';t.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  win.URL.createObjectURL=realUrl;

  /* ================= compare with a second file ================= */
  click(doc.querySelector('#demoBtn'));
  const otherT='Date,Reference,Amount\r\n'
    +'2026-11-02,INV-1043,2500.00\r\n'
    +'2026-11-02,INV-1044,99.99\r\n'
    +'2026-11-30,INV-9999,10.00\r\n';
  const otherBytes=Buffer.from(otherT,'utf8');
  await doc.querySelector('#recFile').onchange({target:{files:[mkFile('other.csv',otherBytes)]}});
  await wait(30);
  check('the second file is read',/Read 3 rows/.test(doc.querySelector('#recStatus').textContent),doc.querySelector('#recStatus').textContent);
  check('the reference columns are guessed',ev(win,"document.querySelector('#recRefA').selectedOptions[0].textContent")==='Reference',ev(win,"document.querySelector('#recRefA').selectedOptions[0].textContent"));
  click(doc.querySelector('#recBtn'));
  const recNote=doc.querySelector('#recNote').textContent;
  check('a matching row is counted',/Matched: 1/.test(recNote),recNote);
  check('a different amount is counted',/Amount differs: 1/.test(recNote),recNote);
  check('the missing rows here are counted',/Only in this table: 10/.test(recNote),recNote);
  check('the extra row there is counted',/Only in the other file: 1/.test(recNote),recNote);
  check('the differences are listed',doc.querySelectorAll('#recTable tbody tr').length===12,doc.querySelectorAll('#recTable tbody tr').length);
  check('the difference list can be saved',doc.querySelector('#recSaveRow').hidden===false);

  /* ================= the source number format is shown ================= */
  await load('money.xlsx',new Uint8Array(fs.readFileSync(R+'fixtures/money.xlsx')));
  check('the format code is read from the source',/#,##0\.00/.test(ev(win,'state.fromBook.code[2]')),ev(win,'state.fromBook.code'));
  check('the column list shows the format',/format .*#,##0\.00/.test(doc.querySelector('#colList').textContent),doc.querySelector('#colList').textContent.slice(0,300));

  /* ================= the balance check ================= */
  const bankT='Date,Description,Amount,Balance\r\n'
    +'Opening balance,,,1000.00\r\n'
    +'2026-11-01,Coffee,-50.00,950.00\r\n'
    +'2026-11-02,Pay,200.00,1150.00\r\n'
    +'2026-11-03,Fee,-30.00,1120.00\r\n'
    +'Closing balance,,,1120.00\r\n';
  const loadBank=()=>load('bank.csv',new Uint8Array(Buffer.from(bankT,'utf8')));
  await loadBank();
  check('a statement shows the balance check',doc.querySelector('#balWrap').hidden===false);
  check('the balance column is guessed',ev(win,"document.querySelector('#balCol').selectedOptions[0].textContent")==='Balance',ev(win,"document.querySelector('#balCol').selectedOptions[0].textContent"));
  check('the amount column is guessed',ev(win,"document.querySelector('#balAmtCol').selectedOptions[0].textContent")==='Amount',ev(win,"document.querySelector('#balAmtCol').selectedOptions[0].textContent"));
  let balText=()=>doc.querySelector('#balList').textContent;
  check('a statement that adds up has no warning',doc.querySelectorAll('#balList li.warn').length===0,balText());
  check('the total is checked against the closing balance',/opening balance plus all 3 amounts equals the closing balance \(1,120\.00\)/i.test(balText()),balText());
  check('the status says the rows match',/all 3 rows match/.test(doc.querySelector('#balStatus').textContent),doc.querySelector('#balStatus').textContent);
  check('the balance check changes no rows',rows()===3,rows());
  ev(win,`(()=>{const i=state.headers.indexOf('Balance');state.rows[2][i]='1100.00';render();})()`);
  check('a wrong balance is named with its row',/Row 3: the balance is 1,100\.00, but the row above plus the amount gives 1,150\.00/.test(balText()),balText());
  check('two rows off the chain are counted',/2 of 3 rows do not match/.test(balText()),balText());
  check('the total is still right after a wrong row',/equals the closing balance/.test(balText()),balText());
  check('the status counts the wrong rows',/2 rows do not match/.test(doc.querySelector('#balStatus').textContent),doc.querySelector('#balStatus').textContent);
  await loadBank();
  ev(win,`(()=>{const i=state.headers.indexOf('Balance');state.rows[4][i]='1090.00';render();})()`);
  check('a wrong closing balance is named',/opening balance plus all 3 amounts is 1,120\.00, but the closing balance is 1,090\.00/.test(balText()),balText());
  check('the pill counts the balance problem',/[12] checks?$/.test(doc.querySelector('#checkCount').textContent),doc.querySelector('#checkCount').textContent);
  check('the green line does not say no problems',doc.querySelectorAll('#checkList li.good').length===0&&/no other problems/.test(doc.querySelector('#checkList').textContent),doc.querySelector('#checkList').textContent);
  check('a total-only problem says so',/the total does not match/.test(doc.querySelector('#balStatus').textContent),doc.querySelector('#balStatus').textContent);
  await loadBank();
  ev(win,`(()=>{const i=state.headers.indexOf('Balance');state.rows[1][i]='900.00';render();})()`);
  check('the first row is checked against the opening balance',/Row 2: the balance is 900\.00, but the row above plus the amount gives 950\.00/.test(balText()),balText());
  await loadBank();
  ev(win,`(()=>{const i=state.headers.indexOf('Balance');state.rows[3][i]='1110.00';render();})()`);
  check('one wrong row is said in the singular',/^1 of 3 rows does not match/.test(balText()),balText());
  check('the sorting does not change the check',doc.querySelectorAll('#balList li.warn').length>0);
  ev(win,`(()=>{const s=document.querySelector('#sortCol');s.value=String(state.headers.indexOf('Balance'));s.dispatchEvent(new Event('change',{bubbles:true}));const d=document.querySelector('#sortDir');d.value='desc';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('the check reads the file order, not the sorted order',/Row 4: the balance is 1,110\.00/.test(balText()),balText());
  await load('plain.csv',new Uint8Array(Buffer.from('Item,Qty,Price\r\nPen,2,10\r\nBook,1,50\r\n','utf8')));
  check('a table with no balance column hides the check',doc.querySelector('#balWrap').hidden===true);

  /* ================= the balance check waits for a Debit and Credit merge ================= */
  const balDrT='Date,Description,Debit,Credit,Balance\r\n'
    +'Opening balance,,,,"1,000.00"\r\n'
    +'2026-11-01,Coffee,50.00,,"950.00"\r\n'
    +'2026-11-02,Pay,,200.00,"1,150.00"\r\n'
    +'2026-11-03,Fee,30.00,,"1,120.00"\r\n'
    +'Closing balance,,,,"1,120.00"\r\n';
  await load('baldr.csv',new Uint8Array(Buffer.from(balDrT,'utf8')));
  check('a Debit and Credit statement hides the balance pickers',doc.querySelector('#balWrap').hidden===false&&doc.querySelector('#balPick').hidden===true,doc.querySelector('#balWrap').hidden+' '+doc.querySelector('#balPick').hidden);
  check('a Debit and Credit statement says to merge the columns first',doc.querySelector('#balNeed').hidden===false&&/Merge the two columns first/.test(doc.querySelector('#balNeed').textContent),doc.querySelector('#balNeed').textContent);
  check('a Debit and Credit statement shows no false warning',doc.querySelectorAll('#balList li.warn').length===0&&doc.querySelector('#balStatus').textContent==='',doc.querySelector('#balList').textContent);
  check('the merge columns are guessed from the titles',ev(win,"document.querySelector('#outCol').selectedOptions[0].textContent")==='Debit'&&ev(win,"document.querySelector('#inCol').selectedOptions[0].textContent")==='Credit',ev(win,"document.querySelector('#outCol').selectedOptions[0].textContent+' '+document.querySelector('#inCol').selectedOptions[0].textContent"));
  click(doc.querySelector('#mergeBtn'));
  check('after the merge the balance check runs',doc.querySelector('#balWrap').hidden===false&&doc.querySelector('#balPick').hidden===false&&doc.querySelector('#balNeed').hidden===true);
  check('after the merge the amount column is guessed',ev(win,"document.querySelector('#balAmtCol').selectedOptions[0].textContent")==='Amount',ev(win,"document.querySelector('#balAmtCol').selectedOptions[0].textContent"));
  check('after the merge the statement adds up',doc.querySelectorAll('#balList li.warn').length===0&&/opening balance plus all 3 amounts equals the closing balance \(1,120\.00\)/i.test(balText()),balText());
  check('after the merge the status says the rows match',/all 3 rows match/.test(doc.querySelector('#balStatus').textContent),doc.querySelector('#balStatus').textContent);
  await load('baldr0.csv',new Uint8Array(Buffer.from('Date,Description,Debit,Credit,Balance\r\n2026-11-01,Coffee,50.00,,950.00\r\n2026-11-02,Pay,,,900.00\r\n','utf8')));
  check('a Debit column with an empty Credit column also waits for a merge',doc.querySelector('#balPick').hidden===true&&doc.querySelector('#balNeed').hidden===false&&doc.querySelectorAll('#balList li.warn').length===0,doc.querySelector('#balNeed').textContent);

  /* ================= a big table draws a window of rows ================= */
  let bigT='Date,Reference,Amount\r\n';
  for(let i=0;i<25000;i++) bigT+='2026-12-'+(1+i%28)+',REF-'+i+','+(i%900+10)+'.00\r\n';
  await load('big.csv',new Uint8Array(Buffer.from(bigT,'utf8')));
  check('a big table keeps every row',ev(win,'state.rows.length')===25000,ev(win,'state.rows.length'));
  check('a big table draws 200 rows',doc.querySelectorAll('#preview tbody tr').length<=201,doc.querySelectorAll('#preview tbody tr').length);
  check('a big table offers more rows',doc.querySelector('#moreBtn').hidden===false);
  click(doc.querySelector('#moreBtn'));
  check('the more button adds 200 rows',doc.querySelectorAll('#preview tbody tr').length>201,doc.querySelectorAll('#preview tbody tr').length);

  /* ================= unsaved work warning before the page closes ================= */
  click(doc.querySelector('#demoBtn'));
  check('closing right after a table loads does not warn',wouldWarn()===false);
  ev(win,`(()=>{const b=document.querySelector('#colList input[type=checkbox]');b.checked=false;b.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('a column change turns on the close warning',wouldWarn()===true);
  click(doc.querySelector('#undoBtn'));
  check('undo back to the loaded table turns off the close warning',wouldWarn()===false);
  ev(win,`(()=>{const c=document.querySelector('#preview tbody td[data-src]');c.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));const i=document.querySelector('#preview input.cellEdit');i.value='changed';i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()`);
  check('a cell edit turns on the close warning',wouldWarn()===true);
  click(doc.querySelector('#csvBtn'));
  await wait(20);
  check('a CSV save turns off the close warning',wouldWarn()===false);
  ev(win,`(()=>{const d=document.querySelector('#sortDir');d.value=d.value==='asc'?'desc':'asc';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('a sort change turns on the close warning',wouldWarn()===true);
  click(doc.querySelector('#xlsxBtn'));
  await wait(300);
  check('an Excel save turns off the close warning',wouldWarn()===false);
  await load('plain.csv',new Uint8Array(Buffer.from('Item,Qty,Price\r\nPen,2,10\r\nBook,1,50\r\n','utf8')));
  check('a new table starts with no close warning',wouldWarn()===false);

  /* ================= undo and redo ================= */
  const setCol0=on=>ev(win,`(()=>{const b=document.querySelector('#colList input[type=checkbox]');b.checked=${on};b.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const key=(k,opt)=>doc.body.dispatchEvent(new win.KeyboardEvent('keydown',Object.assign({key:k,bubbles:true},opt)));
  check('redo starts disabled',doc.querySelector('#redoBtn').disabled===true);
  setCol0(false);
  check('a change enables undo but not redo',doc.querySelector('#undoBtn').disabled===false&&doc.querySelector('#redoBtn').disabled===true);
  click(doc.querySelector('#undoBtn'));
  check('undo shows the column again',ev(win,'state.cols[0].on')===true&&doc.querySelector('#redoBtn').disabled===false);
  check('undo clears the close warning and redo turns it back on',wouldWarn()===false&&ev(win,'redoStack.length')===1);
  click(doc.querySelector('#redoBtn'));
  check('redo hides the column again',ev(win,'state.cols[0].on')===false&&doc.querySelector('#redoBtn').disabled===true);
  check('redo turns the close warning back on',wouldWarn()===true);
  key('z',{ctrlKey:true});
  check('Ctrl+Z undoes after redo',ev(win,'state.cols[0].on')===true);
  key('y',{ctrlKey:true});
  check('Ctrl+Y redoes',ev(win,'state.cols[0].on')===false);
  key('z',{ctrlKey:true});
  key('z',{ctrlKey:true,shiftKey:true});
  check('Ctrl+Shift+Z redoes too',ev(win,'state.cols[0].on')===false);
  click(doc.querySelector('#undoBtn'));
  check('the redo step comes back after undo',doc.querySelector('#redoBtn').disabled===false);
  ev(win,`(()=>{const d=document.querySelector('#sortDir');d.value=d.value==='asc'?'desc':'asc';d.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check('a new change clears the redo step',doc.querySelector('#redoBtn').disabled===true);
  click(doc.querySelector('#undoBtn'));
  check('undo gives the redo step back',doc.querySelector('#redoBtn').disabled===false);
  await load('plain.csv',new Uint8Array(Buffer.from('Item,Qty,Price\r\nPen,2,10\r\nBook,1,50\r\n','utf8')));
  check('a new table clears undo and redo',doc.querySelector('#undoBtn').disabled===true&&doc.querySelector('#redoBtn').disabled===true);

  console.log(fails?('FAILURES: '+fails+'  passed: '+passes):('ALL CHECKS PASSED ('+passes+')'));
  process.exit(fails?1:0);
})().catch(e=>{console.error('CRASH',e);process.exit(2);});
