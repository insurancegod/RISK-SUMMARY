(function(){
'use strict';
var LS='rs.v1.';
var $=function(s,r){return (r||document).querySelector(s)};
var $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
function uid(){return Math.random().toString(36).slice(2,9)}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function clone(o){return JSON.parse(JSON.stringify(o))}
function num(v){if(v==null)return null;var s=String(v).replace(/[$,%\s]/g,'');if(s===''||s==='-'||s==='.')return null;var n=parseFloat(s);return isFinite(n)?n:null}
function money(v){if(v==null||!isFinite(v))return '';var n=Math.round(v);return (n<0?'-$':'$')+Math.abs(n).toLocaleString('en-US')}
function pct(v){if(v==null||!isFinite(v))return '';return (v*100).toFixed(1)+'%'}
function fmtF(v){var t=String(v);return /\.\d$/.test(t)?v.toFixed(2):t}
function fmtDec(v){if(v==null)return '';var t=String(v);var d=(t.split('.')[1]||'').length;return d<=2?v.toFixed(2):t}
function fmtNum(v){return v==null?'':String(v)}
function fmtMoneyInput(v){return v==null?'':Math.round(v*100)/100===Math.round(v)?Math.round(v).toLocaleString('en-US'):v.toLocaleString('en-US',{maximumFractionDigits:2})}

/* ---------- defaults ---------- */
var FACTORY_RERATE=function(){
  var f=[{id:uid(),label:'Min',value:0.12},{id:uid(),label:'Max',value:0.25},{id:uid(),label:'Selected 1st mil',value:0.20}];
  var l=[{id:uid(),label:'15M',actual:null}];
  var L=l[0].id, il=[
    {id:uid(),label:'Min ILF',vals:{}},{id:uid(),label:'Target ILF',vals:{}},{id:uid(),label:'Max ILF',vals:{}},{id:uid(),label:'Selected ILF',vals:{}}];
  il[0].vals[L]=3.15; il[1].vals[L]=4.50; il[2].vals[L]=null; il[3].vals[L]=4.00;
  return {primary:null,primaryLabel:'1/2/2/1 primary CGL premium',factors:f,selFactor:f[2].id,
    hnoaPct:30,hnoaBasis:'auto',
    autoClasses:['Light','Medium','Heavy','X-Heavy'].map(function(n){return {id:uid(),label:n,count:null,rate:null}}),
    limits:l,selLimit:L,ilfs:il,selIlf:il[3].id};
};
function table(cols,rows){
  var c=cols.map(function(x){return {id:uid(),label:x}});
  return {cols:c,rows:(rows||[]).map(function(r){var o={id:uid(),cells:{}};c.forEach(function(cc,i){o.cells[cc.id]=r[i]||''});return o})};
}
function yrs(){return ['20-21','21-22','22-23','23-24','24-25','25-26'].map(function(y){return {id:uid(),year:y,html:''}})}
function newWorksheet(){
  var rr=myDefaults()||FACTORY_RERATE();
  rr=clone(rr); rr.primary=null; rr.limits.forEach(function(l){l.actual=null}); rr.autoClasses.forEach(function(a){a.count=null});
  return {v:1,id:uid(),created:Date.now(),updated:Date.now(),
    header:[['Account',''],['Reference #',''],['Agency',''],['Policy period',''],['Producer',''],['Layer',''],['SIC code classification',''],['Underwriter','']].map(function(p){return {id:uid(),k:p[0],v:p[1]}}),
    sections:[
      {id:uid(),type:'rich',title:'Operations / risk overview',html:''},
      {id:uid(),type:'losses',title:'Loss history',groups:[{id:uid(),name:'CGL',rows:yrs()},{id:uid(),name:'UMB',rows:yrs()}]},
      {id:uid(),type:'rich',title:'Strategies applicable',html:''},
      {id:uid(),type:'rich',title:'Strategy adherence | Guideline - risk specific',html:''},
      {id:uid(),type:'rich',title:'Underlying structure',html:''},
      {id:uid(),type:'rich',title:'Underlying forms',html:''},
      {id:uid(),type:'twocol',title:'Exposures - controls',lt:'Exposures',rt:'Controls',left:'',right:''},
      {id:uid(),type:'kv',title:'Pricing - six box',rows:[['Six box category','Retail category'],['Sales band','Under 75M gross sales'],['First mil factor range','.30 to .40'],['ILFs for first 5M excess','1.95 to 3.10'],['Target ILF','2.30'],['Lead 5M technical price','$10,025 to $21,249']].map(function(p){return {id:uid(),k:p[0],v:p[1]}})},
      {id:uid(),type:'rich',title:'Pricing notes',html:''}
    ],
    rerate:rr,
    sheets:{
      pricing:table(['Layer','Limit','Excess of','Carrier','Premium','Notes'],[['Lead','','','','',''],['','','','','','']]),
      schedule:table(['Coverage','Carrier','Policy period','Limits','Premium','Notes'],[['General liability','','','','',''],['Auto liability','','','','',''],['Employers liability','','','','','']]),
      auto:table(['Unit','Year','Make / model','Class','Garaging','Notes'],[['1','','','Light','',''],['2','','','','','']]),
      losses:table(['Policy year','Coverage','Date of loss','Description','Paid','Reserve','Incurred','Status'],[['','','','','','','',''],['','','','','','','','']]),
      named:table(['Named insured','FEIN','Address','Operations','Notes'],[['','','','','']])
    }};
}
function myDefaults(){try{var s=localStorage.getItem(LS+'mydefaults');return s?JSON.parse(s):null}catch(e){return null}}

/* ---------- storage ---------- */
var S=null, prefs={font:'sans',density:'roomy'}, curTab='summary';
function lsGet(k){try{return localStorage.getItem(LS+k)}catch(e){return null}}
function lsSet(k,v){try{localStorage.setItem(LS+k,v);return true}catch(e){return false}}
function index(){try{return JSON.parse(lsGet('index')||'[]')}catch(e){return []}}
function wsName(st){var a=(st.header||[]).filter(function(h){return /account/i.test(h.k)})[0];return (a&&a.v.trim())||'Untitled account'}
var saveT=null;
var firstPending=0;
function changed(){S.updated=Date.now();setStatus('Saving');clearTimeout(saveT);if(!firstPending)firstPending=Date.now();if(Date.now()-firstPending>1500){saveNow();return}saveT=setTimeout(saveNow,300);updateBrand()}
window.addEventListener('pagehide',function(){if(S)saveNow()});document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden'&&S)saveNow()});
function saveNow(){
  clearTimeout(saveT);firstPending=0;
  var ok=lsSet('ws.'+S.id,JSON.stringify(S));
  var ix=index().filter(function(x){return x.id!==S.id});ix.unshift({id:S.id,name:wsName(S),updated:S.updated});
  lsSet('index',JSON.stringify(ix));lsSet('current',S.id);
  setStatus(ok?('Saved on this device · '+new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})):'Not saved (storage blocked)');
}
function loadWs(id){try{var s=lsGet('ws.'+id);return s?migrate(JSON.parse(s)):null}catch(e){return null}}
function migrate(st){var d=newWorksheet();
  ['header','sections','rerate','sheets'].forEach(function(k){if(!st[k])st[k]=d[k]});
  ['pricing','schedule','auto','losses','named'].forEach(function(k){if(!st.sheets[k])st.sheets[k]=d.sheets[k]});
  var r=st.rerate,dr=d.rerate;Object.keys(dr).forEach(function(k){if(r[k]===undefined)r[k]=dr[k]});
  if(!st.id)st.id=uid();
  return st}
function setStatus(t){var e=$('#status');if(e)e.textContent=t}

