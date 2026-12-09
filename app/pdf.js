(function(){
'use strict';
var RS=window.RS,esc=RS.esc,money=RS.money,pct=RS.pct;
var PW=612,PH=792,ML=40,MR=40,MT=54,MB=46,CSSW=760;
var K=(PW-ML-MR)/CSSW, PAGEH=Math.floor((PH-MT-MB)/K);
function txt(html){var d=document.createElement('div');d.innerHTML=html||'';return (d.textContent||'').replace(/\s+/g,' ').trim()}
function splitRich(html){
  var d=document.createElement('div');d.innerHTML=html||'';var out=[],inl=[];
  function flush(){if(inl.length){var p=document.createElement('p');inl.forEach(function(n){p.appendChild(n)});if(p.textContent.trim()||p.querySelector('br'))out.push(p.outerHTML);inl=[]}}
  Array.prototype.slice.call(d.childNodes).forEach(function(n){
    if(n.nodeType===3||(n.nodeType===1&&/^(B|STRONG|I|EM|U|S|STRIKE|FONT|SPAN|SUB|SUP|MARK|BR|A)$/.test(n.tagName))){inl.push(n);if(n.nodeType===1&&n.tagName==='BR'&&inl.length>1){}return}
    flush();
    if(n.nodeType!==1)return;
    if(n.tagName==='UL'||n.tagName==='OL'){var st=parseInt(n.getAttribute('start')||'1',10),k=0;
      Array.prototype.slice.call(n.children).forEach(function(li){out.push(n.tagName==='OL'?'<ol start="'+(st+k)+'">'+li.outerHTML+'</ol>':'<ul>'+li.outerHTML+'</ul>');k++});return}
    if(n.tagName==='DIV'&&n.children.length&&/^(P|DIV|UL|OL|H1|H2|H3|H4)$/.test(n.children[0].tagName)){splitRich(n.innerHTML).forEach(function(x){out.push(x)});return}
    out.push(n.outerHTML)});
  flush();return out;
}
var tid=0;
function blk(cls,inner,attrs){return '<div class="blk '+(cls||'')+'"'+(attrs||'')+'>'+inner+'</div>'}
function colgroup(ws){return '<colgroup>'+ws.map(function(w){return '<col style="width:'+w+'%">'}).join('')+'</colgroup>'}
function tableBlocks(cols,rows,widths){ // cols: [html], rows: [[html]]
  var id='t'+(tid++),cg=colgroup(widths);
  var h=blk('tb',"<table class='pt'>"+cg+'<tr>'+cols.map(function(c){return '<th>'+c+'</th>'}).join('')+'</tr></table>',' data-th="'+id+'"');
  rows.forEach(function(r){h+=blk('tb',"<table class='pt row'>"+cg+'<tr>'+r.map(function(c){return '<td>'+c+'</td>'}).join('')+'</tr></table>',' data-t="'+id+'"')});
  return h;
}
function secTitle(t){return blk('sec-t','<div>'+esc(t)+'</div>',' data-keep="1"')}
function richBlocks(html,cls){return splitRich(html).map(function(x){return blk('rtb '+(cls||''),x)}).join('')}
function sheetHead(name,first,flow){var S=RS.state;if(flow&&!first)return blk('sheet-h flowh','<div class="acct" style="font-size:16px">'+esc(name)+'</div>',' data-keep="1"');return blk('sheet-h'+(flow&&!first?' flowh':''),'<div class="acct">'+esc(RS.wsName(S))+'</div><div class="sheet">'+esc(name)+'</div>',' data-keep="1"'+(first||flow?'':' data-newpage="1"'))}
function equal(n){var a=[];for(var i=0;i<n;i++)a.push(100/n);return a}

function summaryHtml(skip,first){
  var S=RS.state,h=sheetHead('Risk summary',first);
  var hd=S.header,rows='';
  for(var i=0;i<hd.length;i+=2){var a=hd[i],b=hd[i+1];rows+='<tr><th>'+esc(a.k)+'</th><td>'+esc(a.v)+'</td>'+(b?'<th>'+esc(b.k)+'</th><td>'+esc(b.v)+'</td>':'<th></th><td></td>')+'</tr>'}
  h+=blk('kvb',"<table class='pt kvt'>"+colgroup([17,33,17,33])+rows+'</table>');
  S.sections.forEach(function(s){
    if(s.type==='rich'){if(skip&&!txt(s.html))return;h+=secTitle(s.title)+(txt(s.html)?richBlocks(s.html):blk('rtb','<p class="muted">None noted.</p>'))}
    else if(s.type==='twocol'){var lt=txt(s.left),rt=txt(s.right);if(skip&&!lt&&!rt)return;h+=secTitle(s.title);
      if(lt.length+rt.length>2200){h+=blk('subt','<div>'+esc(s.lt)+'</div>',' data-keep="1"')+richBlocks(s.left)+blk('subt','<div>'+esc(s.rt)+'</div>',' data-keep="1"')+richBlocks(s.right)}
      else h+=blk('two',"<table class='pt'>"+colgroup([50,50])+'<tr><th class="c">'+esc(s.lt)+'</th><th class="c">'+esc(s.rt)+'</th></tr><tr><td class="rtc">'+(s.left||'')+'</td><td class="rtc">'+(s.right||'')+'</td></tr></table>')}
    else if(s.type==='kv'){var any=s.rows.some(function(r){return r.v.trim()});if(skip&&!any)return;h+=secTitle(s.title)+blk('kvb',"<table class='pt kvt'>"+colgroup([32,68])+s.rows.map(function(r){return '<tr><th>'+esc(r.k)+'</th><td>'+esc(r.v)+'</td></tr>'}).join('')+'</table>')}
    else if(s.type==='losses'){h+=secTitle(s.title);s.groups.forEach(function(g){h+=tableBlocks([esc(g.name),'Losses / notes'],g.rows.map(function(r){return ['<b>'+esc(r.year)+'</b>','<div class="rtc">'+(r.html||'')+'</div>']}),[14,86])})}
    else if(s.type==='table'){var rr=s.table.rows.filter(function(r){return !skip||s.table.cols.some(function(c){return (r.cells[c.id]||'').trim()})});if(skip&&!rr.length)return;
      h+=secTitle(s.title)+tableBlocks(s.table.cols.map(function(c){return esc(c.label)}),rr.map(function(r){return s.table.cols.map(function(c){return esc(r.cells[c.id]||'')})}),equal(s.table.cols.length))}
  });
  return h;
}
function sheetHtml(k,skip,first){
  var t=RS.state.sheets[k];var rr=t.rows.filter(function(r){return !skip||t.cols.some(function(c){return (r.cells[c.id]||'').trim()})});
  if(skip&&!rr.length)return null;
  return sheetHead(RS.SHEETS[k],first,true)+blk('spacer','')+tableBlocks(t.cols.map(function(c){return esc(c.label)}),rr.map(function(r){return t.cols.map(function(c){return esc(r.cells[c.id]||'')})}),equal(t.cols.length));
}
function rerateHtml(first){
  var S=RS.state,r=S.rerate,o=RS.calc(r),f=RS.findById;
  var L=r.limits[f(r.limits,r.selLimit)],F=r.factors[f(r.factors,r.selFactor)],I=r.ilfs[f(r.ilfs,r.selIlf)];
  var h=sheetHead('Re-rate',first);
  var iv=(I&&L)?I.vals[L.id]:null;
  h+=blk('hl','<div class="lab">Selected technical price'+(L?' ('+esc(L.label)+')':'')+'</div><div class="big">'+(o.sel==null?'Not priced':money(o.sel))+(o.selPct!=null?' <span class="pc">'+(o.selPct>=0?'+':'')+pct(o.selPct)+' vs actual</span>':'')+'</div><div class="fx">Primary '+money(r.primary||0)+' x '+(F&&F.value!=null?(/\.\d$/.test(String(F.value))?F.value.toFixed(2):F.value):'?')+' = '+(F?money(o.fw[F.id]):'')+' + auto load '+money(o.autoLoad)+' = '+(F?money(o.wa[F.id]):'')+' x ILF '+(iv==null?'?':iv.toFixed(2))+' = '+(o.sel==null?'?':money(o.sel))+'</div>');
  h+=secTitle('CGL premium and 1st million factor');
  var t="<table class='pt'>"+colgroup([10,30,15,22.5,22.5])+'<tr><th></th><th>'+esc(r.primaryLabel)+'</th><th class="n">'+money(r.primary||0)+'</th><th class="n">1st million w/o auto</th><th class="n">1st million w/ auto</th></tr>';
  r.factors.forEach(function(x){var s=x.id===r.selFactor;t+='<tr class="'+(s?'sel':'')+'"><td>'+(s?'Selected':'')+'</td><td>'+esc(x.label)+'</td><td class="n">'+(x.value==null?'':(/\.\d$/.test(String(x.value))?x.value.toFixed(2):x.value))+'</td><td class="n out'+(s?' sc':'')+'">'+money(o.fw[x.id])+'</td><td class="n out'+(s?' sc':'')+'">'+money(o.wa[x.id])+'</td></tr>'});
  h+=blk('tbl',t+'</table>');
  h+=secTitle('Auto fleet count and per unit rates');
  t="<table class='pt'>"+colgroup([40,20,20,20])+'<tr><th>Class</th><th class="n">Count</th><th class="n">Per unit rate</th><th class="n">Premium</th></tr>';
  r.autoClasses.forEach(function(a){t+='<tr><td>'+esc(a.label)+'</td><td class="n">'+(a.count==null?'':a.count)+'</td><td class="n">'+money(a.rate)+'</td><td class="n out">'+money(a._prem)+'</td></tr>'});
  t+='<tr class="st"><td colspan="3">Auto premium</td><td class="n">'+money(o.autoPrem)+'</td></tr><tr class="st"><td colspan="3">HNOA surcharge ('+(r.hnoaPct||0)+'% of '+(r.hnoaBasis==='primary'?'primary CGL premium':'auto premium')+')</td><td class="n">'+money(o.hnoa)+'</td></tr><tr class="st"><td colspan="3">Total auto load</td><td class="n">'+money(o.autoLoad)+'</td></tr>';
  h+=blk('tbl',t+'</table>');
  h+=secTitle('ILF factors');
  var w=[34].concat(equal(r.limits.length).map(function(x){return x*0.66}));
  t="<table class='pt'>"+colgroup(w)+'<tr><th>ILF</th>'+r.limits.map(function(l){return '<th class="n">'+esc(l.label)+(l.id===r.selLimit?' (selected)':'')+'</th>'}).join('')+'</tr>';
  r.ilfs.forEach(function(il){var s=il.id===r.selIlf;t+='<tr class="'+(s?'sel':'')+'"><td>'+esc(il.label)+'</td>'+r.limits.map(function(l){var v=il.vals[l.id];return '<td class="n">'+(v==null?'':v.toFixed(2))+'</td>'}).join('')+'</tr>'});
  h+=blk('tbl',t+'</table>');
  r.limits.forEach(function(l){
    h+=secTitle('Re-rated pricing of '+l.label+' vs actual UL pricing');
    var nf=r.factors.length,cw=equal(nf*2).map(function(x){return x*0.70});
    t="<table class='pt'>"+colgroup([20,10].concat(cw))+'<tr><th>Actual '+esc(l.label)+'</th><th class="n" colspan="'+(1+nf*2)+'" style="text-align:left">'+(l.actual?money(l.actual):'Not entered')+'</th></tr><tr><th>ILF</th><th class="n">ILF</th>'+r.factors.map(function(x){return '<th class="n">'+esc(x.label)+'</th><th class="n">% vs actual</th>'}).join('')+'</tr>';
    r.ilfs.forEach(function(il){var v=il.vals[l.id];t+='<tr class="'+(il.id===r.selIlf?'sel':'')+'"><td>'+esc(il.label)+'</td><td class="n">'+(v==null?'':v.toFixed(2))+'</td>';
      r.factors.forEach(function(x){var sc=(l.id===r.selLimit&&il.id===r.selIlf&&x.id===r.selFactor)?' sc':'';t+='<td class="n out'+sc+'">'+money(o.price[l.id][il.id][x.id])+'</td><td class="n out'+sc+'">'+pct(o.pct[l.id][il.id][x.id])+'</td>'});t+='</tr>'});
    h+=blk('tbl',t+'</table>');
  });
  return h;
}
function css(){var p=RS.prefs();var ff=p.font==='serif'?'Georgia,"Times New Roman",Times,serif':'-apple-system,BlinkMacSystemFont,"Segoe UI","Helvetica Neue",Helvetica,Arial,sans-serif';var fs=p.density==='compact'?13:14;
  return 'html,body{margin:0;background:#fff}body{font-family:'+ff+';font-size:'+fs+'px;line-height:1.42;color:#1d2430;-webkit-font-smoothing:antialiased}'+
  '#flow,.page{width:'+CSSW+'px;background:#fff}.blk{display:flow-root}'+
  '.sheet-h{padding:0 0 6px;border-bottom:2px solid #7a1f2b}.sheet-h .acct{font-size:21px;font-weight:700;line-height:1.2}.sheet-h .sheet{font-size:11px;text-transform:uppercase;letter-spacing:.09em;color:#7a1f2b;font-weight:700;margin-top:2px}'+
  '.kvb,.tbl,.two,.hl{padding-top:10px}.spacer{height:10px}'+
  '.sec-t{padding-top:12px}.flowh{padding-top:26px}.sec-t div{background:#f6e3d6;font-weight:700;text-transform:uppercase;font-size:11.5px;letter-spacing:.05em;padding:5px 8px;border-left:3px solid #c98a6a}'+
  '.subt{padding-top:8px}.subt div{font-weight:700;text-transform:uppercase;font-size:11px;letter-spacing:.05em;color:#5d6675;padding:2px 8px;border-bottom:1px solid #d9dee6}'+
  '.rtb{padding:5px 8px 0}.rtb>*{margin:0}.rtb h1,.rtb h2{font-size:1.25em;margin:.2em 0 0}.rtb h3,.rtb h4{font-size:1.08em;margin:.15em 0 0}.rtb ul,.rtb ol{padding-left:1.5em}'+
  '.rtc p{margin:0 0 3px}.rtc ul,.rtc ol{margin:0 0 3px;padding-left:1.3em}.rtc h2{font-size:1.15em;margin:0}.rtc h3{font-size:1.05em;margin:0}'+
  '.muted{color:#8a929e;font-style:italic}'+
  'table.pt{width:100%;border-collapse:collapse;table-layout:fixed}table.pt th,table.pt td{border:1px solid #cfd5de;padding:4px 6px;vertical-align:top;text-align:left;overflow-wrap:anywhere;white-space:pre-wrap}'+
  'table.pt.row td{border-top:0}table.pt th{background:#e9ecf1;font-size:.82em;text-transform:uppercase;letter-spacing:.03em}table.pt .rtc{white-space:normal}table.pt th.c{text-align:center}'+
  'table.kvt th{width:auto}table.pt td.n,table.pt th.n{text-align:right;font-variant-numeric:tabular-nums}'+
  'table.pt td.out{background:#f8e9ea;color:#6b1420;font-weight:600}table.pt tr.sel td{background:#dff1e1}table.pt td.out.sc,table.pt tr.sel td.out.sc{background:#2f7d43;color:#fff}table.pt tr.st td{background:#f3f4f7;font-weight:700}'+
  '.hl{}.hl .lab{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#5d6675}.hl .big{font-size:26px;font-weight:700;color:#0f4d22}.hl .big .pc{font-size:14px;color:#5d6675;font-weight:600}.hl .fx{font-size:12px;color:#5d6675}'+
  '.first{padding-top:0!important}.first.sec-t{padding-top:0}'}

function buildHtml(scope,skip){
  tid=0;var tabs=scope==='all'?RS.TABS.map(function(t){return t[0]}):[RS.tab],h='',first=true;
  tabs.forEach(function(k){var x;if(k==='summary')x=summaryHtml(skip,first);else if(k==='rerate')x=rerateHtml(first);else x=sheetHtml(k,skip,first);if(x){h+=x;first=false}});
  if(!h)h=sheetHead(scope==='all'?'Risk summary':RS.SHEETS[RS.tab]||'Sheet',true)+blk('rtb','<p class="muted">Nothing entered on this sheet yet.</p>');
  return h;
}
/* print path: browser-native PDF, no libraries, text stays selectable */
function preparePrint(scope,skip,paper){
  var host=document.getElementById('printArea');
  if(!host){host=document.createElement('div');host.id='printArea';document.body.appendChild(host)}
  host.innerHTML=buildHtml(scope||'current',skip!==false);
  var st=document.getElementById('printStyle');
  if(!st){st=document.createElement('style');st.id='printStyle';document.head.appendChild(st)}
  st.textContent='@page{size:'+(paper==='a4'?'A4':'letter')+';margin:0.55in 0.6in 0.65in}'
    +'#printArea{display:none}'
    +'@media print{'
    +css()
    +'body.printing .topbar,body.printing main,body.printing dialog,body.printing .toast{display:none!important}'
    +'body.printing #printArea{display:block}'
    +'#printArea .sheet-h{break-before:page}'
    +'#printArea .sheet-h:first-child{break-before:auto}'
    +'#printArea [data-keep],#printArea .sec-t,#printArea .blk.tb{break-inside:avoid}'
    +'#printArea [data-keep]{break-after:avoid}'
    +'}';
  return host;
}
function makeFrame(){
  var f=document.createElement('iframe');f.setAttribute('aria-hidden','true');
  f.style.cssText='position:fixed;left:-10000px;top:0;width:'+(CSSW+40)+'px;height:1200px;border:0;opacity:0;pointer-events:none';
  document.body.appendChild(f);var d=f.contentDocument;d.open();d.write('<!doctype html><html><head><meta charset="utf-8"><style>'+css()+'</style></head><body><div id="flow"></div></body></html>');d.close();return f;
}
function sleep(ms){return new Promise(function(r){setTimeout(r,ms)})}

async function makePdf(opts,progress){
  opts=opts||{};progress=progress||function(){};
  var paper=opts.paper==='a4'?[595.28,841.89]:[612,792];PW=paper[0];PH=paper[1];K=(PW-ML-MR)/CSSW;PAGEH=Math.floor((PH-MT-MB)/K);
  var f=makeFrame(),d=f.contentDocument,flow=d.getElementById('flow');
  try{
  flow.innerHTML=buildHtml(opts.scope||'current',opts.skip!==false);
  if(d.fonts&&d.fonts.ready)await d.fonts.ready;await sleep(30);
  var blocks=Array.prototype.slice.call(flow.children),H=blocks.map(function(b){return b.offsetHeight});
  var heads={};blocks.forEach(function(b,i){if(b.dataset.th)heads[b.dataset.th]={el:b,h:H[i]}});
  var pages=[],cur=[],used=0;
  function np(){if(cur.length)pages.push(cur);cur=[];used=0}
  for(var i=0;i<blocks.length;i++){var b=blocks[i];
    if(b.dataset.newpage&&cur.length)np();
    var need=H[i],j=i;while(blocks[j].dataset.keep&&j+1<blocks.length){need+=H[j+1];j++}
    var tt=b.dataset.t;
    if(cur.length&&used+Math.min(need,PAGEH)>PAGEH){np();if(tt&&heads[tt]){cur.push({el:heads[tt].el,clone:true});used+=heads[tt].h}}
    cur.push({el:b});used+=H[i];
  }
  np();
  var dbg=pages.map(function(pg){return pg.map(function(it){return (it.clone?'H':'')+H[blocks.indexOf(it.el)]+':'+it.el.className.replace('blk ','')})});
  progress(0.1);
  var shots=[];
  for(var p=0;p<pages.length;p++){
    var pg=d.createElement('div');pg.className='page';
    pages[p].forEach(function(it,ix){var e=it.clone?it.el.cloneNode(true):it.el;if(ix===0)e.classList.add('first');pg.appendChild(e)});
    flow.innerHTML='';flow.appendChild(pg);
    var cv=await window.html2canvas(pg,{scale:opts.scale||2,backgroundColor:'#ffffff',logging:false,useCORS:false,windowWidth:CSSW+40});
    var cssH=cv.height/(opts.scale||2),sliceH=PAGEH*(opts.scale||2);
    for(var y=0;y<cv.height;y+=sliceH){var hh=Math.min(sliceH,cv.height-y);var c2=document.createElement('canvas');c2.width=cv.width;c2.height=hh;var cx=c2.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,c2.width,hh);cx.drawImage(cv,0,y,cv.width,hh,0,0,cv.width,hh);
      shots.push({url:c2.toDataURL('image/jpeg',0.9),h:hh/(opts.scale||2)});c2.width=c2.height=0}
    cv.width=cv.height=0;
    progress(0.1+0.8*(p+1)/pages.length);await sleep(0);
  }
  var J=window.jspdf.jsPDF;var doc=new J({unit:'pt',format:opts.paper==='a4'?'a4':'letter',compress:true});
  var S=RS.state,name=RS.wsName(S),date=new Date().toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric'});
  doc.setProperties({title:'Risk summary - '+name,subject:'Excess casualty risk summary',creator:'Risk summary worksheet'});
  shots.forEach(function(s,i){if(i)doc.addPage();
    doc.setFont('helvetica','normal');doc.setFontSize(8);doc.setTextColor(110,118,130);
    doc.text('RISK SUMMARY  |  '+name.toUpperCase(),ML,32);doc.text(date,PW-MR,32,{align:'right'});
    doc.setDrawColor(122,31,43);doc.setLineWidth(0.8);doc.line(ML,38,PW-MR,38);
    doc.addImage(s.url,'JPEG',ML,MT,PW-ML-MR,s.h*K,undefined,'FAST');
    doc.setDrawColor(217,222,230);doc.setLineWidth(0.5);doc.line(ML,PH-30,PW-MR,PH-30);
    doc.text('Confidential. For underwriting use.',ML,PH-18);doc.text('Page '+(i+1)+' of '+shots.length,PW-MR,PH-18,{align:'right'});
  });
  progress(1);
  return {blob:doc.output('blob'),pages:shots.length,debug:dbg,pageH:PAGEH};
  }finally{f.remove()}
}
window.RSPDF={makePdf:makePdf,buildHtml:buildHtml,preparePrint:preparePrint};

/* dialog wiring */
var $=function(s){return document.querySelector(s)};
$('#btnPrintPdf').addEventListener('click',function(){
  try{
    preparePrint($('input[name=pdfScope]:checked').value,$('#pdfSkip').checked,$('#pdfPaper').value);
    document.body.classList.add('printing');
    var off=function(){document.body.classList.remove('printing');window.removeEventListener('afterprint',off)};
    window.addEventListener('afterprint',off);
    window.print();
    off();
  }catch(e){alert('Could not prepare print: '+(e&&e.message||e))}
});
$('#btnPdf').addEventListener('click',function(){$('#pdfOut').classList.add('hide');$('#pdfOut').innerHTML='';$('#pdfProg').classList.add('hide');RS.openDlg('#dlgPdf')});
$('#btnMakePdf').addEventListener('click',async function(){
  var b=this;b.disabled=true;var bar=$('#pdfProg');bar.classList.remove('hide');var fill=bar.firstElementChild;fill.style.width='3%';
  try{if(!window.html2canvas||!window.jspdf)throw new Error('PDF library missing');
    var res=await makePdf({scope:$('input[name=pdfScope]:checked').value,paper:$('#pdfPaper').value,skip:$('#pdfSkip').checked},function(p){fill.style.width=Math.round(p*100)+'%'});
    var nm=RS.fileBase()+'.pdf';window.__lastPdf=res;
    RS.deliver(res.blob,nm,$('#pdfOut'));$('#pdfOut').insertAdjacentHTML('afterbegin','<p class="note" style="margin:0">'+res.pages+' page'+(res.pages>1?'s':'')+' ready. On iPhone, tap Share or save to Files, or Open and then the share button.</p>');
  }catch(e){alert('Could not build the PDF: '+(e&&e.message||e))}
  finally{b.disabled=false;setTimeout(function(){bar.classList.add('hide')},400)}
});
})();