/* ---------- undo (structural edits) ---------- */
var undoStack=[],redoStack=[];
function snapshot(){var j=JSON.stringify(S);if(undoStack.length&&undoStack[undoStack.length-1]===j)return false;undoStack.push(j);if(undoStack.length>30)undoStack.shift();redoStack=[];return true}
function popTo(j){S=migrate(JSON.parse(j));saveNow();render();updateBrand()}
function doUndo(){if(!undoStack.length){toast('Nothing to undo');return}redoStack.push(JSON.stringify(S));if(redoStack.length>30)redoStack.shift();popTo(undoStack.pop());toast('Undone')}
function doRedo(){if(!redoStack.length){toast('Nothing to redo');return}undoStack.push(JSON.stringify(S));if(undoStack.length>30)undoStack.shift();popTo(redoStack.pop());toast('Redone')}
document.addEventListener('keydown',function(e){
  var mod=e.metaKey||e.ctrlKey;if(!mod)return;
  var k=(e.key||'').toLowerCase();
  var ae=document.activeElement,ed=ae&&(ae.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName||''));
  var n=parseInt(k,10);
  if(n>=1&&n<=TABS.length){e.preventDefault();curTab=TABS[n-1][0];lsSet('lasttab',curTab);render();window.scrollTo(0,0);return}
  if(k==='z'&&!e.shiftKey&&!ed){e.preventDefault();doUndo()}
  else if((k==='z'&&e.shiftKey||k==='y')&&!ed){e.preventDefault();doRedo()}
  else if(k==='s'){e.preventDefault();saveNow();toast('Saved on this device')}
});
function updateBrand(){$('#brandName').textContent=wsName(S)}
function collapsedIds(){try{return JSON.parse(lsGet('collapsed')||'[]')}catch(e){return []}}

/* ---------- sanitizer ---------- */
var OK_TAGS={P:1,DIV:1,BR:1,B:1,STRONG:1,I:1,EM:1,U:1,S:1,STRIKE:1,H1:1,H2:1,H3:1,H4:1,UL:1,OL:1,LI:1,FONT:1,SPAN:1,BLOCKQUOTE:1,SUB:1,SUP:1,MARK:1};
var OK_CSS=/^(font-weight|font-style|text-decoration|text-decoration-line|font-size|color|background-color)$/i;
function sanitize(html){
  var doc=new DOMParser().parseFromString('<div>'+(html||'')+'</div>','text/html');
  var root=doc.body.firstChild;
  (function walk(n){
    Array.prototype.slice.call(n.childNodes).forEach(function(c){
      if(c.nodeType===8){c.remove();return}
      if(c.nodeType!==1)return;
      var t=c.tagName;
      if(/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|META|LINK|TITLE|svg|math|TEMPLATE)$/i.test(t)){c.remove();return}
      walk(c);
      if(!OK_TAGS[t]){
        if(/^(TD|TH)$/.test(t)){c.appendChild(doc.createTextNode(' '))}
        if(/^(TR|TABLE|SECTION|ARTICLE|H5|H6|PRE)$/.test(t)){var p=doc.createElement('p');while(c.firstChild)p.appendChild(c.firstChild);c.replaceWith(p);return}
        while(c.firstChild)c.parentNode.insertBefore(c.firstChild,c);c.remove();return}
      Array.prototype.slice.call(c.attributes).forEach(function(a){
        var n=a.name.toLowerCase();
        if(n==='style'){var keep=[];a.value.split(';').forEach(function(d){var kv=d.split(':');if(kv.length>=2&&OK_CSS.test(kv[0].trim())&&!/url|expression/i.test(d))keep.push(kv[0].trim()+':'+kv.slice(1).join(':').trim())});
          if(keep.length)c.setAttribute('style',keep.join(';'));else c.removeAttribute('style')}
        else if(n==='size'&&t==='FONT'){}
        else if(n==='start'&&t==='OL'){}
        else c.removeAttribute(a.name)});
    })})(root);
  return root.innerHTML;
}

/* ---------- path helpers ---------- */
function getP(path){return path.split('.').reduce(function(o,k){return o==null?o:o[k]},S)}
function setP(path,v){var ks=path.split('.'),o=S;for(var i=0;i<ks.length-1;i++)o=o[ks[i]];o[ks[ks.length-1]]=v}
function findById(arr,id){for(var i=0;i<arr.length;i++)if(arr[i].id===id)return i;return -1}

/* ---------- calc ---------- */
function calc(r){
  var P=r.primary||0, out={fw:{},wa:{},price:{},pct:{}};
  r.factors.forEach(function(f){out.fw[f.id]=f.value==null?null:P*f.value});
  var ap=0;r.autoClasses.forEach(function(a){a._prem=(a.count||0)*(a.rate||0);ap+=a._prem});
  out.autoPrem=ap;
  out.hnoaBase=r.hnoaBasis==='primary'?P:ap;
  out.hnoa=(r.hnoaPct||0)/100*out.hnoaBase;
  out.autoLoad=ap+out.hnoa;
  r.factors.forEach(function(f){out.wa[f.id]=out.fw[f.id]==null?null:out.fw[f.id]+out.autoLoad});
  r.limits.forEach(function(l){out.price[l.id]={};out.pct[l.id]={};
    r.ilfs.forEach(function(il){var v=il.vals[l.id];out.price[l.id][il.id]={};out.pct[l.id][il.id]={};
      r.factors.forEach(function(f){var w=out.wa[f.id];var p=(v==null||w==null)?null:w*v;out.price[l.id][il.id][f.id]=p;
        out.pct[l.id][il.id][f.id]=(p!=null&&l.actual)?p/l.actual-1:null})})});
  var sl=r.selLimit,si=r.selIlf,sf=r.selFactor;
  out.sel=(out.price[sl]&&out.price[sl][si])?out.price[sl][si][sf]:null;
  out.selPct=(out.pct[sl]&&out.pct[sl][si])?out.pct[sl][si][sf]:null;
  return out;
}

/* ---------- render: summary ---------- */
function sectionTools(i){return '<span class="tools"><button class="btn ghost" data-act="secUp" data-i="'+i+'" title="Move up" aria-label="Move up">&#8593;</button><button class="btn ghost" data-act="secDown" data-i="'+i+'" title="Move down" aria-label="Move down">&#8595;</button><button class="btn ghost" data-act="secDup" data-i="'+i+'" title="Duplicate section" aria-label="Duplicate section">Copy</button><button class="btn ghost danger" data-act="secDel" data-i="'+i+'" aria-label="Remove section">Remove</button></span>'}
function kvHtml(rows,path,one){
  return '<div class="kv'+(one?' one':'')+'">'+rows.map(function(r,j){
    return '<div class="row"><div class="k" contenteditable="plaintext-only" data-txt="'+path+'.'+j+'.k">'+esc(r.k)+'</div><div class="v" contenteditable="plaintext-only" data-txt="'+path+'.'+j+'.v">'+esc(r.v)+'</div><button class="x" data-act="kvDel" data-path="'+path+'" data-i="'+j+'" aria-label="Remove field">&times;</button></div>'}).join('')+'</div>'+
    '<div class="addbar"><button class="btn small" data-act="kvAdd" data-path="'+path+'">Add field</button></div>';
}
function renderSummary(){
  var h='<div class="card" data-sec="acct"><div class="card-h gray"><span class="title">Account</span><button class="chev" data-collapse="acct" aria-label="Collapse">▾</button></div><div class="card-b" style="padding:0">'+kvHtml(S.header,'header')+'</div></div>';
  S.sections.forEach(function(s,i){
    var p='sections.'+i;
    h+='<div class="card'+(collapsedIds().indexOf(s.id)>=0?' collapsed':'')+'" data-sec="'+s.id+'"><div class="card-h"><span class="drag" draggable="true" title="Drag to reorder" aria-label="Drag to reorder">&#10303;</span><span class="title" contenteditable="plaintext-only" data-txt="'+p+'.title">'+esc(s.title)+'</span><button class="chev" data-collapse="'+s.id+'" aria-label="Collapse">&#9662;</button>'+sectionTools(i)+'</div><div class="card-b">';
    if(s.type==='rich')h+='<div class="rt" contenteditable="true" data-rich="'+p+'.html" data-ph="Type here. Use the format bar for bold, lists, headings and size.">'+s.html+'</div>';
    else if(s.type==='twocol')h+='<div class="twocol"><div><div class="sub" contenteditable="plaintext-only" data-txt="'+p+'.lt">'+esc(s.lt)+'</div><div class="rt" contenteditable="true" data-rich="'+p+'.left" data-ph="Exposures">'+s.left+'</div></div><div><div class="sub" contenteditable="plaintext-only" data-txt="'+p+'.rt">'+esc(s.rt)+'</div><div class="rt" contenteditable="true" data-rich="'+p+'.right" data-ph="Controls">'+s.right+'</div></div></div>';
    else if(s.type==='kv')h+=kvHtml(s.rows,p+'.rows',true);
    else if(s.type==='losses'){
      s.groups.forEach(function(g,gi){var gp=p+'.groups.'+gi;
        h+='<div class="loss-group"><div class="gh"><input value="'+esc(g.name)+'" data-val="'+gp+'.name" aria-label="Coverage name"><span style="flex:1"></span><button class="btn small" data-act="yrAdd" data-path="'+gp+'">Add year</button><button class="btn small ghost danger" data-act="grpDel" data-path="'+p+'" data-i="'+gi+'">Remove</button></div>';
        g.rows.forEach(function(r,ri){h+='<div class="lrow"><input class="yr" value="'+esc(r.year)+'" data-val="'+gp+'.rows.'+ri+'.year" aria-label="Year"><div class="rt" contenteditable="true" data-rich="'+gp+'.rows.'+ri+'.html" data-ph="Losses, counts, notes"></div><button class="x" data-act="yrDel" data-path="'+gp+'" data-i="'+ri+'" aria-label="Remove year">&times;</button></div>'});
        h+='</div>'});
      h+='<div class="addbar"><button class="btn small" data-act="grpAdd" data-path="'+p+'">Add coverage</button></div>';
    }
    else if(s.type==='table')h+=tableHtml(s.table,p+'.table');
    h+='</div></div>';
  });
  h+='<div class="addbar"><button class="btn" data-act="secAdd" data-type="rich">Add text section</button><button class="btn" data-act="secAdd" data-type="twocol">Add two-column section</button><button class="btn" data-act="secAdd" data-type="kv">Add field list</button><button class="btn" data-act="secAdd" data-type="table">Add table</button></div>';
  var m=$('#main');m.innerHTML=h;
  // rich html for loss rows set after (avoid attribute escaping issues)
  S.sections.forEach(function(s,i){if(s.type==='losses')s.groups.forEach(function(g,gi){g.rows.forEach(function(r,ri){var e=m.querySelector('[data-rich="sections.'+i+'.groups.'+gi+'.rows.'+ri+'.html"]');if(e)e.innerHTML=r.html})})});
}

/* ---------- render: generic table ---------- */
function tableHtml(t,path,extra){
  var h='<div class="scroll"><table class="grid"><thead><tr>'+t.cols.map(function(c,ci){
    return '<th><span class="edit" contenteditable="plaintext-only" data-txt="'+path+'.cols.'+ci+'.label">'+esc(c.label)+'</span><button class="x colx" data-act="colDel" data-path="'+path+'" data-i="'+ci+'" aria-label="Remove column">&times;</button></th>'}).join('')+'<th style="width:28px"></th></tr></thead><tbody>';
  t.rows.forEach(function(r,ri){h+='<tr>'+t.cols.map(function(c){return '<td class="plain" contenteditable="plaintext-only" data-cell="'+path+'.rows.'+ri+'.cells.'+c.id+'">'+esc(r.cells[c.id]||'')+'</td>'}).join('')+'<td><button class="x" data-act="rowDel" data-path="'+path+'" data-i="'+ri+'" aria-label="Remove row">&times;</button></td></tr>'});
  h+='</tbody></table></div><div class="addbar"><button class="btn small" data-act="rowAdd" data-path="'+path+'">Add row</button><button class="btn small" data-act="colAdd" data-path="'+path+'">Add column</button>'+(extra||'')+'</div>';
  return h;
}
var SHEETS={pricing:'Pricing',schedule:'Schedule of underlying',auto:'Auto schedule',losses:'Loss history detail',named:'Named insureds'};
function renderSheet(k){
  var extra=k==='auto'?'<button class="btn small primary" data-act="autoApply">Apply counts by class to Re-rate</button>':'';
  var note=k==='auto'?'<p class="note">The Class column feeds the Re-rate auto fleet count. Use the same class names as the Re-rate sheet (Light, Medium, Heavy, X-Heavy, or your own).</p>':'';
  $('#main').innerHTML='<div class="card"><div class="card-h gray"><span class="title">'+esc(SHEETS[k])+'</span></div><div class="card-b">'+tableHtml(S.sheets[k],'sheets.'+k,extra)+note+'</div></div>';
}

/* ---------- render: re-rate ---------- */
function radio(name,val,on,label){return '<label class="radio"><input type="radio" name="'+name+'" value="'+val+'"'+(on?' checked':'')+' data-sel="'+name+'">'+(label||'')+'</label>'}
function numIn(path,v,cls,aria,money_){return '<input class="cell '+(cls||'')+'" inputmode="decimal" autocomplete="off" data-num="'+path+'"'+(money_?' data-money="1"':'')+' value="'+esc(money_?fmtMoneyInput(v):(/factors|ilfs/.test(path)?fmtDec(v):fmtNum(v)))+'" aria-label="'+esc(aria||'')+'">'}
function txtIn(path,v,aria){return '<input class="cell txt" data-val="'+path+'" value="'+esc(v)+'" aria-label="'+esc(aria||'')+'">'}
function renderRerate(){
  var r=S.rerate,h='';
  h+='<div class="headline"><div><div class="lab">Selected technical price <span data-out="selLimitLabel"></span></div><div class="big" data-out="sel"></div><div class="formula" data-out="formula"></div></div>'+
     '<div class="inline"><button class="btn" data-act="rrSaveDefaults">Save setup as my defaults</button><button class="btn" data-act="rrReset">Reset factors</button></div></div>';
  // CGL premium
  h+='<div class="card"><div class="card-h gray"><span class="title">CGL premium</span></div><div class="card-b"><div class="inline"><label><input class="cell txt" style="width:15em" data-val="rerate.primaryLabel" value="'+esc(r.primaryLabel)+'" aria-label="Primary label"></label><label>$'+numIn('rerate.primary',r.primary,'big','Primary CGL premium',true)+'</label></div></div></div>';
  // factors
  h+='<div class="card"><div class="card-h"><span class="title">1st million factor</span></div><div class="card-b"><div class="scroll"><table class="grid"><thead><tr><th>Use</th><th>Factor name</th><th class="num">Factor</th><th class="num">1st million w/o auto</th><th class="num">1st million w/ auto</th><th></th></tr></thead><tbody>';
  r.factors.forEach(function(f,i){h+='<tr class="'+(f.id===r.selFactor?'sel':'')+'" data-frow="'+f.id+'"><td>'+radio('selFactor',f.id,f.id===r.selFactor)+'</td><td>'+txtIn('rerate.factors.'+i+'.label',f.label,'Factor name')+'</td><td class="num">'+numIn('rerate.factors.'+i+'.value',f.value,'','Factor')+'</td><td class="num out" data-out="fw.'+f.id+'"></td><td class="num out" data-out="wa.'+f.id+'"></td><td><button class="x" data-act="facDel" data-i="'+i+'" aria-label="Remove factor">&times;</button></td></tr>'});
  h+='</tbody></table></div><div class="addbar"><button class="btn small" data-act="facAdd">Add factor</button></div><p class="note">1st million w/o auto = primary x factor. 1st million w/ auto adds the total auto load below. The selected row is the green path.</p></div></div>';
  // auto
  h+='<div class="card"><div class="card-h"><span class="title">Auto fleet count and per unit rates</span></div><div class="card-b"><div class="scroll"><table class="grid"><thead><tr><th>Class</th><th class="num">Count</th><th class="num">Per unit rate</th><th class="num">Premium</th><th></th></tr></thead><tbody>';
  r.autoClasses.forEach(function(a,i){h+='<tr><td>'+txtIn('rerate.autoClasses.'+i+'.label',a.label,'Class')+'</td><td class="num">'+numIn('rerate.autoClasses.'+i+'.count',a.count,'','Count')+'</td><td class="num">'+numIn('rerate.autoClasses.'+i+'.rate',a.rate,'','Rate',true)+'</td><td class="num out" data-out="ap.'+a.id+'"></td><td><button class="x" data-act="acDel" data-i="'+i+'" aria-label="Remove class">&times;</button></td></tr>'});
  h+='<tr class="sub"><td colspan="3">Auto premium</td><td class="num" data-out="autoPrem"></td><td></td></tr>';
  h+='<tr class="sub"><td colspan="3"><span class="inline" style="gap:6px">HNOA surcharge '+numIn('rerate.hnoaPct',r.hnoaPct,'pctin','HNOA percent')+'% of <select data-val="rerate.hnoaBasis" aria-label="HNOA basis"><option value="auto"'+(r.hnoaBasis==='auto'?' selected':'')+'>auto premium</option><option value="primary"'+(r.hnoaBasis==='primary'?' selected':'')+'>primary CGL premium</option></select></span></td><td class="num" data-out="hnoa"></td><td></td></tr>';
  h+='<tr class="tot"><td colspan="3">Total auto load</td><td class="num" data-out="autoLoad"></td><td></td></tr>';
  h+='</tbody></table></div><div class="addbar"><button class="btn small" data-act="acAdd">Add class</button></div></div></div>';
  // ILF table
  h+='<div class="card"><div class="card-h"><span class="title">ILF factors</span></div><div class="card-b"><div class="scroll"><table class="grid"><thead><tr><th>Use</th><th>ILF name</th>';
  r.limits.forEach(function(l,li){h+='<th class="num"><div style="display:flex;gap:4px;align-items:center">'+radio('selLimit',l.id,l.id===r.selLimit)+'<input class="cell txt" style="min-width:4.5em" data-val="rerate.limits.'+li+'.label" value="'+esc(l.label)+'" aria-label="Limit label"><button class="x" data-act="limDel" data-i="'+li+'" aria-label="Remove limit">&times;</button></div></th>'});
  h+='<th></th></tr></thead><tbody>';
  r.ilfs.forEach(function(il,i){h+='<tr class="'+(il.id===r.selIlf?'sel':'')+'"><td>'+radio('selIlf',il.id,il.id===r.selIlf)+'</td><td>'+txtIn('rerate.ilfs.'+i+'.label',il.label,'ILF name')+'</td>';
    r.limits.forEach(function(l){h+='<td class="num">'+numIn('rerate.ilfs.'+i+'.vals.'+l.id,il.vals[l.id],'','ILF '+l.label)+'</td>'});
    h+='<td><button class="x" data-act="ilfDel" data-i="'+i+'" aria-label="Remove ILF">&times;</button></td></tr>'});
  h+='</tbody></table></div><div class="addbar"><button class="btn small" data-act="ilfAdd">Add ILF row</button><button class="btn small" data-act="limAdd">Add limit / layer</button></div><p class="note">Each column is a lead limit or layer with its own ILFs. The radio in the column header picks the limit for the headline price. Leave an ILF blank (for example Max ILF) until you have it.</p></div></div>';
  // pricing per limit
  r.limits.forEach(function(l,li){
    h+='<div class="card"><div class="card-h gray"><span class="title">Re-rated pricing of <span data-out="limLabel.'+l.id+'">'+esc(l.label)+'</span> and comparison to actual UL pricing</span></div><div class="card-b">';
    h+='<div class="inline" style="margin-bottom:8px"><label>Actual lead <span data-out="limLabel2.'+l.id+'">'+esc(l.label)+'</span> pricing $'+numIn('rerate.limits.'+li+'.actual',l.actual,'','Actual pricing',true)+'</label></div>';
    h+='<div class="scroll"><table class="grid"><thead><tr><th>ILF</th><th class="num">ILF</th>';
    r.factors.forEach(function(f){h+='<th class="num"><span data-out="fl.'+l.id+'.'+f.id+'">'+esc(f.label)+'</span> 1st million</th><th class="num">% from actual</th>'});
    h+='</tr></thead><tbody>';
    r.ilfs.forEach(function(il){h+='<tr class="'+(il.id===r.selIlf?'sel':'')+'"><td data-out="il.'+l.id+'.'+il.id+'">'+esc(il.label)+'</td><td class="num" data-out="ilfv.'+l.id+'.'+il.id+'"></td>';
      r.factors.forEach(function(f){var sc=(l.id===r.selLimit&&il.id===r.selIlf&&f.id===r.selFactor)?' selcell':(f.id===r.selFactor?' selcol':'');
        h+='<td class="num out'+sc+'" data-out="p.'+l.id+'.'+il.id+'.'+f.id+'"></td><td class="num out'+sc+'" data-out="c.'+l.id+'.'+il.id+'.'+f.id+'"></td>'});
      h+='</tr>'});
    h+='</tbody></table></div></div></div>';
  });
  $('#main').innerHTML=h;
  recalc();
}
function recalc(){
  if(curTab!=='rerate')return;
  var r=S.rerate,o=calc(r),set=function(k,v){var e=document.querySelector('[data-out="'+k+'"]');if(e)e.textContent=v};
  r.factors.forEach(function(f){set('fw.'+f.id,money(o.fw[f.id]));set('wa.'+f.id,money(o.wa[f.id]))});
  r.autoClasses.forEach(function(a){set('ap.'+a.id,money(a._prem))});
  set('autoPrem',money(o.autoPrem));set('hnoa',money(o.hnoa));set('autoLoad',money(o.autoLoad));
  r.limits.forEach(function(l){r.ilfs.forEach(function(il){set('ilfv.'+l.id+'.'+il.id,il.vals[l.id]==null?'':il.vals[l.id].toFixed(2));
    r.factors.forEach(function(f){set('p.'+l.id+'.'+il.id+'.'+f.id,money(o.price[l.id][il.id][f.id]));set('c.'+l.id+'.'+il.id+'.'+f.id,pct(o.pct[l.id][il.id][f.id]))})});
    set('limLabel.'+l.id,l.label);r.factors.forEach(function(f){set('fl.'+l.id+'.'+f.id,f.label)});r.ilfs.forEach(function(il){set('il.'+l.id+'.'+il.id,il.label)});set('limLabel2.'+l.id,l.label)});
  var L=r.limits[findById(r.limits,r.selLimit)],F=r.factors[findById(r.factors,r.selFactor)],I=r.ilfs[findById(r.ilfs,r.selIlf)];
  set('selLimitLabel',L?'('+L.label+')':'');
  set('sel',o.sel==null?'Enter an ILF for the selected row':money(o.sel)+(o.selPct!=null?'  ('+(o.selPct>=0?'+':'')+pct(o.selPct)+' vs actual)':''));
  var fx=F&&F.value!=null?F.value:null, iv=I&&L?I.vals[L.id]:null;
  set('formula',(F&&I&&L)?('Primary '+money(r.primary||0)+' x '+(fx==null?'?':fmtF(fx))+' = '+money(o.fw[F.id])+' + auto load '+money(o.autoLoad)+' = '+money(o.wa[F.id])+' x ILF '+(iv==null?'?':iv.toFixed(2))+' = '+(o.sel==null?'?':money(o.sel))):'');
}

/* ---------- tabs ---------- */
var TABS=[['summary','Summary'],['rerate','Re-rate'],['pricing','Pricing'],['schedule','Schedule'],['auto','Auto'],['losses','Loss history'],['named','Named insureds']];
function tabHasData(k){
  var S0=S;if(!S0)return false;
  if(k==='summary'){
    var hd=(S0.header||[]).some(function(h){return (h.v||'').trim()});
    var secs=(S0.sections||[]).some(function(s){
      if(s.type==='rich')return (s.html||'').replace(/<[^>]*>/g,'').trim();
      if(s.type==='twocol')return (s.left||'').replace(/<[^>]*>/g,'').trim()||(s.right||'').replace(/<[^>]*>/g,'').trim();
      if(s.type==='kv')return (s.rows||[]).some(function(r){return (r.v||'').trim()});
      if(s.type==='losses')return (s.groups||[]).some(function(g){return g.rows.some(function(r){return (r.html||'').replace(/<[^>]*>/g,'').trim()})});
      return true;
    });
    return hd||secs;
  }
  if(k==='rerate'){var r=S0.rerate;if(!r)return false;
    if((r.primary||0)>0)return true;
    if((r.factors||[]).some(function(f){return f.value!=null}))return true;
    if((r.ilfs||[]).some(function(il){return Object.keys(il.vals||{}).some(function(l){return il.vals[l]!=null})}))return true;
    if((r.autoClasses||[]).some(function(a){return (a.count||0)>0||(a.rate||0)>0}))return true;
    return false;
  }
  var t=S0.sheets&&S0.sheets[k];if(!t)return false;
  return (t.rows||[]).some(function(rw){return (t.cols||[]).some(function(c){return (rw.cells[c.id]||'').trim()})});
}
function render(){
  $$('.tab').forEach(function(t){var on=t.dataset.tab===curTab;t.classList.toggle('on',on);if(on)lsSet('lasttab',curTab);var b=t.querySelector('.dot');if(b)b.classList.toggle('show',!on&&tabHasData(t.dataset.tab))});
  if(curTab==='summary')renderSummary();else if(curTab==='rerate')renderRerate();else renderSheet(curTab);
  fmtState();
}

/* ---------- events ---------- */
document.addEventListener('input',function(e){
  var t=e.target,d=t.dataset;
  if(d.rich){setP(d.rich,t.innerHTML);changed();return}
  if(d.txt){setP(d.txt,t.innerText.replace(/\n$/,''));changed();if(/^header/.test(d.txt))updateBrand();return}
  if(d.cell){setP(d.cell,t.innerText.replace(/\n$/,''));changed();return}
  if(d.num){setP(d.num,num(t.value));changed();recalc();return}
  if(d.val&&t.tagName!=='SELECT'){setP(d.val,t.value);changed();recalc();return}
});
document.addEventListener('change',function(e){
  var t=e.target,d=t.dataset;
  if(d.sel){S.rerate[d.sel]=t.value;changed();renderRerate();return}
  if(d.val&&t.tagName==='SELECT'){setP(d.val,t.value);changed();recalc();return}
});
document.addEventListener('focusout',function(e){var t=e.target;if(t.dataset&&t.dataset.money){var v=num(t.value);t.value=fmtMoneyInput(v)}});
function pasteIntoTable(cell,text){
  var m=/^(.*\.rows)\.(\d+)\.cells\.(.*)$/.exec(cell.dataset.cell);if(!m)return;
  var rows=getP(m[1]);var startRow=+m[2],colId=m[3];
  var grid=text.replace(/^\n|\n$/g,'').split('\n').map(function(line){return line.split('\t')});
  var curRow=rows[startRow];if(!curRow)return;
  var colIds=Object.keys(curRow.cells);
  var ci=colIds.indexOf(colId);if(ci<0)return;
  grid.forEach(function(line,dr){
    line.forEach(function(val,dc){
      var r=rows[startRow+dr];
      if(!r){var o={id:uid(),cells:{}};colIds.forEach(function(id){o.cells[id]=''});rows.push(o);r=rows[rows.length-1]}
      var id=colIds[ci+dc];if(id!=null)r.cells[id]=val;
    });
  });
  changed();render();
  var endRow=startRow+grid.length-1,endCol=Math.min(ci+(grid[0]?grid[0].length:1)-1,colIds.length-1);
  var lastId=colIds[endCol];
  var el=document.querySelector('[data-cell="'+m[1]+'.'+endRow+'.cells.'+lastId+'"]');
  if(el)el.focus();
}
document.addEventListener('paste',function(e){
  var cd=e.clipboardData;if(!cd)return;
  var t=e.target;
  if(t&&t.dataset&&t.dataset.cell!=null){var tx=cd.getData('text/plain');if(tx&&(tx.indexOf('\t')>=0||tx.indexOf('\n')>=0)){e.preventDefault();pasteIntoTable(t,tx);return}}
  var rt=t.closest&&t.closest('[data-rich]');if(!rt)return;
  var h=cd.getData('text/html'),txt=cd.getData('text/plain');
  e.preventDefault();
  if(h){document.execCommand('insertHTML',false,sanitize(h))}else{document.execCommand('insertText',false,txt)}
});
function addRowAndFocus(cellPath){
  var m=/^(.*\.rows)\.(\d+)\.cells\.(.*)$/.exec(cellPath);if(!m)return false;
  var rows=getP(m[1]);if(!rows||!rows.length)return false;
  var colIds=Object.keys(rows[0].cells);
  var o={id:uid(),cells:{}};colIds.forEach(function(id){o.cells[id]=''});
  rows.push(o);changed();render();
  var newIdx=rows.length-1,newPath=m[1]+'.'+newIdx+'.cells.'+m[3];
  var el=document.querySelector('[data-cell="'+newPath+'"]');
  if(el){el.focus();selectAll(el)}
  return true;
}
document.addEventListener('keydown',function(e){
  if(e.key!=='Enter'||e.shiftKey)return;
  var t=e.target;
  if(t&&t.dataset&&t.dataset.cell!=null){e.preventDefault();
    var tr=t.parentNode,rows=Array.prototype.slice.call(tr.parentNode.children);
    var ri=rows.indexOf(tr),ci=Array.prototype.slice.call(tr.children).indexOf(t);
    var next=rows[ri+1]&&rows[ri+1].children[ci];
    if(next&&next.dataset.cell!=null){next.focus();selectAll(next)}else addRowAndFocus(t.dataset.cell);
  }else if(t&&t.dataset&&t.dataset.txt&&t.closest('.kv')){e.preventDefault();
    var kv=t.closest('.kv'),fields=Array.prototype.slice.call(kv.querySelectorAll('[data-txt]'));
    var idx=fields.indexOf(t),nf=fields[idx+1];if(nf){nf.focus();selectAll(nf)}
  }
});
document.addEventListener('click',function(e){
  var cc=e.target.closest('[data-collapse]');
  if(cc){var id=cc.dataset.collapse;var ids=collapsedIds();var ix=ids.indexOf(id);if(ix>=0)ids.splice(ix,1);else ids.push(id);lsSet('collapsed',JSON.stringify(ids));var card=cc.closest('.card');if(card)card.classList.toggle('collapsed',ix<0);return}
  var b=e.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,i=+b.dataset.i,p=b.dataset.path,r=S.rerate;
  var acts={
    secUp:function(){if(i>0){var s=S.sections.splice(i,1)[0];S.sections.splice(i-1,0,s)}},
    secDown:function(){if(i<S.sections.length-1){var s=S.sections.splice(i,1)[0];S.sections.splice(i+1,0,s)}},
    secDel:function(){if(!confirm('Remove the section "'+S.sections[i].title+'"?'))return false;S.sections.splice(i,1)},
    secDup:function(){var s=S.sections[i];if(!s)return false;var c=clone(s);c.id=uid();c.title=(s.title||'Section')+' (copy)';
      if(c.groups)c.groups.forEach(function(g){g.id=uid();g.rows.forEach(function(r){r.id=uid()})});
      if(c.rows)c.rows.forEach(function(r){r.id=uid()});
      if(c.cols)c.cols.forEach(function(cc){cc.id=uid()});
      S.sections.splice(i+1,0,c)},
    secAdd:function(){var t=b.dataset.type,s={id:uid(),type:t,title:'New section'};
      if(t==='rich')s.html='';if(t==='twocol'){s.lt='Left';s.rt='Right';s.left='';s.right=''}
      if(t==='kv')s.rows=[{id:uid(),k:'Field',v:''}];if(t==='table')s.table=table(['Column 1','Column 2','Column 3'],[['','','']]);
      S.sections.push(s);setTimeout(function(){var c=$$('.card');c=c[c.length-1];if(c){c.scrollIntoView({behavior:'smooth',block:'center'});var tt=c.querySelector('.title');if(tt){tt.focus();selectAll(tt)}}},30)},
    kvAdd:function(){getP(p).push({id:uid(),k:'Field',v:''})},
    kvDel:function(){getP(p).splice(i,1)},
    yrAdd:function(){var g=getP(p),last=g.rows[g.rows.length-1],y='';
      if(last){var m=/^(\d{2})-(\d{2})$/.exec(last.year.trim());if(m)y=pad2(+m[1]+1)+'-'+pad2(+m[2]+1)}g.rows.push({id:uid(),year:y,html:''})},
    yrDel:function(){getP(p).rows.splice(i,1)},
    grpAdd:function(){var s=getP(p);s.groups.push({id:uid(),name:'AUTO',rows:yrs()})},
    grpDel:function(){var s=getP(p);if(!confirm('Remove '+s.groups[i].name+' loss years?'))return false;s.groups.splice(i,1)},
    rowAdd:function(){var t=getP(p),o={id:uid(),cells:{}};t.cols.forEach(function(c){o.cells[c.id]=''});t.rows.push(o)},
    rowDel:function(){getP(p).rows.splice(i,1)},
    colAdd:function(){var t=getP(p);t.cols.push({id:uid(),label:'New column'})},
    colDel:function(){var t=getP(p);if(t.cols.length<2)return false;if(!confirm('Remove column "'+t.cols[i].label+'"?'))return false;t.cols.splice(i,1)},
    facAdd:function(){r.factors.push({id:uid(),label:'Factor '+(r.factors.length+1),value:null})},
    facDel:function(){if(r.factors.length<2)return false;var f=r.factors.splice(i,1)[0];if(r.selFactor===f.id)r.selFactor=r.factors[r.factors.length-1].id},
    acAdd:function(){r.autoClasses.push({id:uid(),label:'Class',count:null,rate:null})},
    acDel:function(){r.autoClasses.splice(i,1)},
    ilfAdd:function(){var o={id:uid(),label:'ILF '+(r.ilfs.length+1),vals:{}};r.limits.forEach(function(l){o.vals[l.id]=null});r.ilfs.push(o)},
    ilfDel:function(){if(r.ilfs.length<2)return false;var x=r.ilfs.splice(i,1)[0];if(r.selIlf===x.id)r.selIlf=r.ilfs[r.ilfs.length-1].id},
    limAdd:function(){var l={id:uid(),label:'New limit',actual:null};r.limits.push(l);r.ilfs.forEach(function(il){il.vals[l.id]=null})},
    limDel:function(){if(r.limits.length<2)return false;var l=r.limits[i];if(!confirm('Remove the '+l.label+' column?'))return false;r.limits.splice(i,1);r.ilfs.forEach(function(il){delete il.vals[l.id]});if(r.selLimit===l.id)r.selLimit=r.limits[0].id},
    rrReset:function(){var md=myDefaults();var useMine=md&&confirm('Reset to your saved defaults? Choose Cancel for the original template factors.');
      var d=clone(useMine?md:FACTORY_RERATE());if(!useMine&&!confirm('Reset factors, ILFs, limits, HNOA and auto rates to the original template values? Primary premium and auto counts stay.'))return false;
      d.primary=r.primary;d.primaryLabel=r.primaryLabel;
      d.autoClasses.forEach(function(a){var m=r.autoClasses.filter(function(x){return x.label.toLowerCase()===a.label.toLowerCase()})[0];if(m)a.count=m.count});
      S.rerate=d;toast('Rating setup reset')},
    rrSaveDefaults:function(){var d=clone(r);d.primary=null;d.limits.forEach(function(l){l.actual=null});d.autoClasses.forEach(function(a){a.count=null});lsSet('mydefaults',JSON.stringify(d));toast('Saved. New worksheets start with this setup.');return false},
    autoApply:function(){var t=S.sheets.auto,cc=t.cols.filter(function(c){return /class/i.test(c.label)})[0];if(!cc){alert('Add a column named Class first.');return false}
      var counts={};t.rows.forEach(function(rw){var k=(rw.cells[cc.id]||'').trim();if(k)counts[k.toLowerCase()]=(counts[k.toLowerCase()]||{n:0,label:k}),counts[k.toLowerCase()].n++});
      r.autoClasses.forEach(function(a){var c=counts[a.label.toLowerCase()];a.count=c?c.n:null;if(c)c.used=1});
      Object.keys(counts).forEach(function(k){if(!counts[k].used)r.autoClasses.push({id:uid(),label:counts[k].label,count:counts[k].n,rate:null})});
      toast('Counts applied to Re-rate');changed();return false}
  };
  if(!acts[a])return;
  var pushed=snapshot();
  var res=acts[a]();if(res===false){if(pushed)undoStack.pop();return}
  changed();render();
});

/* ---------- section reorder: drag handle + Alt+arrows ---------- */
var dragSecId=null;
function secIndexOf(id){for(var i=0;i<S.sections.length;i++)if(S.sections[i].id===id)return i;return -1}
function moveSection(from,to){if(from===to||from<0||to<0||from>=S.sections.length||to>=S.sections.length)return false;snapshot();var s=S.sections.splice(from,1)[0];S.sections.splice(to,0,s);return true}
function clearDropMarks(){var m=document.querySelectorAll('.card.drop-above,.card.drop-below');for(var i=0;i<m.length;i++){m[i].classList.remove('drop-above');m[i].classList.remove('drop-below')}}
document.addEventListener('dragstart',function(e){
  var h=e.target.closest&&e.target.closest('.drag');if(!h)return;
  var card=h.closest('.card');if(!card||!card.dataset.sec||card.dataset.sec==='acct'){e.preventDefault();return}
  dragSecId=card.dataset.sec;
  try{e.dataTransfer.setData('text/plain',dragSecId);e.dataTransfer.effectAllowed='move'}catch(x){}
  card.classList.add('dragging');
});
document.addEventListener('dragover',function(e){
  if(!dragSecId)return;
  var card=e.target.closest&&e.target.closest('.card');
  if(!card||!card.dataset.sec||card.dataset.sec==='acct')return;
  e.preventDefault();
  try{e.dataTransfer.dropEffect='move'}catch(x){}
  clearDropMarks();
  var r=card.getBoundingClientRect();
  card.classList.add(e.clientY<r.top+r.height/2?'drop-above':'drop-below');
});
document.addEventListener('dragleave',function(e){
  var card=e.target.closest&&e.target.closest('.card');
  if(card){card.classList.remove('drop-above');card.classList.remove('drop-below')}
});
document.addEventListener('drop',function(e){
  if(!dragSecId)return;
  var card=e.target.closest&&e.target.closest('.card');
  if(!card||!card.dataset.sec||card.dataset.sec==='acct')return;
  e.preventDefault();
  var from=secIndexOf(dragSecId),to=secIndexOf(card.dataset.sec);
  if(from<0||to<0)return;
  var r=card.getBoundingClientRect();
  if(e.clientY>=r.top+r.height/2)to+=1;      // dropped on lower half -> after that card
  if(to>from)to-=1;                            // account for the removal shifting indices
  if(moveSection(from,to)){changed();render();toast('Section moved')}
  dragSecId=null;
});
document.addEventListener('dragend',function(){
  dragSecId=null;clearDropMarks();
  var d=document.querySelector('.card.dragging');if(d)d.classList.remove('dragging');
});
document.addEventListener('keydown',function(e){
  if(!e.altKey||e.metaKey||e.ctrlKey)return;
  var k=(e.key||'').toLowerCase();
  if(k!=='arrowup'&&k!=='arrowdown')return;
  var ae=document.activeElement;
  if(!ae||!ae.dataset||!/^sections\.\d+\.title$/.test(ae.dataset.txt||''))return;
  var from=+ae.dataset.txt.split('.')[1];
  var to=k==='arrowup'?from-1:from+1;
  if(to<0||to>=S.sections.length)return;
  e.preventDefault();
  if(moveSection(from,to)){changed();render();
    var id=S.sections[to].id,card=document.querySelector('.card[data-sec="'+id+'"]');
    if(card){var t=card.querySelector('.title');if(t){t.focus();selectAll(t)}}}
});
function pad2(n){n=n%100;return (n<10?'0':'')+n}
function selectAll(el){var rg=document.createRange();rg.selectNodeContents(el);var s=getSelection();s.removeAllRanges();s.addRange(rg)}
$$('.tab').forEach(function(t){t.addEventListener('click',function(){curTab=t.dataset.tab;lsSet('lasttab',curTab);render();window.scrollTo(0,0)})});

/* ---------- format bar ---------- */
var savedRange=null,lastRich=null;
document.addEventListener('selectionchange',function(){var s=getSelection();if(!s.rangeCount)return;var n=s.anchorNode;var el=n&&(n.nodeType===1?n:n.parentElement);var rt=el&&el.closest&&el.closest('[data-rich]');var ae=document.activeElement;if(rt&&ae&&(ae===rt||rt.contains(ae)||ae.contains(rt))){savedRange=s.getRangeAt(0).cloneRange();lastRich=rt}fmtState()});
function restore(){if(!lastRich||!document.body.contains(lastRich))return false;lastRich.focus({preventScroll:true});if(savedRange){var s=getSelection();s.removeAllRanges();s.addRange(savedRange)}return true}
function fmtState(){var bar=$('#fmtbar');var on=lastRich&&document.body.contains(lastRich);bar.classList.toggle('disabled',!on);
  ['bold','italic','underline','strikeThrough','insertUnorderedList','insertOrderedList'].forEach(function(c){var b=bar.querySelector('[data-cmd="'+c+'"]');if(b){var st=false;try{st=on&&document.queryCommandState(c)}catch(e){}b.classList.toggle('on',!!st)}})}
$$('#fmtbar [data-cmd]').forEach(function(b){
  b.addEventListener('mousedown',function(e){e.preventDefault()});
  b.addEventListener('touchstart',function(e){e.preventDefault();b.click()},{passive:false});
  b.addEventListener('click',function(){if(!restore())return toast('Tap into a text box first');var c=b.dataset.cmd,v=b.dataset.v||null;
    if(c==='hilite'){document.execCommand('styleWithCSS',false,true);document.execCommand('hiliteColor',false,'#fff3a3');document.execCommand('styleWithCSS',false,false)}
    else document.execCommand(c,false,v);
    lastRich.dispatchEvent(new Event('input',{bubbles:true}));fmtState()});
});
$('#fmtBlock').addEventListener('change',function(e){if(!restore())return;document.execCommand('formatBlock',false,e.target.value);e.target.value='';lastRich.dispatchEvent(new Event('input',{bubbles:true}))});
$('#fmtSize').addEventListener('change',function(e){if(!restore())return;document.execCommand('fontSize',false,e.target.value);e.target.value='';lastRich.dispatchEvent(new Event('input',{bubbles:true}))});
$('#fmtColor').addEventListener('change',function(e){if(!restore())return;document.execCommand('foreColor',false,e.target.value);e.target.value='';lastRich.dispatchEvent(new Event('input',{bubbles:true}))});

/* ---------- prefs ---------- */
function applyPrefs(){document.body.classList.toggle('serif',prefs.font==='serif');document.body.classList.toggle('compact',prefs.density==='compact');
  $$('[data-pref]').forEach(function(b){b.classList.toggle('primary',prefs[b.dataset.pref]===b.dataset.v)})}
$$('[data-pref]').forEach(function(b){b.addEventListener('click',function(){prefs[b.dataset.pref]=b.dataset.v;lsSet('prefs',JSON.stringify(prefs));applyPrefs()})});

/* ---------- file dialog ---------- */
function openDlg(id){var d=$(id);if(d.showModal)d.showModal();else d.setAttribute('open','')}
function closeDlg(d){if(d.close)d.close();else d.removeAttribute('open')}
$$('[data-close]').forEach(function(b){b.addEventListener('click',function(){closeDlg(b.closest('dialog'))})});
function updateBackupNote(){var e=$('#backupNote');if(!e)return;var t=+(lsGet('lastExport')||0);
  e.textContent=t?('Last file backup: '+new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})):'No file backup yet on this device. Save one so a browser cleanup can never take your work.'}
function markExported(){lsSet('lastExport',String(Date.now()));updateBackupNote()}
function sanitizeWs(st){(st.sections||[]).forEach(function(s){if(s.html!=null)s.html=sanitize(s.html);if(s.left!=null)s.left=sanitize(s.left);if(s.right!=null)s.right=sanitize(s.right);if(s.groups)s.groups.forEach(function(g){g.rows.forEach(function(r){r.html=sanitize(r.html)})})});return st}
function renderWsList(){saveNow();updateBackupNote();var ix=index();$('#wslist').innerHTML=ix.map(function(x){return '<li class="'+(x.id===S.id?'cur':'')+'"><span class="nm">'+esc(x.name)+'<br><small>'+new Date(x.updated).toLocaleString()+'</small></span>'+(x.id===S.id?'<small>Open</small>':'<button class="btn small" data-ws-open="'+x.id+'">Open</button>')+'<button class="btn small ghost danger" data-ws-del="'+x.id+'">Delete</button></li>'}).join('')}
$('#btnFile').addEventListener('click',function(){renderWsList();openDlg('#dlgFile')});
$('#wslist').addEventListener('click',function(e){var o=e.target.dataset.wsOpen,d=e.target.dataset.wsDel;
  if(o){var w=loadWs(o);if(w){S=w;saveNow();render();updateBrand();closeDlg($('#dlgFile'))}}
  if(d){if(!confirm('Delete this worksheet from this device?'))return;try{localStorage.removeItem(LS+'ws.'+d)}catch(x){}lsSet('index',JSON.stringify(index().filter(function(x){return x.id!==d})));
    if(d===S.id){var ix=index();S=ix.length?loadWs(ix[0].id):newWorksheet();saveNow();render();updateBrand()}renderWsList()}});
$('#btnNew').addEventListener('click',function(){saveNow();S=newWorksheet();saveNow();curTab='summary';render();updateBrand();closeDlg($('#dlgFile'));toast('New worksheet')});
$('#btnDup').addEventListener('click',function(){saveNow();var c=clone(S);c.id=uid();var a=c.header.filter(function(h){return /account/i.test(h.k)})[0];if(a)a.v=(a.v||'Untitled')+' (copy)';S=c;saveNow();render();updateBrand();closeDlg($('#dlgFile'));toast('Duplicated')});
$('#btnExample').addEventListener('click',function(){loadExample()});
function loadExample(){
  var ex=newWorksheet();
  ex.header[0].v='Sample Retail Co.';ex.header[1].v='REF-000123';ex.header[2].v='Sample Agency';
  ex.header[3].v='01/01/2027 to 01/01/2028';ex.header[4].v='J. Smith';ex.header[5].v='15M lead';
  ex.header[6].v='5411 Grocery stores';ex.header[7].v='W. Graham';
  ex.sections[0].html='<h2>Overview</h2><p>The insured operates a regional chain of retail stores with distribution centers and a private fleet.</p>';
  ex.sections[1].groups[0].rows[2].html='<p>2 claims, $45,000 incurred. <b>Closed.</b></p>';
  ex.sections[2].html='<ul><li>Maintain attachment</li><li>Review ILF against guide</li></ul>';
  ex.rerate.primary=100000;ex.rerate.autoClasses[0].count=2;ex.rerate.autoClasses[0].rate=500;
  ex.sheets.auto.rows[1].cells[ex.sheets.auto.cols[3].id]='Light';
  saveNow();S=ex;saveNow();curTab='summary';render();updateBrand();closeDlg($('#dlgFile'));toast('Loaded example data');
}
$('#btnSaveJson').addEventListener('click',function(){saveNow();var b=new Blob([JSON.stringify(S,null,1)],{type:'application/json'});deliver(b,fileBase()+'.json',$('#jsonOut'));markExported()});
$('#btnSaveAll').addEventListener('click',function(){
  saveNow();
  var all=index().map(function(x){return loadWs(x.id)}).filter(Boolean);
  if(!all.length){alert('No worksheets on this device yet.');return}
  var d=new Date(),ds=d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());
  var bundle={bundle:1,created:Date.now(),count:all.length,worksheets:all};
  deliver(new Blob([JSON.stringify(bundle,null,1)],{type:'application/json'}),'risk-summary-all-worksheets-'+ds+'.json',$('#jsonOut'));
  markExported();
});
function importBundle(b){
  var ws=(b.worksheets||[]).map(function(x){try{return migrate(sanitizeWs(x))}catch(e){return null}}).filter(Boolean);
  if(!ws.length)throw 0;
  var ix=index(),dups=ws.filter(function(w){return ix.some(function(x){return x.id===w.id})});
  var asNew=false;
  if(dups.length&&!confirm(dups.length+' of '+ws.length+' worksheets are already on this device. OK replaces them on this device. Cancel imports everything as new copies.'))asNew=true;
  var n=0;
  ws.forEach(function(w){
    if(asNew&&ix.some(function(x){return x.id===w.id}))w.id=uid();
    lsSet('ws.'+w.id,JSON.stringify(w));
    ix=ix.filter(function(x){return x.id!==w.id});
    ix.unshift({id:w.id,name:wsName(w),updated:w.updated||Date.now()});
    n++;
  });
  lsSet('index',JSON.stringify(ix));
  S=loadWs(ws[0].id)||S;curTab='summary';saveNow();render();updateBrand();closeDlg($('#dlgFile'));
  toast('Imported '+n+' worksheet'+(n>1?'s':''));
}
$('#btnLoadJson').addEventListener('click',function(){$('#fileIn').click()});
function adoptWsFile(st){
  if(!st||!st.sections||!st.rerate)throw 0;
  st=migrate(sanitizeWs(st));
  if(index().some(function(x){return x.id===st.id})&&!confirm('A worksheet with this id is already on this device. Replace it? Cancel loads it as a new copy.'))st.id=uid();
  saveNow();S=st;saveNow();render();updateBrand();closeDlg($('#dlgFile'));toast('Loaded '+wsName(S))
}
$('#fileIn').addEventListener('change',function(e){var f=e.target.files[0];if(!f)return;var rd=new FileReader();rd.onload=function(){try{var st=JSON.parse(rd.result);
  if(st&&st.bundle&&st.worksheets){importBundle(st);return}
  adoptWsFile(st)}catch(x){alert('That file is not a risk summary JSON file.')}};rd.readAsText(f);e.target.value=''});
function fileBase(){return ('risk-summary-'+wsName(S)).replace(/[^\w\-]+/g,'-').replace(/-+/g,'-').replace(/-$/,'').toLowerCase()}

/* ---------- folder save / open (File System Access API) ---------- */
var folderFiles=[];
async function saveToFolder(){
  var b=new Blob([JSON.stringify(S,null,1)],{type:'application/json'});
  var name=fileBase()+'.json';
  if(window.showDirectoryPicker){
    try{
      var dir=await window.showDirectoryPicker();
      // Save into the folder you pick; create a "Risk Summaries" subfolder if you like.
      var h=await dir.getFileHandle(name,{create:true});
      var w=await h.createWritable();await w.write(b);await w.close();
      markExported();toast('Saved to your folder');return true;
    }catch(e){if(e&&e.name==='AbortError')return false;}
  }
  deliver(b,name,$('#jsonOut'));markExported();return true;
}
async function openFromFolder(){
  if(!window.showDirectoryPicker){alert('This browser cannot open a folder picker. Use the Open-a-saved-file button instead.');return false;}
  try{
    var dir=await window.showDirectoryPicker();
    folderFiles=[];
    for await (var e of dir.values()){
      if(e.isFile&&/\.json$/i.test(e.name)){
        try{var f=await e.getFile();var st=JSON.parse(await f.text());folderFiles.push({name:e.name,st:st})}catch(x){}
      }
    }
  }catch(e){if(e&&e.name==='AbortError')return false;alert('Could not open that folder.');return false;}
  var w=$('#folderPickWrap');
  if(!folderFiles.length){w.classList.add('hide');toast('No risk-summary JSON files in that folder');return false;}
  var sel=$('#folderPick');
  sel.innerHTML=folderFiles.map(function(x){var o=document.createElement('option');o.value=x.name;o.textContent=x.name;return o}).join('');
  w.classList.remove('hide');sel.focus();
  return true;
}
async function loadFolderFile(name){
  var f=folderFiles.filter(function(x){return x.name===name})[0];if(!f)return;
  try{
    var st=f.st;
    if(st&&st.bundle&&Array.isArray(st.worksheets)){importBundle(st);return}
    adoptWsFile(st);
  }catch(x){}
}
$('#btnSaveFolder').addEventListener('click',function(){saveToFolder()});
$('#btnOpenFolder').addEventListener('click',async function(){await openFromFolder()});
$('#btnFolderLoad').addEventListener('click',function(){var n=$('#folderPick').value;if(n)loadFolderFile(n)});
/* ---------- delivery ---------- */
function deliver(blob,name,box){
  var url=URL.createObjectURL(blob);var file=null;try{file=new File([blob],name,{type:blob.type})}catch(e){}
  var canShare=!!(file&&navigator.canShare&&navigator.canShare({files:[file]}));
  box.innerHTML='<div class="row">'+(canShare?'<button class="btn primary" data-share>Share or save to Files</button>':'')+'<a class="btn'+(canShare?'':' primary')+'" href="'+url+'" download="'+esc(name)+'">Download '+(/\.pdf$/.test(name)?'PDF':'file')+'</a><a class="btn" href="'+url+'" target="_blank" rel="noopener">Open</a></div>';
  var sb=box.querySelector('[data-share]');if(sb)sb.addEventListener('click',function(){navigator.share({files:[file],title:name}).catch(function(){})});
  box.classList.remove('hide');
}
window.__rsDeliver=deliver;

function toast(t){var e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(e._t);e._t=setTimeout(function(){e.classList.remove('on')},2200)}

/* ---------- boot ---------- */
try{var p=JSON.parse(lsGet('prefs')||'null');if(p)prefs=p}catch(e){}
applyPrefs();
var lt=lsGet('lasttab');if(lt&&TABS.some(function(t){return t[0]===lt}))curTab=lt;
var cur=lsGet('current');S=(cur&&loadWs(cur))||newWorksheet();
saveNow();updateBrand();render();
window.RS={get tab(){return curTab},get state(){return S},set state(v){S=migrate(v);saveNow();render();updateBrand()},calc:calc,render:render,setTab:function(t){curTab=t;render()},sanitize:sanitize,money:money,pct:pct,prefs:function(){return prefs},SHEETS:SHEETS,TABS:TABS,esc:esc,findById:findById,toast:toast,openDlg:openDlg,closeDlg:closeDlg,fileBase:fileBase,wsName:wsName,deliver:deliver};
})();
