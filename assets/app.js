/* ================= A股每日工作台 · Antigravity 分片省流完整版 ================= */
(function(){
'use strict';

var SEED = { phaseMatrix: [], macroMonthly: [], marketDaily: [], stockGroups: [], stocks: [], trades: [], panoramaSeed: null, meta: {}, macroV2: null, macroV4: null };
var DB = { macro: {}, market: {}, stocks: [], pano: {}, focusStock: '', meta: {} };
var MV3 = {};
var V2DATA = {};
var BIZMAP = {};
var MV3ACCD = [], MV3ACCPX = {}, MV3ACCNAME = {};
var BUILD = '2026-12-11 Antigravity Sharded';
var DB_KEY = 'ashare_workbench_sharded_v2';
window.__MANIFEST = null;
var __SLIM_HISTORY = {};
var __STOCKS_META_RAW = null;
var __loadedState = { macro: false, stocksMeta: false, marketBase: false, panoSeed: false };
function mergeSeedStocks(list){ return Array.isArray(list) ? list : []; }
/* ---------- 基础工具 ---------- */
var $=function(s){return document.querySelector(s)};
var $$=function(s){return Array.prototype.slice.call(document.querySelectorAll(s))};
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function isNum(v){return typeof v==='number'&&isFinite(v)}
function fmt(v){if(v===''||v==null)return '';if(typeof v==='number')return (Math.round(v*10000)/10000);return v}
function pct(v){if(!isNum(v))return '';return (v>0?'+':'')+Number(v.toFixed(2))+'%'}
function cls(v){if(!isNum(v))return '';return v>0?'up':(v<0?'down':'')}
function todayStr(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function monthStr(){return todayStr().slice(0,7)}
function addDays(s,n){var d=new Date(s+'T00:00:00');d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function addMonth(s,n){var d=new Date(s+'-01T00:00:00');d.setMonth(d.getMonth()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')}
function toast(m){var t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(t._t);t._t=setTimeout(function(){t.classList.remove('on')},2000)}
function num(v){var n=parseFloat(v);return isFinite(n)?n:''}

/* ---------- 数据层 ---------- */
var saveTimer=null;
function save(silent){
  if(window.CloudAdapter && typeof window.CloudAdapter.isReadOnlyCloud === 'function' && window.CloudAdapter.isReadOnlyCloud()){
    return;
  }
  clearTimeout(saveTimer);
  saveTimer=setTimeout(function(){
    try{
      var _lsAt=new Date().toISOString().replace(/\.\d+$/,'').replace('T',' ').slice(0,19);
      try{localStorage.setItem('ashare_local_edit_at',_lsAt)}catch(e){}
      localStorage.setItem(DB_KEY,JSON.stringify({__v:1,__savedAt:_lsAt,macro:DB.macro,market:DB.market,stocks:DB.stocks,pano:{},meta:DB.meta}));
      if(!(typeof WBFS!=='undefined'&&WBFS.hasHandle&&WBFS.hasHandle()))$('#stxt').textContent='已保存（本机） '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
      $('#sdot').className='dot';
    }catch(e){
      $('#stxt').textContent='存储空间不足，请导出备份';$('#sdot').className='dot warn';
    }
    if(!silent)toast('已保存到本地');
  },260);
}

/* ---------- 全景图 IndexedDB ---------- */
var idb=null;
function openIDB(){
  return new Promise(function(res){
    try{
      var r=indexedDB.open('ashare_wb_pano',1);
      r.onupgradeneeded=function(e){if(!e.target.result.objectStoreNames.contains('img'))e.target.result.createObjectStore('img')};
      r.onsuccess=function(e){idb=e.target.result;res()};
      r.onerror=function(){res()};
    }catch(e){res()}
  });
}
function idbPut(k,v){return new Promise(function(res){if(!idb)return res();var t=idb.transaction('img','readwrite');t.objectStore('img').put(v,k);t.oncomplete=res;t.onerror=res})}
function idbGet(k){return new Promise(function(res){if(!idb)return res(null);var t=idb.transaction('img','readonly');var q=t.objectStore('img').get(k);q.onsuccess=function(){res(q.result||null)};q.onerror=function(){res(null)}})}
function idbAll(){return new Promise(function(res){if(!idb)return res({});var out={};var t=idb.transaction('img','readonly');var s=t.objectStore('img');var q=s.openCursor();q.onsuccess=function(e){var c=e.target.result;if(c){out[c.key]=c.value;c.continue()}else res(out)};q.onerror=function(){res(out)}})}
openIDB();

var SEED_IMG=(SEED.panoramaSeed&&SEED.panoramaSeed.images)||{};
var SEED_IMG_DATE=(SEED.panoramaSeed&&SEED.panoramaSeed.date)||'';

/* ---------- 字段 Schema ---------- */
var PHASES=['过热','下行','衰退','复苏'];
var INTRADAY=['高开高走','高开低走','V形反转','冲高回落','低开低走','低开高走','横盘震荡','宽幅震荡','单边上涨','单边下跌','尾盘跳水','泥沙俱下'];
(function(){ // 补入体检表出现过的历史走势，保证历史原值可显示
  var extra={};Object.keys(DB.market).forEach(function(d){var v=DB.market[d].szIntraday;if(v&&INTRADAY.indexOf(v)<0)extra[v]=1});
  Object.keys(extra).sort().forEach(function(v){INTRADAY.push(v)});
})();
var DIST_BANDS=['0–2.5%','2.5–5%','5–7.5%','7.5–10%','≥10%'];

var MACRO_GROUPS=[
 {no:'1.1',t:'宏观面',cards:[
   ['pmi','PMI','%'],['m1','M1 增速','%'],['cpi','CPI','%'],['ppi','PPI','%'],
   ['socialFin','社融规模','万亿'],['cci','消费者信心指数','']]},
 {no:'1.2',t:'估值面',cards:[
   ['mvGdp','市值 / GDP 比值','%'],['pbPct','PB 百分位','%'],['pePct','PE 百分位','%'],
   ['gdpBase','最新全年 GDP','万亿'],['totalMv','A股总市值','万亿'],['mvGdpAuto','自动测算比值','%','ro']]},
 {no:'1.3',t:'资金面',cards:[
   ['newAccounts','散户开户数','万户'],['fundIssue','基金发行金额','亿'],
   ['avgTurnover','全A日均成交量','亿'],['margin','融资余额','亿']]},
 {no:'1.4',t:'政策面',cards:[
   ['fiscal','财政总基调',''],['lpr5','五年期 LPR','%'],['fedRate','美联储利率','']],news:true},
 {no:'1.5',t:'市场表现',cards:[
   ['concept','当月最强概念板块',''],['catalyst','催化原因',''],['sectorGain','板块涨幅','%'],
   ['leader','龙头股',''],['leaderGain','龙头涨幅','%']],top3:true}
];

var MARKET_GROUPS=[
 {no:'2.1',t:'整体 / 择时',idx:true,judge:true,cards:[
   ['phase','大势阶段',''],['shChg','上证涨跌幅','%'],['szChg','深证涨跌幅','%'],
   ['starChg','科创涨跌幅','%'],['gemChg','创业板涨跌幅','%'],
   ['szIntraday','深证日内走势',''],['szDailyK','深证日K','']]},
 {no:'2.2',t:'账户情况',account:true},
 {no:'2.3',t:'资金情况',cards:[
   ['turnover','全A成交额','亿'],['margin','融资余额','亿'],['bigInflow','大资金流入金额','亿']]},
 {no:'2.4',t:'涨跌情况',cards:[
   ['upCount','上涨家数','家'],['downCount','下跌家数','家'],
   ['limitUp','涨停个股数','只'],['limitDown','跌停个股数','只'],
   ['upRatio','上涨比例','%','ro'],['style','市场风格','']],dist:true},
 {no:'2.5',t:'板块情况',tables:true},
 {no:'2.6',t:'全景图 · 大盘云图',pano:true}
];

/* 个股：以体检表列为准 + 补充用户新增维度 */
var STOCK_META={};
(SEED.stockGroups||[]).forEach(function(g){
  g.cols.forEach(function(c,i){STOCK_META[c]={label:g.labels[i]||c,group:g.name}});
});
var EXTRA={
 '3.1 基本信息':[['X_biz','主营业务','']],
 '3.2 行业分析':[['X_stage','行业发展阶段',''],['X_industry','所属行业','']],
 '3.3 上下游分析':[['X_chain','产业链链主 / 利润分配','']],
 '3.4 业务情况':[['X_moatType','护城河类型','']],
 '3.5 股权/实控人':[['X_top5','TOP5 大股东及持股比例',''],['X_unlock','解禁情况','']],
 '3.6 财务健康':[['X_expense','四费（绝对值 / 费率）','']],
 '3.7 估值':[['X_overval','评估是否高估','']],
 '3.8 资金面':[['X_vol60','近60日平均成交额','亿'],['X_volHi','近60日最高成交额','亿'],['X_volLo','近60日最低成交额','亿'],['X_amp20','近20日振幅（标准差）','%'],['X_turn20','近20日平均换手率','%'],['X_chg20','近20日涨跌幅','%']],
 '3.9 结论':[['X_stop','止损点','']],
 '3.10 芒格校验':[]
};
var MUNGER_Q=[
 '当前分析是否理性？','当前股票买入是否是最优解？','安全边际怎么样？','购买的期望是什么？赔率如何？',
 '这个股票是能力圈范围内的股票吗？有没有同类成功经验？','护城河是否有马太效应？',
 '客户和员工怎么看待这个企业，是否值得人尊重？','社会大趋势下，这只股票前景如何？',
 '是否可能有心理误判（损失厌恶 / 喜欢 / 憎恨 / 嫉妒 / 过度乐观等）','是否着急？','是价格公道的伟大企业吗？'
];
var FIN5_ROWS=['营业收入','营收增速','毛利率','净利润','扣非净利','经营性现金流','ROE','负债率','存货','总资产'];

/* ---------- 状态 ---------- */
var UI={view:'market',macro:null,market:null,stock:0,macroQ:'',marketQ:'',stockQ:'',candOpen:false};

/* ---------- 组件 ---------- */
function card(no,t,note,body,extra){
  return '<div class="card"><div class="card-h"><span class="cno">'+no+'</span><span class="ct">'+esc(t)+'</span>'+
    (note?'<span class="ch-note">'+esc(note)+'</span>':'')+'<span class="sp"></span>'+(extra||'')+'</div>'+
    '<div class="card-b'+(no==='2.5'?' tight':'')+'">'+body+'</div></div>';
}
function fld(k,l,u,v,o){
  o=o||{};
  var ro=o.ro?' readonly':'';
  var val=o.sel?null:v;
  var inp;
  if(o.sel){
    var opts=o.sel.map(function(s){return '<option value="'+esc(s)+'"'+(String(v)===String(s)?' selected':'')+'>'+esc(s)+'</option>'}).join('');
    if(v&&o.sel.indexOf(v)<0)opts='<option value="'+esc(v)+'" selected>'+esc(v)+'（历史值）</option>'+opts;
    inp='<select data-k="'+k+'" data-scope="'+(o.scope||'')+'">'+opts+'</select>';
  }else if(o.area){
    inp='<textarea data-k="'+k+'" data-scope="'+(o.scope||'')+'"'+ro+' rows="'+(o.rows||3)+'" placeholder="'+esc(o.ph||'')+'">'+esc(v)+'</textarea>';
  }else{
    inp='<input class="'+(o.ro?'':'num ')+'" type="text" data-k="'+k+'" data-scope="'+(o.scope||'')+'"'+ro+' value="'+esc(fmt(val))+'" placeholder="'+esc(o.ph||'—')+'">';
  }
  return '<div class="f'+(o.wide?' wide':'')+(o.span2?' span2':'')+'"><div class="lb" title="'+esc(l)+'">'+esc(l)+(u?'<span class="u">'+esc(u)+'</span>':'')+'</div>'+inp+
    (o.hint?'<div class="hint">'+esc(o.hint)+'</div>':'')+'</div>';
}
function fieldsHtml(cards,rec,scope){
  return '<div class="fields">'+cards.map(function(c){
    var o={scope:scope};if(c[3]==='ro')o.ro=true;
    if(c[0]==='phase')o.sel=PHASES;
    if(c[0]==='szIntraday')o.sel=INTRADAY;
    if(c[0]==='szDailyK')o.sel=['下跌','上涨','横盘震荡','回调企稳','V型反弹','企稳上攻','强势上涨','小幅上涨','弱反弹','反包','上涨乏力'];
    return fld(c[0],c[1],c[2],rec[c[0]]==null?'':rec[c[0]],o);
  }).join('')+'</div>';
}
function judgeHtml(rec,scope){
  var m=SEED.phaseMatrix||[];
  function match(e,l,v){for(var i=0;i<m.length;i++)if(m[i].economy===e&&m[i].liquidity===l&&m[i].valuation===v)return m[i];return null}
  var curE=rec._je||'',curL=rec._jl||'',curV=rec._jv||'';
  var hit=curE&&curL&&curV?match(curE,curL,curV):null;
  return '<div class="judge"><div class="judge-h"><span class="ic">◈</span><b>大势判断器</b>'+
    '<span>依据体检表「大势」四阶段矩阵：经济情况 × 流动性 × 估值</span></div>'+
    '<div class="judge-row">'+
      fld('_je','经济情况','',curE,{scope:scope,sel:['强劲','低迷']})+
      fld('_jl','流动性','',curL,{scope:scope,sel:['强','弱']})+
      fld('_jv','估值','',curV,{scope:scope,sel:['上行','下行']})+
      '<div class="judge-out"><div class="l">综合判断</div><div class="v" id="judgeV">'+(hit?esc(hit.phase):'—')+'</div>'+
      '<div class="s" id="judgeS">'+(hit?esc(hit.cycle)+'周期 · <em>'+esc(hit.strategy)+'</em>':'选择三项后自动给出')+'</div></div>'+
    '</div></div>';
}
function idxHtml(rec){
  var arr=[['shChg','上证指数'],['szChg','深证成指'],['starChg','科创'],['gemChg','创业板']];
  return '<div class="idxrow">'+arr.map(function(a){
    var v=rec[a[0]],c=cls(v),w=isNum(v)?Math.min(Math.abs(v)*10,100):0;
    return '<div class="idx"><div class="n">'+a[1]+'</div><div class="v '+(typeof v==='number'?c:'')+'">'+(isNum(v)?pct(v):'<span style="color:var(--faint);font-size:14px">待录入</span>')+'</div>'+
      '<div class="bar" style="width:'+w+'%;background:'+(v>0?'var(--up)':'var(--down)')+'"></div></div>';
  }).join('')+'</div>';
}
function sparkHtml(){
  var ds=Object.keys(DB.market).sort();
  if(ds.length<2)return '';
  var vals=ds.map(function(d){return num(DB.market[d].netAsset)}).filter(function(v){return v!==''});
  if(vals.length<2)return '';
  var pts=ds.map(function(d){return DB.market[d].netAsset});
  var mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals),rg=(mx-mn)||1;
  var W=600,H=52;
  var poly=pts.map(function(v,i){
    var x=(i/(pts.length-1))*W;
    var vv=num(v);if(vv==='')vv=mn;
    var y=H-6-((vv-mn)/rg)*(H-14);
    return x.toFixed(1)+','+y.toFixed(1);
  }).join(' ');
  return '<div class="card full" style="margin-bottom:15px"><div class="card-h"><span class="cno">◔</span><span class="ct">净资产曲线</span>'+
    '<span class="ch-note">'+ds.length+' 个交易日存档 · 单位 万元</span></div><div class="card-b tight">'+
    '<svg class="spark" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none"><polyline points="'+poly+'" fill="none" stroke="#1f4e46" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>'+
    '<div class="spark-legend"><span>'+ds[0]+'</span><span>低 '+Number(mn.toFixed(1))+' → 高 '+Number(mx.toFixed(1))+'</span><span>'+ds[ds.length-1]+'</span></div>'+
    '</div></div>';
}

/* ---------- 表格组件 ---------- */
function tblHtml(name,cols,rows,opt){
  opt=opt||{};
  var h='<div class="tbl-wrap"><table data-tbl="'+name+'"><thead><tr>';
  cols.forEach(function(c){h+='<th>'+esc(c[1])+'</th>'});
  h+='<th style="width:30px"></th></tr></thead><tbody>';
  (rows||[]).forEach(function(r,i){
    h+='<tr data-i="'+i+'">';
    cols.forEach(function(c){
      var v=r[c[0]]==null?'':r[c[0]];
      if(c[2]==='sel'){
        var op=(c[3]||[]).map(function(s){return '<option'+(String(v)===String(s)?' selected':'')+'>'+esc(s)+'</option>'}).join('');
        h+='<td><select data-c="'+c[0]+'">'+op+'</select></td>';
      }else{
        h+='<td><input class="'+(c[2]==='n'?'num':'')+'" data-c="'+c[0]+'" value="'+esc(fmt(v))+'" placeholder="—"></td>';
      }
    });
    h+='<td><button class="del" data-del="1" title="删除">×</button></td></tr>';
  });
  h+='</tbody></table></div><button class="tadd" data-add="'+name+'">+ 添加一行</button>'+
     (opt.note?'<div class="tbl-note">'+esc(opt.note)+'</div>':'');
  return h;
}
var TBL_COLS={
 limitUpList:[['code','股票代码',''],['name','股票名称',''],['chg','涨跌幅','n'],['time','涨停时间',''],['amount','成交额','n'],['concept','涉及概念','']],
 limitDownList:[['code','股票代码',''],['name','股票名称',''],['chg','涨跌幅','n'],['time','跌停时间',''],['amount','成交额','n'],['concept','涉及概念','']],
 inflowTop5:[['name','行业板块',''],['amount','净流入金额','n']],
 outflowTop5:[['name','行业板块',''],['amount','净流出金额','n']],
 inflowStock:[['code','股票代码',''],['name','股票名称',''],['amount','净流入','n'],['chg','涨跌幅','n']],
 outflowStock:[['code','股票代码',''],['name','股票名称',''],['amount','净流出','n'],['chg','涨跌幅','n']],
 ops:[['type','操作','sel',['开仓','清仓','加仓','减仓','做T']],['name','标的',''],['amount','金额（万元）','n']],
 news:[['date','日期',''],['title','标题 / 报道',''],['src','来源',''],['url','链接',''],['note','要点','']],
 top3:[['code','股票代码',''],['name','股票名称',''],['chg','当月涨幅','n'],['concept','核心概念','']]
};
function blankRow(name){var o={};TBL_COLS[name].forEach(function(c){o[c[0]]=''});return o}

/* ---------- 涨跌分布 ---------- */
function distHtml(rec){
  var d=rec.dist||[];
  var max=1;
  for(var i=0;i<5;i++){var u=num((d[i]||{}).up)||0,n=num((d[i]||{}).down)||0;max=Math.max(max,u,n)}
  return '<div style="margin-top:14px"><div style="font-size:11.5px;color:var(--muted);margin-bottom:9px">涨跌分布 <span style="color:var(--faint)">· 按涨跌幅分档统计家数（红涨 / 绿跌）</span></div>'+
   '<div class="dist">'+DIST_BANDS.map(function(b,i){
     var u=num((d[i]||{}).up)||0,n=num((d[i]||{}).down)||0;
     return '<div class="dist-row"><div class="dl">'+b+'</div>'+
      '<div class="dist-bar"><i style="width:'+(u/max*100).toFixed(1)+'%;background:var(--up)"></i></div>'+
      '<div class="dist-bar"><i style="width:'+(n/max*100).toFixed(1)+'%;background:var(--down)"></i></div>'+
      '</div>';
   }).join('')+'</div>'+
   '<div class="tbl-wrap" style="margin-top:12px"><table data-tbl="dist"><thead><tr><th>区间</th><th>上涨家数</th><th>下跌家数</th></tr></thead><tbody>'+
   DIST_BANDS.map(function(b,i){var r=d[i]||{};return '<tr data-i="'+i+'"><td>'+b+'</td><td><input class="num" data-c="up" value="'+esc(r.up||'')+'"></td><td><input class="num" data-c="down" value="'+esc(r.down||'')+'"></td></tr>'}).join('')+
   '</tbody></table></div></div>';
}

/* ---------- 全景图 ---------- */
function panoHtml(date,rec){
  var p=DB.pano[date]||{};
  function slot(k,t,cap){
    var src=(p[k]||(date===SEED_IMG_DATE?SEED_IMG[k]:''))||'';
    return '<div class="pano"><div class="pano-h"><span>'+esc(t)+'</span><span class="sp"></span>'+
      '<button data-up="'+k+'">上传 / 替换</button>'+(src?'<button data-rm="'+k+'">移除</button>':'')+'</div>'+
      '<div class="pano-img" data-slot="'+k+'">'+(src?'<img src="'+src+'" alt="'+esc(t)+'"><div class="ov">点击查看大图</div>':'<div class="ph"><b>暂无截图</b>点击或拖入同花顺大盘云图<br>支持 Ctrl+V 粘贴</div>')+'</div>'+
      '<div class="pano-f"><span>'+esc(cap)+'</span><span>'+(src?'已归档':'待上传')+'</span></div></div>';
  }
  return '<div class="fields c2" style="margin-bottom:14px">'+
    fld('mainNet','A股主力净额','亿',rec.mainNet==null?'':rec.mainNet,{scope:'pano:'+date})+
    fld('avgChg','A股涨跌幅（面积按成交量）','%',rec.avgChg==null?'':rec.avgChg,{scope:'pano:'+date})+'</div>'+
    '<div class="pano-grid">'+slot('chg','涨跌幅云图','同花顺大盘云图 · 涨跌幅视图')+slot('flow','主力净额云图','同花顺大盘云图 · 主力净额视图')+'</div>'+
    '<div class="tbl-note" style="margin-top:10px">每天保存两张云图，左侧「每日存档」可翻阅本年任意一天。图片保存在本机浏览器，导出备份时可选择一并导出。</div>';
}

/* ---------- 侧栏 ---------- */
function sideItem(label,right,on,key,val){
  return '<button class="sitem'+(on?' on':'')+'" data-key="'+esc(key)+'" data-val="'+esc(val)+'">'+
    '<span class="l">'+label+'</span><span class="r '+(cls(right)||'')+'">'+esc(fmt(right)||'')+'</span></button>';
}
function renderMacroSide(){
  var ms=Object.keys(DB.macro).sort().reverse(),lastGrp='';
  var q=UI.macroQ.toLowerCase();
  var h='';
  ms.forEach(function(m){
    var r=DB.macro[m];
    var hay=(m+' '+(r.concept||'')+' '+(r.catalyst||'')+' '+(r.leader||'')).toLowerCase();
    if(q&&hay.indexOf(q)<0)return;
    h+=sideItem('<b>'+esc(m)+'</b>'+esc(r.concept||'月度跟踪'),r.sectorGain||'',UI.macro===m,'m',m);
  });
  if(!h)h='<div class="empty" style="padding:14px">无匹配月份</div>';
  $('#macroList').innerHTML=h;
  $('#macroCnt').textContent=ms.length+' 期';$('#cntMacro').textContent=ms.length;
}
function renderMarketSide(){
  var ds=Object.keys(DB.market).sort().reverse(),lastGrp='',q=UI.marketQ.toLowerCase(),h='';
  ds.forEach(function(d){
    var r=DB.market[d];
    var hay=(d+' '+(r.szIntraday||'')+' '+(r.phase||'')+' '+(r.narrative||'')+' '+(r.hotThemes||'')).toLowerCase();
    if(q&&hay.indexOf(q)<0)return;
    var g=d.slice(0,7);
    var sv=isNum(r.szChg)?pct(r.szChg):'';
    var it=sideItem('<b>'+esc(d.slice(5))+'</b>'+esc(r.szIntraday||r.phase||''),sv,UI.market===d,'d',d);
    it=it.replace('class="r "','class="r '+cls(r.szChg)+'"');
    h+=it;
  });
  if(!h)h='<div class="empty" style="padding:14px">无匹配日期</div>';
  var ml=$('#marketList');if(ml)ml.innerHTML=h;
  var mc=$('#marketCnt');if(mc)mc.textContent=ds.length+' 天';
  var cm=$('#cntMarket');if(cm)cm.textContent=(window.__MANIFEST&&window.__MANIFEST.marketDates)?Math.max(ds.length,window.__MANIFEST.marketDates.length):ds.length;
}
function renderStockSide(){
  var q=UI.stockQ.toLowerCase(),h='',n=0;
  DB.stocks.forEach(function(s,i){
    var _f=s.fields||{}, _ov=(s.v2&&s.v2.overview)||(s._v2Summary&&s._v2Summary.overview)||{};
    var fields=[s.name, s.code, (_f.G||{}).value||'', (_f.I||{}).value||'', s.tag||'', _ov.ind1||'', _ov.concept||'', _ov.mainBiz||''];
    if(q&&!(window.__pyMatch?window.__pyMatch(fields,q):fields.join(' ').toLowerCase().indexOf(q)>=0))return;
    n++;
    var _pv=(_f.L||{}).value||(s.v2&&s.v2.overview?s.v2.overview.cap:'');
    h+=sideItem('<b>'+esc(s.code)+'</b>'+esc(s.name),_pv,UI.stock===i,'s',i);
  });
  if(!h)h='<div class="empty" style="padding:14px">无匹配个股</div>';
  $('#stockList').innerHTML=h;
  $('#stockCnt').textContent=DB.stocks.length+' 只';$('#cntStock').textContent=DB.stocks.length;
}

/* ---------- 宏观渲染 ---------- */
function renderMacro(){
  var m=UI.macro,r=DB.macro[m]||{};
  var _md1=$('#macroDate');if(_md1)_md1.value=m;
  var _mb1=$('#macroBadge');if(_mb1)_mb1.textContent=m;
  var h='';
  h+=card('1.0','四阶段参照矩阵','来自体检表「大势」sheet',
    '<div class="tbl-wrap"><table><thead><tr><th>市场大周期</th><th>经济情况</th><th>流动性</th><th>估值</th><th>时间周期</th><th>策略</th></tr></thead><tbody>'+
    (SEED.phaseMatrix||[]).map(function(x){return '<tr><td><b>'+esc(x.phase)+'</b></td><td>'+esc(x.economy)+'</td><td>'+esc(x.liquidity)+'</td><td>'+esc(x.valuation)+'</td><td>'+esc(x.cycle)+'</td><td>'+esc(x.strategy)+'</td></tr>'}).join('')+
    '</tbody></table></div><div class="tbl-note">大势阶段由经济情况、流动性、估值三维综合判断；市场数据页提供交互式判断器。</div>','<span class="tag">月度</span>');
  h+='<div class="grid" style="margin-top:15px">';
  MACRO_GROUPS.forEach(function(g){
    var b=fieldsHtml(g.cards,r,'m:'+m);
    if(g.news)b+='<div style="margin-top:14px"><div style="font-size:11.5px;color:var(--muted);margin-bottom:8px">中央 / 国务院关于股市、经济及重点产业的重要报道</div>'+tblHtml('news',TBL_COLS.news,r.news||[],{note:'可粘贴政策要闻标题、来源与链接；后续可接自动抓取。'})+'</div>';
    if(g.top3)b+='<div style="margin-top:14px"><div style="font-size:11.5px;color:var(--muted);margin-bottom:8px">当月涨幅个股 TOP3</div>'+tblHtml('top3',TBL_COLS.top3,r.top3||[])+'</div>';
    if(g.no==='1.2')b+='<div class="tbl-note" style="margin-top:10px">市值 / GDP 按「最新 1 年全年 GDP」计算；填入 GDP 与总市值后自动测算比值。</div>';
    h+=card(g.no,g.t,'',b);
  });
  h+='</div>';
  $('#macroBody').innerHTML=h;
  autoRatio();
}
function autoRatio(){
  var r=DB.macro[UI.macro];if(!r)return;
  var g=num(r.totalMv),d=num(r.gdpBase);
  var el=$('#macroBody [data-k="mvGdpAuto"]');
  if(el)el.value=(g!==''&&d!==''&&d!==0)?(Math.round(g/d*10000)/100)+'%':'';
}

/* ---------- 市场渲染 ---------- */
function renderMarket(){
  var d=UI.market,r=DB.market[d]||{};
  var _md=$('#marketDate');if(_md)_md.value=d;
  var _mb=$('#marketBadge');if(_mb)_mb.textContent=d;
  if(window.mktDpLabel)window.mktDpLabel();
  var h=sparkHtml();
  h+='<div class="grid">';
  MARKET_GROUPS.forEach(function(g){
    var b='',full=false;
    if(g.idx)b+=idxHtml(r)+'<div style="height:14px"></div>';
    if(g.judge)b+=judgeHtml(r,'d:'+d);
    if(g.cards)b+=fieldsHtml(g.cards,r,'d:'+d);
    if(g.dist)b+=distHtml(r);
    if(g.account){
      b+=fieldsHtml([['pnl','当日盈亏金额','万元'],['holdingAmt','收盘持仓金额','万元'],['netAsset','净资产','万元'],
        ['position','仓位（持仓 / 净资产）','%','ro'],['roe','净资产收益率（盈亏 / 净资产）','%','ro'],
        ['posDelta','加减仓净额','万元']],r,'d:'+d)+
        '<div style="margin-top:9px"><div class="tbl-t">当日操作明细</div>'+tblHtml('ops',TBL_COLS.ops,r.ops||[],{note:'操作类型：开仓 / 清仓 / 加仓 / 减仓 / 做T；金额单位万元。仓位与净资产收益率自动计算。'})+'</div>';
    }
    if(g.tables){
      var rt=r.rawText||{};
      var hasRaw=Object.keys(rt).some(function(k){return rt[k]!==''&&rt[k]!=null});
      if(hasRaw){
        var lbl={style:'市场风格',narrative:'叙事核心',hotThemes:'强势题材',weakThemes:'弱势题材',starStock:'最亮的仔（中军）',worstStock:'最黑的仔',gainTop5:'涨幅 TOP5 行业',crowding:'拥挤度',gjd:'GJD 动作',top5Turnover:'板块成交额'};
        b+='<div style="background:var(--goldbg);border:1px solid #ece0c4;border-radius:7px;padding:11px 13px;margin-bottom:15px">'+
          '<div style="font-size:11.5px;font-weight:650;color:var(--gold);margin-bottom:8px">体检表原始记录 · '+esc(d)+'（只读参考）</div>'+
          '<div class="fields c4">'+Object.keys(lbl).map(function(k){
            if(rt[k]===''||rt[k]==null)return '';
            return '<div class="f"><div class="lb">'+esc(lbl[k])+'</div><input readonly value="'+esc(rt[k])+'"></div>';
          }).join('')+'</div>'+
          '<div class="tbl-note" style="margin-top:7px">以上为体检表原文，下方结构化表格可继续补充当日明细。</div></div>';
      }
      function tblock(title,name){return '<div><div class="tbl-t">'+title+'</div>'+tblHtml(name,TBL_COLS[name],r[name]||[])+'</div>';}
      b+='<div class="tbl-grid">'+
        tblock('净流入 TOP5 行业板块（金额从高到低）','inflowTop5')+
        tblock('净流出 TOP5 行业板块','outflowTop5')+
        tblock('涨停个股清单','limitUpList')+
        tblock('跌停个股清单','limitDownList')+
        tblock('净流入个股 TOP10','inflowStock')+
        tblock('净流出个股 TOP10','outflowStock')+
        '</div>';
      full=true;
    }
    if(g.pano){b+=panoHtml(d,r);full=true}
    h+=card(g.no,g.t,g.no==='2.2'?'如不跟踪账户可留空':'',b,'<span class="tag">'+(g.no==='2.6'?'每日归档':'日度')+'</span>').replace('class="card"','class="card'+(full?' full':'')+'"');
  });
  h+='</div>';
  $('#marketBody').innerHTML=h;
  autoAccount();
  loadPano(d);
}
function autoAccount(){
  var r=DB.market[UI.market];if(!r)return;
  var hold=num(r.holdingAmt),net=num(r.netAsset),pnl=num(r.pnl);
  var a=$('#marketBody [data-k="position"]'),b=$('#marketBody [data-k="roe"]');
  if(a)a.value=(hold!==''&&net!==''&&net!==0)?(Math.round(hold/net*10000)/100)+'%':'';
  if(b)b.value=(pnl!==''&&net!==''&&net!==0)?(Math.round(pnl/net*10000)/100)+'%':'';
  var u=num(r.upCount),dn=num(r.downCount);
  var c=$('#marketBody [data-k="upRatio"]');
  if(c)c.value=(u!==''&&dn!==''&&(u+dn)>0)?(Math.round(u/(u+dn)*10000)/100)+'%':'';
}
async function loadPano(date){
  var p=DB.pano[date]||{};
  ['chg','flow'].forEach(async function(k){
    var slot=$('#marketBody [data-slot="'+k+'"]');if(!slot)return;
    if(p[k]||(date===SEED_IMG_DATE&&SEED_IMG[k]))return;
    var v=await idbGet(date+'|'+k);
    if(v){p[k]=v;DB.pano[date]=p;var s=$('#marketBody [data-slot="'+k+'"]');if(s)s.innerHTML='<img src="'+v+'" alt=""><div class="ov">点击查看大图</div>'}
  });
}

/* ---------- 个股渲染 ---------- */
function renderStock(){
  var s=DB.stocks[UI.stock];
  if(s && !s.v2 && s._fileKey && !s._loadingV2 && window.__ensureStockItem){
    s._loadingV2 = true;
    var sb = document.getElementById('stockBody');
    if(sb) sb.innerHTML='<div class="v2"><div class="xsec"><div class="xbd">正在按需加载 '+esc(s.name)+' ('+esc(s.code)+') 深度档案…</div></div></div>';
    window.__ensureStockItem(s).then(function(){
      s._loadingV2 = false;
      renderStock();
    });
    return;
  }
  if(!s){$('#stockBody').innerHTML='<div class="card"><div class="card-b">暂无个股档案，请在市场日报对话中发送「分析 + 代码」创建。</div></div>';return}
  var f=s.fields||{},g=(f.G||{}).value||'',h2=(f.H||{}).value||'',concept=(f.I||{}).value||'';
  var price=(f.K||{}).value||'',cap=(f.L||{}).value||'',shares=(f.J||{}).value||'';
  var hero='<div class="stk-hero"><div><div class="nm">'+esc(s.name)+'<span class="cd">'+esc(s.code)+'</span></div>'+
    '<div class="meta">'+esc(g)+' · '+esc(h2)+' · '+esc(concept)+'　|　分析时间 '+esc(s.date||'—')+'　|　编号 '+esc(s.id||'—')+'</div></div><div class="sp"></div>'+
    '<div class="stk-kv"><div><div class="k">收盘价（元）</div><div class="v">'+esc(price||'—')+'</div></div>'+
    '<div><div class="k">总市值（亿）</div><div class="v">'+esc(cap||'—')+'</div></div>'+
    '<div><div class="k">总股数（亿股）</div><div class="v">'+esc(shares||'—')+'</div></div></div></div>';
  var editable='<div class="card" style="margin-bottom:15px"><div class="card-h"><span class="cno">ID</span><span class="ct">档案标识</span></div><div class="card-b">'+
    '<div class="fields id4">'+
      fld('name','公司名称','',s.name,{scope:'s:'+UI.stock})+fld('code','股票代码','',s.code,{scope:'s:'+UI.stock})+
      fld('date','分析时间','',s.date,{scope:'s:'+UI.stock})+fld('id','编号','',s.id,{scope:'s:'+UI.stock})+
    '</div></div></div>';
  var h=hero+editable+'<div class="grp-tools"><button type="button" data-grp="all">全部展开</button>'+
    '<button type="button" data-grp="none">全部收起</button><span>共 '+((SEED.stockGroups||[]).length)+' 个分析分组 · 字段已按 6 列密排</span></div>';
  (SEED.stockGroups||[]).forEach(function(gr,gi){
    var cols=gr.cols.concat((EXTRA[gr.name]||[]).map(function(x){return x[0]}));
    if(gr.name.indexOf('3.1')===0){
      // 体检表 A/B 均为编号，C/D/E 已在档案标识区展示，去掉重复
      cols=cols.filter(function(c){return ['A','B','C','D','E'].indexOf(c)<0});
    }
    var body='';
    if(gr.name.indexOf('3.6')===0){
      body+='<div style="font-size:11.5px;color:var(--muted);margin-bottom:9px">近 5 年主要财务变化（可编辑年份与数值）</div>'+fin5Html(s)+
        '<div style="height:16px"></div>';
    }
    if(gr.name.indexOf('3.10')===0){
      body+='<div class="qa">'+cols.map(function(c,i){
        var q=MUNGER_Q[i]||STOCK_META[c]&&STOCK_META[c].label||('第 '+(i+1)+' 问');
        var v=(f[c]||{}).value||'';
        return '<div><div class="q"><i>'+String(i+1).padStart(2,'0')+'</i>'+esc(q)+'</div>'+
          '<textarea data-k="'+c+'" data-scope="sf:'+UI.stock+'" rows="2" placeholder="留空由自己填写" style="width:100%;border:1px solid var(--line);border-radius:5px;padding:7px 9px;background:var(--card2);outline:none;resize:vertical;font-size:12px">'+esc(v)+'</textarea></div>';
      }).join('')+'</div>';
    }else{
      var fs=cols.map(function(c){
        var meta=STOCK_META[c]||{};
        var ex=(EXTRA[gr.name]||[]).filter(function(x){return x[0]===c})[0];
        var label=meta.label||(ex&&ex[1])||c,unit=ex?ex[2]:'';
        var v=(f[c]||{}).value;
        if(v===undefined)v='';
        var _vt=String(v==null?'':v);
        var long=/逻辑|空间|格局|政策|标签|护城河|竞争|能力|文化|评估|结论|策略|风险|逻辑|故事|情况|变化|分布|玩家|上下游|粘性|体验/.test(label)||_vt.length>16;
        var _rows=Math.min(7,Math.max(2,Math.ceil(_vt.length/26)));
        return fld(c,label.replace(/\n/g,' '),unit,v,{scope:'sf:'+UI.stock,area:long,rows:_rows,span2:long,ph:''});
      }).join('');
      body+='<div class="fields">'+fs+'</div>';
    }
    var filled=cols.filter(function(c){return (f[c]||{}).value!==undefined&&(f[c]||{}).value!==''}).length;
    h+='<details class="grp"'+(gi<3?' open':'')+'><summary><span class="arw">▶</span><span class="cno">'+gr.name.split(' ')[0]+'</span>'+
      '<span class="ct">'+esc(gr.name.replace(/^\d+\.\d+\s*/,''))+'</span><span class="cc">'+filled+' / '+cols.length+' 已填</span></summary>'+
      '<div class="gb">'+body+'</div></details>';
  });
  $('#stockBody').innerHTML=h;
  var _ag=function(t){try{t.style.height='auto';t.style.height=(t.scrollHeight+2)+'px'}catch(e){}};
  $$('#stockBody textarea').forEach(function(t){_ag(t);t.addEventListener('input',function(){_ag(this)});});
  $$('#stockBody [data-grp]').forEach(function(btn){
    btn.addEventListener('click',function(){
      var on=btn.dataset.grp==='all';
      $$('#stockBody details.grp').forEach(function(d){d.open=on});
    });
  });
}
function fin5Html(s){
  var f5=s.fin5||{years:[],rows:{}};
  var yrs=f5.years.length?f5.years:(function(){var y=new Date().getFullYear();return [y-4,y-3,y-2,y-1,y]})();
  var h='<div class="fin5"><div class="hd">指标</div>';
  yrs.forEach(function(y,i){h+='<div class="hd"><input class="finyr" data-yr="'+i+'" data-scope="fin:'+UI.stock+'" value="'+esc(y)+'" style="text-align:center"></div>'});
  FIN5_ROWS.forEach(function(r){
    h+='<div class="rl">'+r+'</div>';
    yrs.forEach(function(y,i){
      var v=((f5.rows||{})[r]||{})[i];if(v===undefined)v='';
      h+='<div><input class="num fincell" data-row="'+esc(r)+'" data-yi="'+i+'" data-scope="fin:'+UI.stock+'" value="'+esc(v)+'"></div>';
    });
  });
  return h+'</div><div class="tbl-note">按用户 3.6 口径记录近 5 年变化；年份可自行改写。单位按原表口径填写。</div>';
}

/* ---------- 候选池 ---------- */
function renderCand(){
  if(!UI.candOpen){$('#candBox').innerHTML='';return}
  var analyzed={};DB.stocks.forEach(function(s){if(s.code)analyzed[String(s.code).replace(/\D/g,'')]=1});
  var cand={};
  Object.keys(DB.market).forEach(function(d){
    (DB.market[d].limitUpList||[]).forEach(function(x){
      var c=String(x.code||'').replace(/\D/g,'');
      if(c&&!analyzed[c])cand[c]={code:x.code,name:x.name||'',date:d,concept:x.concept||''};
    });
  });
  var arr=Object.keys(cand).map(function(k){return cand[k]}).sort(function(a,b){return b.date.localeCompare(a.date)});
  var h='<div class="card" style="margin-bottom:15px"><div class="card-h"><span class="cno">◎</span><span class="ct">涨停待分析候选</span>'+
    '<span class="ch-note">来自各交易日涨停清单 · 已排除 '+DB.stocks.length+' 只已分析个股</span><span class="sp"></span>'+
    '<button class="tbtn" id="candClose" style="padding:3px 9px;font-size:11px">收起</button></div><div class="card-b">'+
    (arr.length?'<div class="cand">'+arr.map(function(x){
      return '<div class="chip yes"><b>'+esc(x.date.slice(5))+'</b>'+esc(x.name)+' <b>'+esc(x.code)+'</b>'+
        (x.concept?'<span style="color:var(--muted);font-size:10.5px">'+esc(x.concept)+'</span>':'')+
        '</div>';
    }).join('')+'</div>':'<div class="empty">当前涨停清单中暂无未分析个股。可在「市场数据 → 涨停个股清单」录入后自动出现。</div>')+
    '</div></div>';
  $('#candBox').innerHTML=h;
}

/* ---------- 事件：输入统一收集 ---------- */
function currentRec(scope){
  if(scope.indexOf('m:')===0)return DB.macro[scope.slice(2)];
  if(scope.indexOf('d:')===0)return DB.market[scope.slice(2)];
  if(scope.indexOf('pano:')===0){var d=scope.slice(5);if(!DB.market[d])DB.market[d]={date:d};return DB.market[d]}
  if(scope.indexOf('s:')===0)return DB.stocks[Number(scope.slice(2))];
  return null;
}
document.addEventListener('input',function(e){
  var el=e.target;
  if(el.classList.contains('finyr')){
    var s=DB.stocks[UI.stock];if(!s)return;
    if(!s.fin5)s.fin5={years:[],rows:{}};
    var y=function(){var y=new Date().getFullYear();return [y-4,y-3,y-2,y-1,y]}();
    s.fin5.years=y;var i=Number(el.dataset.yr);s.fin5.years[i]=el.value;save(true);return;
  }
  if(el.classList.contains('fincell')){
    var s2=DB.stocks[UI.stock];if(!s2)return;
    if(!s2.fin5)s2.fin5={years:(function(){var y=new Date().getFullYear();return [y-4,y-3,y-2,y-1,y]})(),rows:{}};
    if(!s2.fin5.rows)s2.fin5.rows={};
    var rr=el.dataset.row;if(!s2.fin5.rows[rr])s2.fin5.rows[rr]={};
    s2.fin5.rows[rr][el.dataset.yi]=el.value;save(true);return;
  }
  var k=el.dataset.k;if(!k)return;
  var scope=el.dataset.scope||'';
  var v=el.value;
  if(el.tagName==='INPUT'&&!el.readOnly&&el.type==='text'&&v!==''&&isFinite(parseFloat(v))&&!/\$|%|亿|万|元|只|家/.test(v)){
    // 数字字段保留数字类型
  }
  if(scope.indexOf('sf:')===0){
    var s3=DB.stocks[Number(scope.slice(3))];if(!s3)return;
    if(!s3.fields)s3.fields={};
    if(!s3.fields[k])s3.fields[k]={label:(STOCK_META[k]||{}).label||k,value:'',group:''};
    s3.fields[k].value=v;
  }else{
    var rec=currentRec(scope);if(!rec)return;
    rec[k]=v;
    if(scope.indexOf('m:')===0&&(k==='totalMv'||k==='gdpBase'))autoRatio();
    if(scope.indexOf('d:')===0){
      if(k==='holdingAmt'||k==='netAsset'||k==='pnl'||k==='upCount'||k==='downCount')autoAccount();
      if(k==='_je'||k==='_jl'||k==='_jv')updateJudge(rec);
    }
  }
  save(true);
});
document.addEventListener('change',function(e){
  var el=e.target;
  if(el.dataset.k&&(el.tagName==='SELECT')){
    // select 也走 input 事件；此处兜底
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  if(el.id==='macroDate'||el.id==='topMacroDate'){UI.macro=el.value;if(!DB.macro[UI.macro])DB.macro[UI.macro]={month:UI.macro,date:UI.macro+'-01'};renderMacroSide();renderMacro();save(true)}
  if(el.id==='marketDate'){UI.market=el.value;if(!DB.market[UI.market])DB.market[UI.market]={date:UI.market};renderMarketSide();renderMarket();save(true)}
});
function updateJudge(rec){
  var m=SEED.phaseMatrix||[],hit=null;
  for(var i=0;i<m.length;i++)if(m[i].economy===rec._je&&m[i].liquidity===rec._jl&&m[i].valuation===rec._jv){hit=m[i];break}
  var v=$('#judgeV'),s=$('#judgeS');
  if(v)v.textContent=hit?hit.phase:'—';
  if(s)s.innerHTML=hit?(esc(hit.cycle)+'周期 · <em>'+esc(hit.strategy)+'</em>'):'选择三项后自动给出';
  if(hit&&$('#marketBody [data-k="phase"]'))$('#marketBody [data-k="phase"]').value=hit.phase;
  if(hit)rec.phase=hit.phase;
}

/* ---------- 表格增删 ---------- */
function tblRec(name){
  if(UI.view==='macro')return DB.macro[UI.macro];
  if(UI.view==='market')return DB.market[UI.market];
  return null;
}
document.addEventListener('click',function(e){
  var t=e.target;
  // 添加行
  var add=t.closest('[data-add]');
  if(add){
    var nm=add.dataset.add,rec=tblRec(nm);if(!rec)return;
    if(!rec[nm])rec[nm]=[];
    if(nm==='dist')return;
    rec[nm].push(blankRow(nm));
    if(UI.view==='macro')renderMacro();else renderMarket();
    save(true);return;
  }
  // 删除行
  var del=t.closest('[data-del]');
  if(del){
    var tr=del.closest('tr'),tb=tr.closest('table'),nm2=tb.dataset.tbl,rec2=tblRec(nm2);
    if(rec2&&rec2[nm2]&&nm2!=='dist'){rec2[nm2].splice(Number(tr.dataset.i),1);if(UI.view==='macro')renderMacro();else renderMarket();save(true)}
    return;
  }
  // 上传云图
  var up=t.closest('[data-up]');
  if(up){PANO_KEY=UI.market+'|'+up.dataset.up;PANO_SLOT=up.dataset.up;$('#fileImage').click();return}
  var rm=t.closest('[data-rm]');
  if(rm){
    var k=rm.dataset.rm;if(DB.pano[UI.market])delete DB.pano[UI.market][k];
    delete SEED_IMG[k];
    idbPut(UI.market+'|'+k,'').then(function(){renderMarket()});save(true);return;
  }
  // 大图
  var slot=t.closest('[data-slot]');
  if(slot&&slot.querySelector('img')){
    $('#lbImg').src=slot.querySelector('img').src;
    $('#lbCap').textContent=UI.market+' · '+(slot.dataset.slot==='chg'?'涨跌幅云图':'主力净额云图');
    $('#lightbox').classList.add('on');return;
  }
  if(t.id==='candClose'){UI.candOpen=false;renderCand();return}
  if(t.id==='btnCand'){UI.candOpen=!UI.candOpen;renderCand();return}
  // 侧栏项
  var si=t.closest('.sitem');
  if(si){
    if(si.dataset.key==='m'){UI.macro=si.dataset.val;renderMacroSide();renderMacro()}
    if(si.dataset.key==='d'){UI.market=si.dataset.val;renderMarketSide();renderMarket()}
    if(si.dataset.key==='s'){UI.stock=Number(si.dataset.val);renderStockSide();renderStock()}
    return;
  }
  // Tab
  var tab=t.closest('.tab');
  if(tab){switchView(tab.dataset.v);return}
  if(t.id==='macroPrev'||t.id==='macroNext'||t.id==='topMacroPrev'||t.id==='topMacroNext'){UI.macro=addMonth(UI.macro,(t.id==='macroNext'||t.id==='topMacroNext')?1:-1);if(!DB.macro[UI.macro])DB.macro[UI.macro]={month:UI.macro,date:UI.macro+'-01'};renderMacroSide();renderMacro();save(true);return}
  if(t.id==='marketPrev'||t.id==='marketNext'){UI.market=addDays(UI.market,t.id==='marketNext'?1:-1);if(!DB.market[UI.market])DB.market[UI.market]={date:UI.market};renderMarketSide();renderMarket();save(true);return}
  if(t.id==='macroNew'){var _md=$('#macroDate'),m=(_md&&_md.value)||prompt('请输入新建宏观月份 (YYYY-MM)：',addMonth(UI.macro||monthStr(),1));if(!m||!/^\d{4}-\d{2}$/.test(m.trim()))return;m=m.trim();UI.macro=m;DB.macro[m]=DB.macro[m]||{month:m,date:m+'-01'};renderMacroSide();renderMacro();save(false);toast('已建立 '+m+' 月度记录');return}
  if(t.id==='marketNew'){var d=$('#marketDate').value||todayStr();UI.market=d;DB.market[d]=DB.market[d]||{date:d};renderMarketSide();renderMarket();save(true);toast('已建立 '+d+' 当日记录');return}
  if(t.id==='btnSave'){save();return}
  if(t.id==='btnExport'){doExport();return}
  if(t.id==='btnImport'){$('#fileImport').click();return}
  if(t.closest('#lightbox')){$('#lightbox').classList.remove('on');return}
});
/* 表格单元格编辑 */
document.addEventListener('input',function(e){
  var el=e.target,td=el.closest('td');if(!td||!el.dataset.c)return;
  var tb=el.closest('table');if(!tb||!tb.dataset.tbl)return;
  var name=tb.dataset.tbl,tr=el.closest('tr'),i=Number(tr.dataset.i),rec=tblRec(name);
  if(!rec)return;
  if(!rec[name])rec[name]=[];
  if(name==='dist'){if(!rec.dist[i])rec.dist[i]={};rec.dist[i][el.dataset.c]=el.value}
  else{if(!rec[name][i])rec[name][i]=blankRow(name);rec[name][i][el.dataset.c]=el.value}
  save(true);
},{capture:true});
document.addEventListener('change',function(e){
  var el=e.target;if(el.tagName==='SELECT'&&el.dataset.c){
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }
});

/* ---------- 新建个股 ---------- */
function newStock(code,name){
  var y=new Date().getFullYear();
  var s={id:String(DB.stocks.length+1),date:todayStr(),name:name||'',code:code||'',fields:{}};
  DB.stocks.unshift(s);UI.stock=0;UI.view='stock';
  switchView('stock');renderStockSide();renderStock();renderCand();save(true);
  toast(code?'已为 '+code+' 建立分析档案':'已建立新个股档案');
}

/* ---------- 视图切换 ---------- */
function switchView(v){
  if(window.__ensureViewData){
    window.__ensureViewData(v).then(function(){ _doSwitchView(v); });
    return;
  }
  _doSwitchView(v);
}
function _doSwitchView(v){
  UI.view=v;
  $$('.tab').forEach(function(b){b.classList.toggle('on',b.dataset.v===v)});
  $$('.view').forEach(function(s){s.classList.toggle('on',s.id==='v-'+v)});
  if(v==='macro'){renderMacroSide();renderMacro()}
  if(v==='market'){renderMarketSide();renderMarket()}
  if(v==='stock'){renderStockSide();renderStock();renderCand()}
}

/* ---------- 搜索 ---------- */
var _ms=$('#macroSearch');if(_ms)_ms.addEventListener('input',function(e){UI.macroQ=e.target.value;renderMacroSide()});
var _mktSearch=$('#marketSearch');if(_mktSearch)_mktSearch.addEventListener('input',function(e){UI.marketQ=e.target.value;renderMarketSide()});
$('#stockSearch').addEventListener('input',function(e){UI.stockQ=e.target.value;renderStockSide()});

/* ---------- 云图上传 / 粘贴 / 拖入 ---------- */
var PANO_KEY='',PANO_SLOT='';
function compress(file,cb){
  var fr=new FileReader();
  fr.onload=function(){
    var im=new Image();
    im.onload=function(){
      var w=1400;if(im.width>w){}
      var sc=Math.min(1,w/im.width);
      var cv=document.createElement('canvas');cv.width=Math.round(im.width*sc);cv.height=Math.round(im.height*sc);
      cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);
      cb(cv.toDataURL('image/jpeg',0.72));
    };
    im.src=fr.result;
  };
  fr.readAsDataURL(file);
}
function putPano(date,slot,data){
  if(!DB.pano[date])DB.pano[date]={};
  DB.pano[date][slot]=data;
  idbPut(date+'|'+slot,data);
  save(true);
  var s=$('#marketBody [data-slot="'+slot+'"]');
  if(s)s.innerHTML='<img src="'+data+'" alt=""><div class="ov">点击查看大图</div>';
  toast('云图已归档到 '+date);
}
$('#fileImage').addEventListener('change',function(e){
  var f=e.target.files[0];if(!f||!PANO_KEY)return;
  var parts=PANO_KEY.split('|');
  compress(f,function(data){putPano(parts[0],parts[1],data)});
  e.target.value='';
});
document.addEventListener('paste',function(e){
  if(UI.view!=='market')return;
  var items=(e.clipboardData||{}).items||[];
  for(var i=0;i<items.length;i++){
    if(items[i].type&&items[i].type.indexOf('image')===0){
      var f=items[i].getAsFile();if(!f)continue;
      compress(f,function(data){putPano(UI.market,PANO_SLOT||'chg',data)});
      e.preventDefault();return;
    }
  }
});
document.addEventListener('dragover',function(e){if(e.target.closest&&e.target.closest('.pano-img'))e.preventDefault()});
document.addEventListener('drop',function(e){
  var slot=e.target.closest&&e.target.closest('.pano-img');if(!slot)return;
  e.preventDefault();
  var f=e.dataTransfer.files[0];if(!f||f.type.indexOf('image')<0)return;
  compress(f,function(data){putPano(UI.market,slot.dataset.slot,data)});
});

/* ---------- 导出 / 导入 ---------- */
async function doExport(){
  var imgs=await idbAll();
  var payload={__v:1,exportedAt:new Date().toISOString(),source:'DAILY STOCK MARKET',
    macro:DB.macro,market:DB.market,stocks:DB.stocks,pano:Object.assign({},DB.pano),images:imgs,meta:DB.meta};
  var blob=new Blob([JSON.stringify(payload)],{type:'application/json'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='DAILY_STOCK_MARKET_backup_'+todayStr()+'.json';a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href)},1000);
  toast('备份已导出（含全景图）');
}
$('#fileImport').addEventListener('change',function(e){
  var f=e.target.files[0];if(!f)return;
  var fr=new FileReader();
  fr.onload=function(){
    try{
      var j=JSON.parse(fr.result);
      if(!j.macro&&!j.market)throw new Error('格式不符');
      DB.macro=Object.assign(DB.macro,j.macro||{});
      DB.market=Object.assign(DB.market,j.market||{});
      if(j.stocks&&j.stocks.length)DB.stocks=mergeSeedStocks(j.stocks);
      DB.pano=Object.assign(DB.pano,j.pano||{});
      var imgs=j.images||{};
      Object.keys(imgs).forEach(function(k){idbPut(k,imgs[k])});
      var ms=Object.keys(DB.macro).sort().reverse(),ds=Object.keys(DB.market).sort().reverse();
      UI.macro=ms[0]||monthStr();UI.market=ds[0]||todayStr();UI.stock=0;
      switchView(UI.view);save();toast('导入成功');
    }catch(err){toast('导入失败：'+err.message)}
  };
  fr.readAsText(f);e.target.value='';
});
document.addEventListener('keydown',function(e){if(e.key==='Escape')$('#lightbox').classList.remove('on')});
/* 档案表「核心概念」列可直接改，改完立刻落到 DB 并触发保存 */
document.addEventListener('input',function(e){
  var t=e.target;
  if(!t||!t.classList||!t.classList.contains('tagin'))return;
  var tr=t.closest('tr'),i=tr?Number(tr.getAttribute('data-idx')):-1;
  if(i>=0&&DB.stocks[i]){DB.stocks[i].tag=t.value;if(typeof saveDB==='function')saveDB();}
},true);

/* ---------- 初始化 ---------- */
(function init(){
  var ms=Object.keys(DB.macro).sort(),ds=Object.keys(DB.market).sort();
  function richDate(arr){for(var i=arr.length-1;i>=0;i--){var r=DB.market[arr[i]];if(r&&(r.szChg!==''||r.pnl!==''||r.netAsset!==''))return arr[i]}return arr[arr.length-1]}
  function richMonth(arr){
    var keys=['pmi','m1','cpi','ppi','socialFin','cci','mvGdp','pbPct','pePct','newAccounts','fundIssue','avgTurnover','margin','fiscal','lpr5','fedRate','sectorGain'];
    for(var i=arr.length-1;i>=0;i--){var r=DB.macro[arr[i]];if(!r)continue;
      for(var j=0;j<keys.length;j++){var v=r[keys[j]];if(v!==''&&v!=null&&v!==0&&v!=='-')return arr[i]}}
    return arr[arr.length-1];
  }
  UI.macro=richMonth(ms)||monthStr();
  UI.market=richDate(ds)||todayStr();
  UI.stock=0;
  /* 新版本落地的焦点标的：强制置顶并选中（档案表第一行 + 详情同步） */
  try{
    var _fs=SEED.focusStock||'';
    if(_fs){
      var _fi=-1;
      for(var _i=0;_i<DB.stocks.length;_i++){
        if((String(DB.stocks[_i].code)+'|'+String(DB.stocks[_i].date||''))===_fs){_fi=_i;break}
      }
      if(_fi>0){var _it=DB.stocks.splice(_fi,1)[0];DB.stocks.unshift(_it)}
      if(_fi>=0)UI.stock=0;
    }
  }catch(e){}
  var mt=DB.meta||{},VM=(SEED.macroV4&&SEED.macroV4.months)||[];
  $('#globalSource').innerHTML='';
  var _fu=(typeof mv3LatestKey==='function'&&mv3LatestKey())||'—';
  $('#footMeta').innerHTML='<b>DAILY STOCK MARKET v1.1</b> · 行情截至 '+_fu+' · 历史数据仅存本机浏览器，建议定期导出备份';
  renderMarketSide();
  renderStockSide();
  var hash=(location.hash||'').replace('#','');
  switchView(hash==='macro'||hash==='stock'?hash:'market');
})();


/* ============================================================
   v2 补丁：深色高密度 / 图表化 / 自动数据接入（市场体检日报）
   依赖本日报的 DB、UI、esc、num 等全局，仅覆盖渲染入口与图形函数
   ============================================================ */
(function(){
'use strict';

/* ---------- 1. 自动数据合并 ---------- */
var WB_MODE_KEY='ashare_wb_auto_mode_v1';
function wbMode(){try{return localStorage.getItem(WB_MODE_KEY)||'all'}catch(e){return 'all'}}
function wbSetMode(m){try{localStorage.setItem(WB_MODE_KEY,m)}catch(e){}}
function wbRec(sc){
  if(sc.indexOf('m:')===0)return DB.macro[sc.slice(2)];
  if(sc.indexOf('d:')===0)return DB.market[sc.slice(2)];
  return null;
}
function wbAutoVal(sc,k){
  var A=window.WB_AUTO_DATA||{};
  if(sc.indexOf('m:')===0){var x=(A.macro||{})[sc.slice(2)];return x?x[k]:undefined}
  if(sc.indexOf('d:')===0){var y=(A.market||{})[sc.slice(2)];return y?y[k]:undefined}
  return undefined;
}
function mergeAutoData(){
  DB.auto={loaded:false,updatedAt:'',sources:[],news:[],coverage:[],macro:{},market:{},indices:{},stocks:{}};
  var A=window.WB_AUTO_DATA,mode=wbMode();
  if(A&&typeof A==='object'){
    DB.auto.loaded=(mode!=='off');
    DB.auto.updatedAt=A.updatedAt||'';
    DB.auto.sources=A.sources||[];
    DB.auto.news=A.news||[];
    DB.auto.coverage=A.coverage||[];
    DB.auto.macro=A.macro||{};
    DB.auto.market=A.market||{};
    DB.auto.indices=A.indices||{};
    DB.auto.stocks=A.stocks||{};
  }
  if(mode==='off'||!A||typeof A!=='object')return;
  function apply(t,src){
    Object.keys(src).forEach(function(k){
      if(k==='__source'||k==='__asOf')return;
      var v=src[k];if(v===''||v==null)return;
      if(t.__manual&&t.__manual[k])return;                       /* 我改过的，永不覆盖 */
      if(mode==='blank'&&t[k]!==''&&t[k]!=null&&t[k]!==0)return; /* 仅填空 */
      t[k]=v;t.__auto=t.__auto||{};
      t.__auto[k]={source:(src.__source&&src.__source[k])||'同花顺 iFinD',asOf:src.__asOf||A.updatedAt};
    });
  }
  Object.keys(DB.auto.macro).forEach(function(m){
    if(!DB.macro[m])DB.macro[m]={month:m,date:m+'-01',news:[],top3:[]};
    apply(DB.macro[m],DB.auto.macro[m]||{});
  });
  Object.keys(DB.auto.market).forEach(function(d){
    if(!DB.market[d])DB.market[d]={date:d};
    apply(DB.market[d],DB.auto.market[d]||{});
  });
  /* 政策要闻：只追加新增，保留使用者自己添加/修改的行 */
  var cm=(A.latestMonth||A.updatedAt||'').slice(0,7);
  if(cm&&/^\d{4}-\d{2}$/.test(cm)){
    if(!DB.macro[cm])DB.macro[cm]={month:cm,date:cm+'-01',news:[],top3:[]};
    var t=DB.macro[cm],list=t.news||[],seen={};
    list.forEach(function(n){seen[(n.date||'')+'|'+(n.title||'')]=1});
    (DB.auto.news||[]).forEach(function(n){
      var key=(n.date||'')+'|'+(n.title||'');
      if(seen[key])return;seen[key]=1;
      list.push({date:n.date||'',title:n.title||'',src:n.source||'',url:n.url||'',note:n.point||''});
    });
    t.news=list;
  }
  var ms=Object.keys(DB.auto.macro).sort();
  if(ms.length)UI.macro=ms[ms.length-1];
  /* 收盘后有新交易日时，打开即落在最新一天 */
  var ds=Object.keys(DB.auto.market).sort();
  if(ds.length&&(!UI.market||ds[ds.length-1]>UI.market))UI.market=ds[ds.length-1];
}

/* ---------- 2. 图形原语（纯 SVG，无外部依赖） ---------- */
function wbChartHead(t,s){return '<div class="wh"><span>'+esc(t)+'</span><span class="ws">'+esc(s||'')+'</span></div>'}
function wbNoData(t){return '<div class="wb-nodata">'+esc(t||'该序列暂无足够历史数据')+'</div>'}

function wbLine(series,h){
  h=h||58;var W=560,pad=3,out='';
  (series||[]).forEach(function(s){
    var pts=[];
    (s.vals||[]).forEach(function(v,i){var n=parseFloat(v);if(isFinite(n)&&v!==''&&v!=null)pts.push({i:i,y:n})});
    if(pts.length<2)return;
    var ys=pts.map(function(p){return p.y}),mn=Math.min.apply(null,ys),mx=Math.max.apply(null,ys),rg=(mx-mn)||1;
    var n=s.vals.length;
    var co=pts.map(function(p){
      var x=pad+(n>1?(p.i/(n-1)):0)*(W-2*pad);
      var y=h-pad-((p.y-mn)/rg)*(h-2*pad-6);
      return x.toFixed(1)+','+y.toFixed(1);
    }).join(' ');
    out+='<polyline points="'+co+'" fill="none" stroke="'+s.color+'" stroke-width="1.5" vector-effect="non-scaling-stroke" opacity=".95"/>';
  });
  if(!out)return wbNoData();
  return '<svg viewBox="0 0 '+W+' '+h+'" preserveAspectRatio="none" style="height:'+h+'px">'+
    '<line x1="0" y1="'+(h/2)+'" x2="'+W+'" y2="'+(h/2)+'" stroke="#232c3d" stroke-width="1" vector-effect="non-scaling-stroke"/>'+out+'</svg>'+
    '<div class="wleg">'+(series||[]).map(function(s){return '<span><i style="background:'+s.color+'"></i>'+esc(s.name)+'</span>'}).join('')+
    '<span>各序列独立缩放 · 仅示形态</span></div>';
}

function wbBars(items,unit){
  items=items||[];
  var valid=items.filter(function(x){return isFinite(parseFloat(x.val))&&x.val!==''&&x.val!=null});
  if(!valid.length)return wbNoData('暂无可绘制数值');
  var mx=Math.max.apply(null,valid.map(function(x){return Math.abs(parseFloat(x.val))}))||1;
  return '<div class="wb-bars">'+items.map(function(x){
    var v=parseFloat(x.val)||0,w=Math.min(100,Math.abs(v)/mx*100);
    var col=x.color||(v>=0?'var(--up)':'var(--down)');
    return '<div class="wb-bar"><span class="bn" title="'+esc(x.name)+'">'+esc(x.name)+'</span>'+
      '<span class="bt"><i style="width:'+w.toFixed(1)+'%;background:'+col+'"></i></span>'+
      '<span class="bv '+cls(v)+'">'+esc(x.val===0?'0':x.val)+(unit||'')+'</span></div>';
  }).join('')+'</div>';
}

function wbHeat(v){
  var n=parseFloat(v);if(!isFinite(n))return 'rgba(120,132,154,.16)';
  var a=(0.16+Math.min(1,Math.abs(n)/8)*0.68).toFixed(2);
  return n>=0?'rgba(255,82,87,'+a+')':'rgba(0,196,140,'+a+')';
}
function wbTiles(items){
  if(!items||!items.length)return wbNoData('暂无板块 / 主线数据');
  return '<div class="wb-tiles">'+items.map(function(x){
    return '<div class="wb-tile" style="background:'+wbHeat(x.chg)+';min-width:76px">'+
      '<span style="font-size:9px;opacity:.82">'+esc(x.label||'')+'</span>'+
      '<b style="font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block">'+esc(x.name||'—')+'</b>'+
      (x.chg!==''&&x.chg!=null?'<span style="font-size:9px;opacity:.85">'+esc(x.chg)+'</span>':'')+'</div>';
  }).join('')+'</div>';
}

function wbHist(rows){
  var v=(rows||[]).filter(function(r){return (isFinite(r.u)&&r.u>0)||(isFinite(r.dn)&&r.dn>0)});
  if(!v.length)return wbNoData('暂无涨跌家数序列');
  var mx=Math.max.apply(null,v.map(function(r){return Math.max(r.u||0,r.dn||0)}))||1;
  var W=560,H=54,bw=W/v.length;
  var bars=v.map(function(r,i){
    var hu=(r.u||0)/mx*(H-4),hd=(r.dn||0)/mx*(H-4),x=i*bw;
    return '<rect x="'+(x+bw*.08).toFixed(1)+'" y="'+(H-hu).toFixed(1)+'" width="'+(bw*.36).toFixed(1)+'" height="'+hu.toFixed(1)+'" fill="#ff5257" opacity=".82"/>'+
           '<rect x="'+(x+bw*.52).toFixed(1)+'" y="'+(H-hd).toFixed(1)+'" width="'+(bw*.36).toFixed(1)+'" height="'+hd.toFixed(1)+'" fill="#00c48c" opacity=".82"/>';
  }).join('');
  return '<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" style="height:'+H+'px">'+bars+'</svg>'+
    '<div class="wleg"><span><i style="background:#ff5257"></i>上涨家数</span><span><i style="background:#00c48c"></i>下跌家数</span>'+
    '<span>近 '+v.length+' 个交易日 · 来源：体检表历史记录</span></div>';
}

function wbDonut(p,label){
  var v=Math.max(0,Math.min(100,parseFloat(p)||0));
  var r=26,c=2*Math.PI*r,off=c*(1-v/100);
  return '<svg viewBox="0 0 70 70" style="width:70px;height:70px;flex-shrink:0">'+
    '<circle cx="35" cy="35" r="'+r+'" fill="none" stroke="#1b2434" stroke-width="8"/>'+
    '<circle cx="35" cy="35" r="'+r+'" fill="none" stroke="#f0b429" stroke-width="8" stroke-linecap="round" '+
    'stroke-dasharray="'+c.toFixed(1)+'" stroke-dashoffset="'+off.toFixed(1)+'" transform="rotate(-90 35 35)"/>'+
    '<text x="35" y="39" text-anchor="middle" fill="#dbe2ee" font-size="13">'+v.toFixed(0)+'%</text></svg>'+
    '<div class="wleg">'+esc(label||'')+'</div>';
}

/* ---------- 3. 真实序列（取本机已有存档，不生成任何数值） ---------- */
function wbMarketSeries(n){
  var ds=Object.keys(DB.market).sort().slice(-(n||40));
  return {dates:ds,get:function(k){return ds.map(function(d){
    var v=DB.market[d][k];return (v===''||v==null)?'':(isFinite(parseFloat(v))?parseFloat(v):'');
  })}};
}
function wbMacroSeries(){
  var ms=Object.keys(DB.macro).sort();
  return {months:ms,get:function(k){return ms.map(function(m){return DB.macro[m][k]})}};
}

/* ---------- 4. 卡片注入（幂等，不触碰原有 data-k / data-tbl 绑定） ---------- */
function wbCard(v,no){
  var cards=$$('#v-'+v+' .card');
  for(var i=0;i<cards.length;i++){
    var c=cards[i].querySelector('.cno');
    if(c&&c.textContent.trim()===no)return cards[i];
  }
  return null;
}
function wbInject(v,no,html){
  var c=wbCard(v,no);if(!c)return;
  var b=c.querySelector('.card-b');if(!b)return;
  var old=b.querySelector('.wb-chart[data-wb="'+no+'"]');if(old)old.parentNode.removeChild(old);
  var d=document.createElement('div');d.className='wb-chart';d.setAttribute('data-wb',no);
  d.innerHTML=html;b.insertBefore(d,b.firstChild);
}
function wbAutoBar(){
  return; /* 已移除页面显示：自动更新状态条与模式控件不再渲染 */
  var old=$('#wbAutoBar');if(old)old.parentNode.removeChild(old);
  var src=$('#globalSource');if(!src)return;
  var A=DB.auto||{},d=document.createElement('div');d.className='autobar';d.id='wbAutoBar';
  if(A.loaded){
    d.innerHTML='<span class="pill">AUTO</span><b>自动更新已接入</b>'+
      '<span>最近抓取 '+esc(A.updatedAt||'—')+'</span>';
  }else{
    d.innerHTML='<span class="pill">AUTO</span><b>自动更新通道已就绪</b>'+
      '<span>未检测到 workbench_data.js，当前仅显示历史存档与本机录入</span>';
  }
  src.parentNode.insertBefore(d,src.nextSibling);
  /* v3：自动更新模式开关 + 手动修订统计 */
  var bar=$('#wbAutoBar');
  if(bar){
    var mc=0,ac=0;
    ['macro','market'].forEach(function(g){var o=DB[g]||{};Object.keys(o).forEach(function(k){
      var r=o[k]||{};mc+=Object.keys(r.__manual||{}).length;ac+=Object.keys(r.__auto||{}).length;
    })});
    var ctl=document.createElement('div');ctl.className='autobar-ctl';
    ctl.innerHTML='<span class="ab-label">自动更新</span>'+
      '<select id="wbModeSel">'+
        '<option value="all">覆盖更新（保留我改过的）</option>'+
        '<option value="blank">仅填空（保留历史原值）</option>'+
        '<option value="off">暂停自动</option>'+
      '</select>'+
      '<span class="ab-stat">自动 '+ac+' 处 · 我改过 '+mc+' 处</span>'+
      '<span class="ab-hint">改过的字段标「我的」，下次更新不会冲掉 · 点标签可恢复自动值</span>';
    bar.appendChild(ctl);
    var sel=ctl.querySelector('#wbModeSel');sel.value=wbMode();
    sel.addEventListener('change',function(){
      wbSetMode(sel.value);
      toast('已切换：'+sel.options[sel.selectedIndex].text);
      setTimeout(function(){location.reload()},550);
    });
  }

}

/* ---------- 5. 三个表单的图表增强 ---------- */
function enhanceMacro(){
  var m=UI.macro,r=DB.macro[m]||{},M=wbMacroSeries(),ms=M.months;
  var srcNote='来源：同花顺 iFinD EDB / 国家统计局 · '+ms.length+' 期 · 至 '+(ms[ms.length-1]||'—');
  wbInject('macro','1.1',wbChartHead('宏观指标月度走势',srcNote)+wbLine([
    {name:'PMI',color:'#f0b429',vals:M.get('pmi')},
    {name:'CPI',color:'#4a9eff',vals:M.get('cpi')},
    {name:'PPI',color:'#a78bfa',vals:M.get('ppi')},
    {name:'M1',color:'#00c48c',vals:M.get('m1')}
  ],60));
  wbInject('macro','1.2',wbChartHead('估值分位 / 证券化率','来源：'+esc(m)+' 存档 · 空值不入图')+wbBars([
    {name:'PB 百分位',val:r.pbPct},{name:'PE 百分位',val:r.pePct},{name:'市值 / GDP',val:r.mvGdp}
  ],'%'));
  var S=wbMarketSeries(40);
  wbInject('macro','1.3',wbChartHead('资金面日度形态','来源：体检表历史记录 · 近 '+S.dates.length+' 个交易日')+wbLine([
    {name:'全A成交额(亿)',color:'#4a9eff',vals:S.get('turnover')},
    {name:'融资余额(亿)',color:'#f0b429',vals:S.get('margin')},
    {name:'大资金流入(亿)',color:'#ff5257',vals:S.get('bigInflow')}
  ],56));
  var news=(DB.auto.news||[]).slice(0,6);
  wbInject('macro','1.4',wbChartHead('政策要闻 · 自动抓取','来源：同花顺 iFinD 资讯 · 抓取 '+esc(DB.auto.updatedAt||'—')+' · 点击可溯源')+
    (news.length?'<div class="wb-news">'+news.map(function(n){
      return '<a href="'+esc(n.url||'#')+'" target="_blank" rel="noopener"><span class="wd">'+esc(n.date||'')+'</span>'+
        '<span>'+esc(n.title||'')+' <span style="color:var(--faint)">· '+esc(n.source||'')+'</span></span></a>';
    }).join('')+'</div>':wbNoData('本次未抓取到政策资讯')));
  wbInject('macro','1.5',wbChartHead('月度主线全景','来源：体检表「大势」sheet · 色块按板块涨幅着色')+wbTiles(
    ms.slice(-14).map(function(x){var rr=DB.macro[x]||{};return {label:x,name:rr.concept||'月度跟踪',chg:rr.sectorGain||''}})
  ));
}

function enhanceMarket(){
  var d=UI.market,r=DB.market[d]||{},S=wbMarketSeries(40),A=DB.auto;
  var idx=A.indices||{},idxItems=Object.keys(idx).map(function(k){
    return {name:idx[k].name||k,val:idx[k].chg,color:(parseFloat(idx[k].chg)>=0?'var(--up)':'var(--down)')};
  });
  wbInject('market','2.1',wbChartHead('指数快照 / 市场广度','同花顺 iFinD · 涨跌幅为接口「前一交易日」口径 · 抓取 '+esc(A.updatedAt||'—'))+
    (idxItems.length?wbBars(idxItems,'%'):wbNoData('本次未抓取到指数快照'))+
    '<div style="height:7px"></div>'+wbBars([
      {name:'上涨家数',val:r.upCount,color:'var(--up)'},{name:'下跌家数',val:r.downCount,color:'var(--down)'},
      {name:'涨停',val:r.limitUp,color:'var(--up)'},{name:'跌停',val:r.limitDown,color:'var(--down)'}
    ],'')+'<div class="wleg">当日涨跌家数来源：'+esc(d)+' 存档</div>');
  wbInject('market','2.2',wbChartHead('账户曲线 / 仓位','来源：体检表历史记录 · 近 '+S.dates.length+' 个交易日')+wbLine([
    {name:'净资产(万元)',color:'#f0b429',vals:S.get('netAsset')},
    {name:'收盘持仓(万元)',color:'#4a9eff',vals:S.get('holdingAmt')},
    {name:'当日盈亏(万元)',color:'#ff5257',vals:S.get('pnl')}
  ],56));
  wbInject('market','2.3',wbChartHead('量能 / 杠杆 / 大资金','来源：体检表历史记录 · 近 '+S.dates.length+' 个交易日')+wbLine([
    {name:'全A成交额(亿)',color:'#4a9eff',vals:S.get('turnover')},
    {name:'融资余额(亿)',color:'#f0b429',vals:S.get('margin')},
    {name:'大资金流入(亿)',color:'#00c48c',vals:S.get('bigInflow')}
  ],56));
  var up=S.get('upCount'),dn=S.get('downCount');
  wbInject('market','2.4',wbChartHead('涨跌家数分布 / 涨停强度','来源：体检表历史记录 · 红涨绿跌')+
    wbHist(S.dates.map(function(x,i){return {u:up[i],dn:dn[i]}}))+
    '<div style="height:7px"></div>'+wbLine([
      {name:'涨停家数',color:'#ff5257',vals:S.get('limitUp')},
      {name:'跌停家数',color:'#00c48c',vals:S.get('limitDown')}
    ],48));
  var flow=[].concat((r.inflowTop5||[]).map(function(x){return {name:x.name,val:x.amount,color:'var(--up)'}}))
             .concat((r.outflowTop5||[]).map(function(x){return {name:x.name,val:x.amount,color:'var(--down)'}}));
  wbInject('market','2.5',wbChartHead('板块资金流向 / 行业热力','来源：'+esc(d)+' 存档 · 单位亿元 · 净流出为负')+
    (flow.length?wbBars(flow.slice(0,12),''):wbNoData('当日板块资金明细待录入'))+
    '<div style="height:7px"></div>'+wbTiles(flow.slice(0,12).map(function(x){
      return {label:'',name:x.name,chg:x.val};
    })));
  var panoDays=Object.keys(DB.pano||{}).filter(function(k){return DB.pano[k]&&(DB.pano[k].chg||DB.pano[k].flow)}).length;
  wbInject('market','2.6',wbChartHead('云图归档覆盖','已归档 '+panoDays+' 天 / 存档 '+Object.keys(DB.market).length+' 天 · 来源：本机截图归档')+
    '<div class="wleg"><span>每张云图按日期保存，左侧「每日存档」可翻阅本年任意一天</span></div>');
}

function enhanceStock(){
  var body=$('#stockBody');if(!body)return;
  var old=body.querySelector('.wb-chart[data-wb="stock0"]');if(old)old.parentNode.removeChild(old);
  var s=DB.stocks[UI.stock],d=document.createElement('div');d.className='wb-chart';d.setAttribute('data-wb','stock0');
  if(!s){d.innerHTML=wbNoData('暂无个股档案');}
  else{
    var f=s.fields||{},total=Object.keys(f).length,filled=0;
    Object.keys(f).forEach(function(k){var v=f[k]&&f[k].value;if(v!==''&&v!=null&&v!=='待补充'&&v!=='—')filled++});
    var pv=total?Math.round(filled/total*100):0;
    d.innerHTML=wbChartHead('档案完整度 · '+s.name+' '+s.code,'来源：本机个股档案 · 共 '+total+' 个字段')+
      '<div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap">'+wbDonut(pv,'已填 '+filled+' / '+total)+
      '<div style="flex:1;min-width:200px">'+wbBars([
        {name:'已填字段',val:filled,color:'var(--up)'},{name:'待补字段',val:total-filled,color:'var(--faint)'}
      ],'')+'</div></div>'+
      '<div class="wleg"><span>自动可取（已验证）：PE(TTM) / PB / ROE / 总市值</span><span>由同花顺 iFinD 日频接口补齐，不覆盖你的主观结论与芒格校验</span></div>';
  }
  body.insertBefore(d,body.firstChild);
  $$('#stockBody details.grp').slice(0,3).forEach(function(x){x.open=true});
}

/* ---------- 6. 覆盖账户全景图（深色双序列） ---------- */
sparkHtml=function(){
  var S=wbMarketSeries(200),ds=S.dates;
  if(ds.length<2)return '';
  var na=S.get('netAsset'),to=S.get('turnover'),hold=S.get('holdingAmt');
  var series=[{name:'净资产(万元)',color:'#f0b429',vals:na},
              {name:'收盘持仓(万元)',color:'#4a9eff',vals:hold},
              {name:'全A成交额(亿)',color:'#00c48c',vals:to}]
    .filter(function(s){return s.vals.filter(function(v){return v!==''}).length>1});
  var vv=na.filter(function(v){return v!==''}),mn=vv.length?Math.min.apply(null,vv):0,mx=vv.length?Math.max.apply(null,vv):0;
  return '<div class="card full" style="margin-bottom:9px"><div class="card-h"><span class="cno">◔</span>'+
    '<span class="ct">账户 / 量能全景</span><span class="ch-note">'+ds.length+' 个交易日存档 · 来源：体检表历史记录</span></div>'+
    '<div class="card-b tight">'+wbLine(series,56)+
    '<div class="spark-legend"><span>'+ds[0]+'</span><span>净资产 '+Number(mn.toFixed(1))+' → '+Number(mx.toFixed(1))+' 万元</span><span>'+ds[ds.length-1]+'</span></div></div></div>';
};

/* ---------- 7. 覆盖渲染入口（保留原函数全部录入 / 绑定逻辑） ---------- */
var _origMacro=renderMacro,_origMarket=renderMarket,_origStock=renderStock;
renderMacro=function(){_origMacro();enhanceMacro()};
renderMarket=function(){_origMarket();enhanceMarket()};
renderStock=function(){_origStock();enhanceStock()};

/* ---------- 8. v3：互动修改空间 ---------- */
function markAutoFields(view){
  $$('#v-'+view+' [data-k][data-scope]').forEach(function(el){
    var k=el.dataset.k,sc=el.dataset.scope,r=wbRec(sc);if(!r)return;
    var f=el.closest('.f');if(!f)return;
    var lb=f.querySelector('.lb');if(!lb)return;
    var old=lb.querySelector('.auto-tag');if(old)old.remove();
    var manual=r.__manual&&r.__manual[k],auto=r.__auto&&r.__auto[k];
    f.classList.remove('is-auto','is-manual');
    if(!manual&&!auto)return;
    f.classList.add(manual?'is-manual':'is-auto');
    var tag=document.createElement('button');tag.type='button';
    tag.className='auto-tag '+(manual?'mine':'auto');
    tag.textContent=manual?'我的':'AUTO';
    tag.title=manual?'你已手动修订，自动更新不会覆盖。点击恢复自动值':
      ('自动抓取 · '+((auto&&auto.source)||'同花顺 iFinD')+' · '+((auto&&auto.asOf)||''));
    tag.addEventListener('click',function(ev){
      ev.preventDefault();ev.stopPropagation();
      if(manual){
        delete r.__manual[k];if(r.__manualVal)delete r.__manualVal[k];
        var av=wbAutoVal(sc,k);if(av!==undefined)r[k]=av;else delete r[k];
        save(true);toast('已恢复自动值');
      }else{
        r.__manual=r.__manual||{};r.__manual[k]=true;
        save(true);toast('已锁定为「我的值」，自动更新不再覆盖');
      }
      wbAutoBar();switchView(UI.view);
    });
    lb.appendChild(tag);
  });
}
function wbNoteCard(view,no,title){
  var c=wbCard(view,no);if(!c)return;
  var b=c.querySelector('.card-b');if(!b)return;
  var old=b.querySelector('.wb-note[data-wb="'+no+'"]');if(old)old.parentNode.removeChild(old);
  var sc=view==='macro'?('m:'+UI.macro):('d:'+UI.market),r=wbRec(sc)||{};
  var d=document.createElement('div');d.className='wb-note';d.setAttribute('data-wb',no);
  d.innerHTML='<div class="wh"><span>'+esc(title)+'</span><span class="ws">只存本机 · 自动更新不会改动</span></div>'+
    '<textarea data-k="noteMine" data-scope="'+sc+'" rows="3" placeholder="写你的判断、复盘、要跟进的事…">'+esc(r.noteMine||'')+'</textarea>';
  b.appendChild(d);
}
/* 原 input handler 之后执行；save 的延时序列化会把标记一起写入本机 */
function wbMarkInput(e){
  var el=e.target,k=el.dataset.k,sc=el.dataset.scope;
  if(!k||!sc)return;
  var r=wbRec(sc);if(!r)return;
  r.__manual=r.__manual||{};r.__manual[k]=true;
  r.__manualVal=r.__manualVal||{};r.__manualVal[k]=el.value;
  var f=el.closest('.f');
  if(f){f.classList.remove('is-auto');f.classList.add('is-manual');
    var t=f.querySelector('.auto-tag');
    if(t){t.className='auto-tag mine';t.textContent='我的';t.title='你已手动修订，自动更新不会覆盖。点击恢复自动值'}}
  save(true);
}
document.addEventListener('input',wbMarkInput);
document.addEventListener('change',wbMarkInput);
var _v2Macro=renderMacro,_v2Market=renderMarket,_v2Stock=renderStock;
renderMacro=function(){_v2Macro();markAutoFields('macro');wbNoteCard('macro','1.5','我的月度批注')};
renderMarket=function(){_v2Market();markAutoFields('market');wbNoteCard('market','2.5','今日复盘 / 我的批注')};
renderStock=function(){_v2Stock()};


/* ================= 宏观重构 v4（抓取数据填写） ================= */
UI.macroMetric = UI.macroMetric || 'pmi';
var MACRO_METRICS = [
 ['pmi','PMI'],['gdp','GDP增速'],['socialFin','社融规模'],['m1','M1增速'],['m2','M2增速'],
 ['lpr','LPR利率'],['mlf','MLF利率'],['cpi','CPI'],['ppi','PPI'],['cci','消费者信心'],
 ['retail','社零总额'],['imp','进口额'],['exp','出口额']
];
function wbMacroTrend(key){
  var D=SEED.macroV2, s=D.series[key];
  if(!s) return '<div class="wb-nodata">暂无该指标数据</div>';
  var pts=[];
  if(s.quarters){ s.quarters.forEach(function(q){pts.push([q[0],q[1]])}); }
  else { D.months.forEach(function(m){var v=s.data[m];if(v!==null&&v!==undefined)pts.push([m,v])}); }
  if(!pts.length) return '<div class="wb-nodata">'+esc(s.note||'该指标暂无公开数值')+'</div>';
  var W=620,H=150,padL=12,padR=12,padT=26,padB=26;
  var vals=pts.map(function(p){return p[1]});
  var mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals);
  if(mx===mn){mx=mn+1;mn=mn-1}
  var rg=mx-mn,n=pts.length;
  var X=function(i){return padL+(n>1?i/(n-1):0.5)*(W-padL-padR)};
  var Y=function(v){return padT+(1-(v-mn)/rg)*(H-padT-padB)};
  var poly=pts.map(function(p,i){return X(i).toFixed(1)+','+Y(p[1]).toFixed(1)}).join(' ');
  var svg='<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" style="height:150px;width:100%">';
  var mid=(padT+(H-padT-padB)/2).toFixed(1);
  svg+='<line x1="0" y1="'+mid+'" x2="'+W+'" y2="'+mid+'" stroke="#232c3d" stroke-width="1" vector-effect="non-scaling-stroke"/>';
  svg+='<polyline points="'+poly+'" fill="none" stroke="#f0b429" stroke-width="2" vector-effect="non-scaling-stroke"/>';
  pts.forEach(function(p,i){
    var x=X(i),y=Y(p[1]);
    svg+='<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="2.6" fill="#0a0d14" stroke="#f0b429" stroke-width="1.5"/>';
    svg+='<text x="'+x.toFixed(1)+'" y="'+(y-8).toFixed(1)+'" text-anchor="middle" fill="#dbe2ee" font-size="9.5" font-family="monospace">'+p[1]+'</text>';
    var lb=p[0].replace('20','').replace('-','/');
    svg+='<text x="'+x.toFixed(1)+'" y="'+(H-8)+'" text-anchor="middle" fill="#78849a" font-size="9">'+lb+'</text>';
  });
  svg+='</svg>';
  var unit=s.unit?(' · 单位 '+s.unit):'';
  return '<div class="mchart">'+svg+'</div><div class="tbl-note">'+esc(s.label+unit+(s.note2?' · '+s.note2:''))+'<br>来源：'+esc(s.note||'')+'</div>';
}
function wbMetricTabs(){
  return '<div class="mtabs">'+MACRO_METRICS.map(function(m){
    return '<button type="button" class="mtab'+(UI.macroMetric===m[0]?' on':'')+'" data-m="'+m[0]+'">'+m[1]+'</button>';
  }).join('')+'</div>';
}
function wbStat(items,note){
  return '<div class="mstats">'+items.map(function(x){
    return '<div class="mstat"><div class="ml">'+esc(x[0])+'</div><div class="mv">'+esc(x[1])+'</div><div class="mu">'+esc(x[2]||'')+'</div></div>';
  }).join('')+'</div>'+(note?'<div class="tbl-note">'+esc(note)+'</div>':'');
}
enhanceMacro = function(){
  var D=SEED.macroV2, sc='m:'+UI.macro, r=DB.macro[UI.macro]||{};

  /* 1.0 四阶段矩阵（参考项，高亮衰退行） */
  var c0=wbCard('macro','1.0');
  if(c0){
    var b0=c0.querySelector('.card-b');
    var rows=(SEED.phaseMatrix||[]).map(function(x){
      var rec=x.phase==='衰退'?' class="phase-rec"':'';
      return '<tr'+rec+'><td><b>'+esc(x.phase)+'</b>'+(x.phase==='衰退'?' <span style="font-size:9px;color:var(--accent)">◀ 当前</span>':'')+'</td>'+
        '<td>'+esc(x.economy)+'</td><td>'+esc(x.liquidity)+'</td><td>'+esc(x.valuation)+'</td><td>'+esc(x.cycle)+'</td><td>'+esc(x.strategy)+'</td></tr>';
    }).join('');
    b0.innerHTML='<div class="macro-rec">本矩阵为传统经济学<b>参考框架</b>，依据 GDP / PPI / CPI / M1 / M2 的<b>年度级</b>变化综合研判，非短期择时信号。当前研判（用户提供）：<b>衰退期末 / 复苏期初</b>——低利率、通缩特征（房价、租金、车、猪肉、收入下降）。</div>'+
      '<div class="tbl-wrap"><table><thead><tr><th>市场大周期</th><th>经济情况</th><th>流动性</th><th>估值</th><th>时间周期</th><th>策略</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
      '<div class="tbl-note">高亮行为当前所处阶段参考；市场数据页提供交互式判断器，可自行复核。</div>';
  }

  /* 1.1 宏观面：单指标 12 个月趋势 + 标签切换 */
  var c1=wbCard('macro','1.1');
  if(c1){
    var b1=c1.querySelector('.card-b');
    b1.innerHTML=wbMetricTabs()+wbMacroTrend(UI.macroMetric);
  }

  /* 1.2 估值面：无图表，直接 5 个数 */
  var c2=wbCard('macro','1.2'),v=D.valuation;
  if(c2){
    var b2=c2.querySelector('.card-b');
    b2.innerHTML=wbStat([
      ['A股总市值',v.totalMv.toFixed(2),'万亿元'],
      ['上一自然年GDP',v.gdpBase.toFixed(2),'万亿元 · 2025'],
      ['市值 / GDP',(v.mvGdp*100).toFixed(2),'%'],
      ['PB百分位',v.pbPct.toFixed(2),'%'],
      ['PE百分位',v.pePct.toFixed(2),'%']
    ], '口径：'+v.asOf+' 收盘 · '+v.source+' · PE-TTM '+v.pe+'倍 / PB-LF '+v.pb+'倍');
  }

  /* 1.3 资金面：4 个指标 */
  var c3=wbCard('macro','1.3'),f=D.funds;
  if(c3){
    var b3=c3.querySelector('.card-b');
    b3.innerHTML=wbStat([
      ['散户开户数',f.newAccounts.toFixed(2),'万户'],
      ['公募基金发行',f.fundIssue.toFixed(2),'亿份'],
      ['全A日均成交额',f.avgTurnover.toLocaleString(),'亿元'],
      ['融资余额',f.margin.toFixed(2),'亿元']
    ], '口径：'+f.asOf+' · '+f.source);
  }

  /* 1.4 政策面：国家层面重要会议（官媒标题+原文链接） */
  var c4=wbCard('macro','1.4'),pol=D.policy||[];
  if(c4){
    var b4=c4.querySelector('.card-b');
    b4.innerHTML=pol.length?('<div class="policylist">'+pol.map(function(p){
      return '<a href="'+esc(p.url||'#')+'" target="_blank" rel="noopener"><span class="pd">'+esc(p.date||'')+'</span>'+esc(p.title||'')+'<span class="ps">· '+esc(p.source||'')+'</span></a>'+
        (p.note?'<div class="pn">'+esc(p.note)+'</div>':'');
    }).join('')+'</div><div class="tbl-note">仅跟踪国家层面重要会议（国常会、政治局会议等）对经济与产业的定调，标题与链接均引用权威官媒原文。</div>')
      :'<div class="wb-nodata">无</div>';
  }

  /* 1.5 市场表现：板块 + 热门概念(手动) + TOP5 */
  var c5=wbCard('macro','1.5'),pf=D.perf;
  if(c5){
    var b5=c5.querySelector('.card-b');
    var top5=(r.top3&&r.top3.length)?r.top3:(D.perf.top5||[]);
    b5.innerHTML='<div class="perf-top"><span class="pl">当月涨幅最大板块</span><b>'+esc(pf.topSector)+'</b><span class="pg up">+'+pf.sectorGain+'%</span></div>'+
      fld('concept','热门概念（手动填写）','',r.concept||'',{scope:sc,ph:'手动填写当月热门概念'})+
      '<div style="font-size:11.5px;color:var(--muted);margin:13px 0 7px">当月涨幅 TOP5 个股</div>'+
      tblHtml('top3',TBL_COLS.top3,top5,{note:pf.source});
  }
};
/* 指标标签点击切换（事件委托，仅绑定一次） */
document.addEventListener('click',function(e){
  var t=e.target.closest&&e.target.closest('.mtab');
  if(t&&t.dataset.m){UI.macroMetric=t.dataset.m;enhanceMacro();}
});
/* 初始化 TOP5 到当前月记录（可编辑、可保存） */
(function(){
  var D=SEED.macroV2; if(!D||!D.perf)return; var m=((D.valuation&&D.valuation.asOf)||'2026-11').slice(0,7);
  if(DB.macro['undefined'])delete DB.macro['undefined'];
  if(DB.macro['2026-11-30'])delete DB.macro['2026-11-30'];
  if(!DB.macro[m])DB.macro[m]={month:m,date:m+'-01'};
  var rec=DB.macro[m];
  if(!rec.top3||!rec.top3.length){
    rec.top3=(D.perf.top5||[]).map(function(x){return {code:x.code,name:x.name,chg:x.chg,concept:x.concept}});
  }
})();

/* ---------- 9. 启动 ---------- */
// 启动交由 bootShardedWorkbench() 异步按需执行


/* ==================== v4：12期柱图 + 估值5行 + 资金3项 ==================== */
(function(){
'use strict';
var V4=SEED.macroV4||{months:[],all12:[],series:{},perf:{},policy:{}}, MONTHS=V4.months||[], ALL12=V4.all12||[];
window.__refreshMacroV4=function(){ V4=SEED.macroV4||{months:[],all12:[],series:{},perf:{},policy:{}}; MONTHS=V4.months||[]; ALL12=V4.all12||[]; };

function v3q(month){
  var ks=Object.keys(V4.series.gdp.data).sort(),last=ks[0];
  for(var i=0;i<ks.length;i++){if(ks[i]<=month)last=ks[i]}
  return last;
}
function v3raw(key,month){
  var s=V4.series[key];if(!s)return null;
  if(s.quarter)return s.data[v3q(month)];
  return s.data[month];
}
function v3fmt(key,val){
  var s=V4.series[key]||{},u=s.unit||'';
  if(val==null||val===''){
    var bt=s.blankText&&s.blankText[UI.macro];
    if(bt)return '<span class="v3-pend">'+esc(bt)+'</span>';
    return '<span class="v3-pend">待发布</span>';
  }
  var n=parseFloat(val);
  var t=isFinite(n)?(s.pct?((n>0?'+':'')+n.toFixed(2)):n.toFixed(2)):val;
  return t+(u?' <small>'+u+'</small>':'');
}
/* 近12期：以选中月为终点往前12个月；季度指标取近12个季度不足则全部 */
function v3mkeys(month,n){
  var d=new Date(month+'-01T00:00:00'),out=[];
  for(var i=n-1;i>=0;i--){var t=new Date(d.getTime());t.setMonth(t.getMonth()-i);out.push(t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0'))}
  return out;
}
function v3qkeys(month,n){
  var y=parseInt(month.slice(0,4),10),q=Math.ceil(parseInt(month.slice(5),10)/3);
  var idx=y*4+(q-1),out=[];
  for(var i=n-1;i>=0;i--){var j=idx-i,yy=Math.floor(j/4),qq=j%4+1;out.push(yy+'-'+String(qq*3).padStart(2,'0'))}
  return out;
}
/* 滚动窗口：以选中月为终点向前12个月（季度指标取12个季度） */
function v3series(key,month,n){
  n=n||12;var s=V4.series[key];if(!s)return [];
  if(s.quarter)return v3qkeys(month,Math.max(1,Math.round(n/3))).map(function(k){return {label:k.slice(0,4)+'Q'+Math.ceil(Number(k.slice(5))/3),val:s.data[k]}});
  return v3mkeys(month,n).map(function(k){return {label:k.slice(2,4)+'/'+k.slice(5),val:s.data[k]}});
}
/* 横向折线图：月份沿 X 轴，数值用线连接；无数据处断线 */
function v3bars(items,key){
  var s=V4.series[key]||{},unit=s.unit||'';
  var vals=items.map(function(x){return parseFloat(x.val)}).filter(function(v){return isFinite(v)});
  if(!vals.length)return '<div class="v3-no">该指标近12期暂无数据</div>';
  var W=520,H=132,PL=40,PR=12,PT=12,PB=26;
  var n=items.length,mx=Math.max.apply(null,vals),mn=Math.min.apply(null,vals);
  if(mx===mn){mx+=1;mn-=1}
  var pad=(mx-mn)*0.12;mx+=pad;mn-=pad;
  var X=function(i){return PL+(n<=1?(W-PL-PR)/2:i*(W-PL-PR)/(n-1))};
  var Y=function(v){return PT+(mx-v)/(mx-mn)*(H-PT-PB)};
  var svg='<svg viewBox="0 0 '+W+' '+H+'" class="v3-line">';
  [0,0.5,1].forEach(function(f){
    var gy=PT+f*(H-PT-PB),gv=mx-f*(mx-mn);
    svg+='<line x1="'+PL+'" y1="'+gy.toFixed(1)+'" x2="'+(W-PR)+'" y2="'+gy.toFixed(1)+'" stroke="#2a3347" stroke-dasharray="3 4"/>';
    svg+='<text x="'+(PL-5)+'" y="'+(gy+3).toFixed(1)+'" text-anchor="end" fill="#7f879a" font-size="9">'+gv.toFixed(1)+'</text>';
  });
  var segs=[],seg=[],last=-2;
  items.forEach(function(x,i){
    var v=parseFloat(x.val);
    if(isFinite(v)){
      if(i!==last+1&&seg.length>1){segs.push(seg);seg=[]}
      seg.push(X(i).toFixed(1)+','+Y(v).toFixed(1));last=i;
    }
  });
  if(seg.length>1)segs.push(seg);
  var col=(s.pct?'#4ea1ff':'#e0b34a');
  segs.forEach(function(sg){svg+='<polyline points="'+sg.join(' ')+'" fill="none" stroke="'+col+'" stroke-width="2" stroke-linejoin="round"/>'});
  items.forEach(function(x,i){
    var v=parseFloat(x.val);if(!isFinite(v))return;
    var px=X(i),py=Y(v);
    svg+='<circle cx="'+px.toFixed(1)+'" cy="'+py.toFixed(1)+'" r="2.8" fill="'+col+'"/>';
    svg+='<text x="'+px.toFixed(1)+'" y="'+(py-7).toFixed(1)+'" text-anchor="middle" fill="#c8cede" font-size="8.5">'+(s.pct?(v>0?'+':'')+v.toFixed(1):v.toFixed(1))+'</text>';
    svg+='<text x="'+px.toFixed(1)+'" y="'+(H-6)+'" text-anchor="middle" fill="#7f879a" font-size="8">'+esc(x.label)+'</text>';
  });
  svg+='</svg>';
  return '<div class="v3-linewrap">'+svg+'</div><div class="v3-tipfoot">'+esc((s.src||'')+' · '+(s.note||''))+(unit?' · 单位 '+esc(unit):'')+'</div>';
}

var tip=document.createElement('div');tip.className='v3-tip';tip.id='v3Tip';
document.body.appendChild(tip);var tipOn=false;
function positionTip(x,y){
  var w=560,h=200,left=x+16,top=y+14;
  if(left+w>window.innerWidth-8)left=x-w-16;
  if(top+h>window.innerHeight-8)top=Math.max(8,y-h-14);
  tip.style.left=Math.max(8,left)+'px';tip.style.top=Math.max(8,top)+'px';
}
function showTip(el,x,y){
  var key=el.getAttribute('data-v3s'),month=el.getAttribute('data-v3m')||UI.macro;
  var s=V4.series[key];if(!s)return;
  var lab=el.getAttribute('data-v3l')||key;
  tip.innerHTML='<div class="v3-th"><span>'+esc(lab)+' · 近12个月</span><span>'+esc(month)+'</span></div>'+v3bars(v3series(key,month,12),key);
  tip.style.display='block';tipOn=true;positionTip(x,y);
}
function hideTip(){tip.style.display='none';tipOn=false}
document.addEventListener('mouseover',function(e){
  var el=e.target.closest&&e.target.closest('[data-v3s]');if(!el)return;showTip(el,e.clientX,e.clientY);
});
document.addEventListener('mousemove',function(e){if(tipOn)positionTip(e.clientX,e.clientY)});
document.addEventListener('mouseout',function(e){
  var el=e.target.closest&&e.target.closest('[data-v3s]');if(el)hideTip();
});
window.addEventListener('scroll',hideTip,true);

function v3cell(key,label,extra){
  var s=V4.series[key]||{};
  var v=v3raw(key,UI.macro), vm=UI.macro, lagged=false;
  /* 滞后发布指标：当月未出时回退到上月真实值，并在标签后标注月份 */
  if((v==null||v==='')&&s.lag){
    for(var k=1;k<=2;k++){
      var pm=addMonth(UI.macro,-k), pv=v3raw(key,pm);
      if(pv!=null&&pv!==''){v=pv;vm=pm;lagged=true;break;}
    }
  }
  var lab=esc(label)+(lagged?'<i class="v3-lag">（'+parseInt(vm.slice(5),10)+'月）</i>':'');
  if(s.quarter&&typeof v3q==='function'){
    var qk=v3q(UI.macro);
    lab=esc(label)+'<i class="v3-lag">（'+qk.slice(0,4)+'Q'+Math.ceil(parseInt(qk.slice(5),10)/3)+'）</i>';
  }
  var clsUp=(s.pct&&isFinite(parseFloat(v)))?cls(v):'';
  if(/Pct$/.test(key)&&isFinite(parseFloat(v))){
    var q=parseFloat(v);
    clsUp=(q<=25?'q1':(q<75?'q2':'q3'));
  }
  return '<div class="v3cell'+(extra||'')+'" data-v3s="'+key+'" data-v3m="'+vm+'" data-v3l="'+esc(label)+'">'+
    '<div class="v3k">'+lab+'</div><div class="v3v '+clsUp+'">'+v3fmt(key,v)+'</div></div>';
}

/* 时间选择：只显示月份，不带涨跌幅 */
renderMacroSide=function(){
  var ms=MONTHS.slice().reverse(),h='',yr='';
  ms.forEach(function(m){
    var y=m.slice(0,4)+' 年';
    var tag=(m===MONTHS[MONTHS.length-1])?'<em class="v3new">最新</em>':'';
    h+=sideItem('<b>'+m+'</b>'+tag,'',UI.macro===m,'m',m);
  });
  var el=$('#macroList');if(el)el.innerHTML=h;
  var c=$('#macroCnt');if(c)c.textContent=ms.length+' 期';
  var n=$('#cntMacro');if(n)n.textContent=ms.length;
};

renderMacro=function(){
  var m=UI.macro;
  var d=$('#macroDate');if(d)d.value=m;
  var td=$('#topMacroDate');if(td)td.value=m;
  var b=$('#macroBadge');if(b)b.textContent=m;
  var h='';

  /* 四阶段矩阵 */
  h+='<div class="card"><div class="card-h"><span class="cno">1.0</span><span class="ct">四阶段参照矩阵</span>'+
    '<span class="ch-note">参考框架 · GDP/PPI/CPI/M1/M2 变化（以年计）</span></div><div class="card-b">'+
    '<div class="tbl-wrap"><table><thead><tr><th>市场大周期</th><th>经济情况</th><th>流动性</th><th>估值</th><th>时间周期</th><th>策略</th></tr></thead><tbody>'+
    (SEED.phaseMatrix||[]).map(function(x){
      var on=(x.phase==='衰退');
      return '<tr'+(on?' class="v3-phase-on"':'')+'><td><b>'+esc(x.phase)+'</b>'+(on?'<em class="v3-cur">◀ 当前</em>':'')+'</td>'+
        '<td>'+esc(x.economy)+'</td><td>'+esc(x.liquidity)+'</td><td>'+esc(x.valuation)+'</td><td>'+esc(x.cycle)+'</td><td>'+esc(x.strategy)+'</td></tr>';
    }).join('')+'</tbody></table></div>'+
    '<div class="v3-stage">当前研判：经济处于<b>衰退期末 / 复苏期初</b>；利率低、存在通缩迹象（房价、租金、车价、猪肉价格、收入下行）。</div>'+
    '</div></div>';

  h+='<div class="v3-grid">';

  /* 1.1 宏观面 15项 */
  var MK=[['gdp','GDP增速'],['socialFin','社融规模'],['m1','M1增速'],['m2','M2增速'],['lpr','LPR利率'],
    ['shibor','SHIBOR利率'],['cpi','CPI'],['ppi','PPI'],['pmi','PMI'],['cci','消费者心理指数'],
    ['retail','社零同比'],['imp','进口额'],['exp','出口额'],['us30y','美债30年利率'],['fx','美元汇率']];
  h+='<div class="card full"><div class="card-h"><span class="cno">1.1</span><span class="ct">宏观面</span>'+
    '<span class="ch-note">悬停任一数值看近12个月折线图 · '+esc(m)+'</span></div><div class="card-b">'+
    '<div class="v3-metrics">'+MK.map(function(x){return v3cell(x[0],x[1])}).join('')+'</div>'+
    '</div></div>';

  /* 1.2 估值面：5 个板块，全部A股占两行（首行3格：市值/GDP；次行4格：PE/PB及分位） */
  var ROWS=[
    {lab:'全部A股',rows:[
      {cls:'c3',cells:[['allA_mv','A股总市值'],['gdpBase','GDP'],['mvGdp','A股总市值/GDP']]},
      {cls:'c4',cells:[['allA_pe','动态PE'],['allA_pePct','PE百分位'],['allA_pb','PB'],['allA_pbPct','PB百分位']]}
    ]},
    {lab:'上证50',rows:[{cls:'c5',cells:[['sz50_mv','总市值'],['sz50_pe','动态PE'],['sz50_pePct','PE百分位'],['sz50_pb','动态PB'],['sz50_pbPct','PB百分位']]}]},
    {lab:'沪深300',rows:[{cls:'c5',cells:[['hs300_mv','总市值'],['hs300_pe','动态PE'],['hs300_pePct','PE百分位'],['hs300_pb','动态PB'],['hs300_pbPct','PB百分位']]}]},
    {lab:'科创板',rows:[{cls:'c5',cells:[['star_mv','总市值'],['star_pe','动态PE'],['star_pePct','PE百分位'],['star_pb','PB'],['star_pbPct','PB百分位']]}]},
    {lab:'创业板',rows:[{cls:'c5',cells:[['gem_mv','总市值'],['gem_pe','动态PE'],['gem_pePct','PE百分位'],['gem_pb','PB'],['gem_pbPct','PB百分位']]}]}
  ];
  h+='<div class="card full"><div class="card-h"><span class="cno">1.2</span><span class="ct">估值面</span>'+
    '<span class="ch-note">悬停看近12期 · '+esc(m)+'</span></div><div class="card-b">'+
    '<div class="v3-valrows">'+ROWS.map(function(r){
      return '<div class="v3-row"><span class="v3-board">'+esc(r.lab)+'</span><div class="v3-rows">'+
        r.rows.map(function(sr){
          return '<div class="v3-rowcells '+sr.cls+'">'+sr.cells.map(function(x){return v3cell(x[0],x[1])}).join('')+'</div>';
        }).join('')+
        '</div></div>';
    }).join('')+'</div>'+
    '</div></div>';

  /* 1.3 资金面 3项（成交额改为日均） */
  var FK=[['newAccounts','沪市新增开户'],['avgTurnover','日均成交额'],['margin','融资余额']];
  h+='<div class="card full"><div class="card-h"><span class="cno">1.3</span><span class="ct">资金面</span>'+
    '<span class="ch-note">'+esc(m)+'</span></div><div class="card-b"><div class="v3-metrics v3-funds">'+
    FK.map(function(x){return v3cell(x[0],x[1])}).join('')+'</div>'+
    '</div></div>';

  /* 1.4 政策面 */
  var pol=(V4.policy[m]||[]);
  h+='<div class="card full"><div class="card-h"><span class="cno">1.4</span><span class="ct">政策面</span>'+
    '<span class="ch-note">国家层面重要会议定调 · '+esc(m)+'</span></div><div class="card-b">'+
    (pol.length?('<div class="v3-news">'+pol.map(function(n){
      return '<a href="'+esc(n.url)+'" target="_blank" rel="noopener"><span class="wd">'+esc(n.date)+'</span><span>'+esc(n.title)+' <i>· '+esc(n.source)+'</i></span></a>'+
        (n.note?'<div class="v3-newnote">'+esc(n.note)+'</div>':'');
    }).join('')+'</div>'):'<div class="v3-none">无</div>')+
    '</div></div>';

  /* 1.5 市场表现 */
  var pf=V4.perf[m]||{},top=pf.top||[];
  h+='<div class="card full"><div class="card-h"><span class="cno">1.5</span><span class="ct">市场表现</span>'+
    '<span class="ch-note">'+esc(m)+' · 热门概念手动填写</span></div><div class="card-b">'+
    '<div class="v3-metrics v3-perf2">'+
      '<div class="v3cell pf-wide"><div class="v3k">热门概念（手动填写）</div><input class="v3-in" data-k="concept" data-scope="m:'+m+'" value="'+esc((DB.macro[m]||{}).concept||pf.concept||'')+'" placeholder="填写当月热门概念"></div>'+
      '<div class="v3cell pf-a" title="申万一级行业指数月度区间涨幅（Wind/iFinD公开月报，末交易日收盘口径）"><div class="v3k">涨幅最大一级行业</div><div class="pfa-name">'+esc(pf.sec1||'—')+'</div><div class="pfa-chg '+cls(pf.sec1chg)+'">'+((pf.sec1chg!=null)?pct(pf.sec1chg):'—')+'</div></div>'+
      '<div class="v3cell pf-a" title="二级行业：申万二级行业指数当月涨跌幅（同花顺iFinD 801xxx.SL，取冠军一级行业内涨幅第一）"><div class="v3k">涨幅最大二级行业</div><div class="pfa-name">'+esc(pf.sec2||'—')+'</div><div class="pfa-chg '+cls(pf.sec2chg)+'">'+((pf.sec2chg!=null)?pct(pf.sec2chg):'—')+'</div></div>'+
      '<div class="v3cell pf-a" title="概念板块：仅同花顺概念指数口径；无对应月度数据时留空"><div class="v3k">涨幅最大概念板块</div>'+(pf.cptop?('<div class="pfa-name">'+esc(pf.cptop)+'</div><div class="pfa-chg '+cls(pf.cptopchg)+'">'+((pf.cptopchg!=null)?pct(pf.cptopchg):'—')+'</div>'):'<div class="pfa-name" style="font-size:12px;color:var(--faint);font-weight:400">无同花顺口径数据</div><div class="pfa-chg" style="font-size:14px;color:var(--faint)">—</div>')+'</div>'+
    '</div>'+
    '<div class="tbl-t" style="margin-top:12px">当月涨幅 TOP10 个股（按涨幅降序）</div>'+
    (top.length?('<div class="tbl-wrap"><table class="v3-top"><thead><tr><th>#</th><th>代码</th><th>名称</th><th>当月涨幅</th><th>核心概念</th></tr></thead><tbody>'+
      top.map(function(x,i){var c=x.chg,ct=(c==null?'—':(typeof c==='number'?pct(c):esc(c))),cc=(typeof c==='number'?cls(c):'');return '<tr><td>'+(i+1)+'</td><td>'+esc(x.code||'—')+'</td><td><b>'+esc(x.name||'—')+'</b></td><td class="'+cc+'">'+ct+'</td><td>'+esc(x.concept||'')+'</td></tr>'}).join('')+
      '</tbody></table></div>'):'<div class="v3-none">该月个股榜单待回溯</div>')+
    '<textarea class="v3-note" data-k="noteMine" data-scope="m:'+m+'" rows="2" placeholder="我的月度批注（只存本机，支持 ⌘Z 撤销）…">'+esc((DB.macro[m]||{}).noteMine||'')+'</textarea>'+
    '</div></div>';

  h+='</div>';

  /* 页尾：口径与数据来源（小字，正文不重复） */
  h+='<div class="v3-src"><b>口径与数据来源</b><br>'+
    [
      '<i>宏观面</i>：国家统计局 / 央行 / 海关总署 / 中国外汇交易中心 / 美联储，经同花顺 iFinD EDB 取月末值；汇率＝离岸人民币 USDCNH 月末收盘，社融＝单月增量。社零 1 月不单独公布、2 月为 1-2 月累计同比。',
      '<i>估值面</i>：总市值取沪深北交易所官网月末最后交易日（iFinD 交叉校验），全部A股＝沪主板A＋B＋科创板＋深主板A＋B＋创业板A＋北交所；PE/PB 取中证全指 000985、上证50 000016、沪深300 000300、科创50 000688、创业板指 399006，PE-TTM / PB-LF；分位＝上市以来区间位置（0-25% 绿 / 25-75% 黄 / 75-100% 红）。市值/GDP＝全部A股总市值 ÷ 2025 年现价 GDP 140.19 万亿。',
      '<i>资金面</i>：开户＝沪市新增账户当月值；日均成交额＝沪深两市月成交额 ÷ 当月交易日数；融资余额＝沪深两市月末值。',
      '<i>市场表现</i>：一级 / 二级行业＝申万行业指数 801xxx.SL 当月涨幅第一（二级跨一级行业全市场比对）；概念板块＝同花顺概念指数；TOP10＝通达信前复权区间涨幅，已剔除北交所与当月新股。',
      '悬停任一数值，可看以选中月为终点的滚动 12 个月折线图（季度指标为近 4 个季度）。'
    ].map(function(x){return '· '+x}).join('<br>')+
    '<div class="v3-ver">DAILY STOCK MARKET v1.1 · 宏观月度 '+MONTHS.length+' 期（'+MONTHS[0]+' → '+MONTHS[MONTHS.length-1]+'） · 行情截至 '+((typeof mv3LatestKey==='function'&&mv3LatestKey())||'—')+' · 版 '+BUILD+' · 历史数据仅存本机浏览器，建议定期导出备份</div>'+
    '</div>';

  $('#macroBody').innerHTML=h;
  var fm=$('#footMeta');if(fm)fm.innerHTML='';
  hideTip();
};

(function(){
  MONTHS.forEach(function(m){if(!DB.macro[m])DB.macro[m]={month:m,date:m+'-01'}});
  var _n=new Date(),_cur=_n.getFullYear()+'-'+String(_n.getMonth()+1).padStart(2,'0');
  var _last=MONTHS[MONTHS.length-1];
  UI.macro=(_last>=_cur)?addMonth(_cur,-1):_last;
  var t=document.querySelector('#v-macro .side-h .t');
  if(t)t.innerHTML='时间选择 <small id="macroCnt"></small>';
  var sub=document.querySelector('#v-macro .side-h .d');
  if(sub)sub.textContent='按月倒序 · 点击翻阅';
  renderMacroSide();renderMacro();
})();
})();



})();


/* ===== 市场数据 · 自定义日期选择器 ===== */
function curYM(){var n=new Date();return n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')}
function syncMacroFromDate(d){
  var mm=d.slice(0,7),c=curYM();
  if(mm>=c)mm=addMonth(c,-1);              /* 当月未过完 -> 取上月 */
  if(DB.macro[mm]){
    UI.macro=mm;
    var t=$('#topMacroDate');if(t)t.value=mm;
    var b=$('#macroBadge');if(b)b.textContent=mm;
  }
}
function setMktDate(d){
  UI.market=d;
  if(!DB.market[d])DB.market[d]={date:d};
  var el=$('#marketDate');if(el)el.value=d;
  if(window.mktDpLabel)window.mktDpLabel();
  if(window.__ensureMarketDate){
    var latest=(window.__MANIFEST&&window.__MANIFEST.latestMarketDate)||'';
    var hasInManifest=window.__MANIFEST&&(window.__MANIFEST.marketDates||[]).indexOf(d)>=0;
    var loadTarget=(!hasInManifest && d===todayStr() && latest)?latest:d;
    window.__ensureMarketDate(loadTarget).then(function(){
      renderMarketSide();renderMarket();
      syncMacroFromDate(d);
    });
  } else {
    renderMarketSide();renderMarket();
    syncMacroFromDate(d);
  }
}
(function(){
  var btn=$('#mktDpBtn'),pop=$('#mktDpPop'),txt=$('#mktDpText'),ymEl=$('#mktDpYm'),
      daysEl=$('#mktDpDays'),cntEl=$('#mktDpCnt');
  if(!btn||!pop)return;
  var W=['周日','周一','周二','周三','周四','周五','周六'];
  function pd(d){var a=d.split('-');return new Date(+a[0],+a[1]-1,+a[2])}
  function iso(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
  function lab(){var d=pd(UI.market);
    txt.innerHTML=d.getFullYear()+'年'+(d.getMonth()+1)+'月'+d.getDate()+'日<span class="mktwd">'+W[d.getDay()]+'</span>'}
  var cur=new Date();
  function render(){
    var y=cur.getFullYear(),m=cur.getMonth();
    ymEl.textContent=y+'年'+(m+1)+'月';
    var start=new Date(y,m,1).getDay(),days=new Date(y,m+1,0).getDate(),h='';
    var todayIso=iso(new Date());
    for(var i=0;i<start;i++)h+='<b class="mute"></b>';
    for(var d=1;d<=days;d++){
      var ds=y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
      var has=!!(typeof MV3!=='undefined'&&MV3[ds]),on=(ds===UI.market),isToday=(ds===todayIso);
      var wd=new Date(y,m,d).getDay(),off=(wd===0||wd===6);
      h+='<b data-d="'+ds+'" class="'+(off?'off ':'')+(has?'has ':'')+(isToday?'today ':'')+(on?'on':'')+'">'+d+'</b>';
    }
    daysEl.innerHTML=h;
    var pre=y+'-'+String(m+1).padStart(2,'0');
    var n=Object.keys(typeof MV3!=='undefined'?MV3:{}).filter(function(k){return k.slice(0,7)===pre}).length;
    cntEl.textContent='本月 '+n+' 天有数据';
  }
  btn.addEventListener('click',function(e){
    e.stopPropagation();
    if(pop.hidden){cur=pd(UI.market);render();pop.hidden=false}else{pop.hidden=true}
  });
  pop.addEventListener('click',function(e){
    e.stopPropagation();
    var nav=e.target.getAttribute('data-nav');
    if(nav){
      if(nav==='y-1')cur.setFullYear(cur.getFullYear()-1);
      else if(nav==='y1')cur.setFullYear(cur.getFullYear()+1);
      else if(nav==='m-1')cur.setMonth(cur.getMonth()-1);
      else if(nav==='m1')cur.setMonth(cur.getMonth()+1);
      render();return;
    }
    var d=e.target.getAttribute('data-d');
    if(d){setMktDate(d);pop.hidden=true}
  });
  var todayBtn=$('#mktDpToday');
  if(todayBtn)todayBtn.addEventListener('click',function(e){e.stopPropagation();setMktDate(iso(new Date()));pop.hidden=true});
  document.addEventListener('click',function(){pop.hidden=true});
  window.mktDpLabel=lab;window.mktDpRender=render;
  lab();
})();


/* ================= 市场数据 v3 · 11 板块 ================= */
var MV3={};   /* { 'YYYY-MM-DD': {...} } 由 seedMV3 注入 */

function mv3LatestKey(){ var k=Object.keys((typeof MV3==='object'&&MV3)||{}).sort(); return k.length?k[k.length-1]:''; }
/* 看板默认日：永远落在「今天」；今天还没出行情就沿用最近一个交易日的数据 */
function mv3DefaultDate(){ var t=todayStr(), l=mv3LatestKey(); return (!l||t>=l)?t:l; }
function mv3IsTodayFallback(){ return UI.market===todayStr() && !MV3[UI.market] && !!mv3LatestKey(); }
function mv3d(){
  if(MV3[UI.market]) return MV3[UI.market];
  if(mv3IsTodayFallback()) return MV3[mv3LatestKey()]||null;
  return null;
}
function mv3n(v,dp){ if(v==null||v===''||isNaN(v))return '—'; return Number(v).toFixed(dp==null?2:dp); }
function mv3pct(v){ if(v==null||v==='')return '—'; var n=Number(v); return (n>0?'+':'')+n.toFixed(2)+'%'; }
function mv3cls(v){ if(v==null||v==='')return ''; var n=Number(v); return n>0?'up':(n<0?'down':'') }
function mv3yi(v){ if(v==null||v==='')return '—'; var n=Number(v); return n>=0?'+'+n.toFixed(2):n.toFixed(2); }

/* 迷你折线 */
function mv3line(vals,color,h){
  h=h||46;
  var w=100, arr=(vals||[]).filter(function(x){return x!=null&&!isNaN(x)});
  if(arr.length<2) return '<div class="empty" style="padding:8px 0">数据不足 2 期</div>';
  var mn=Math.min.apply(null,arr), mx=Math.max.apply(null,arr), rg=(mx-mn)||1;
  var pts=arr.map(function(v,i){
    var x=arr.length===1?0:(i/(arr.length-1))*w;
    var y=h-4-((v-mn)/rg)*(h-8);
    return x.toFixed(2)+','+y.toFixed(2);
  }).join(' ');
  var last=pts.split(' ').pop();
  return '<svg class="mini" viewBox="0 0 100 '+h+'" preserveAspectRatio="none">'+
    '<polyline points="'+pts+'" fill="none" stroke="'+color+'" stroke-width="1.6" vector-effect="non-scaling-stroke"/>'+
    '<circle cx="'+last.split(',')[0]+'" cy="'+last.split(',')[1]+'" r="1.8" fill="'+color+'"/></svg>';
}

/* 涨跌分布柱状图 */
function mv3dist(dist){
  if(!dist||!dist.length) return '<div class="empty">无分布数据</div>';
  var mx=Math.max.apply(null,dist.map(function(x){return x.count}))||1;
  return '<div class="dist">'+dist.map(function(x){
    var col = x.side==='up' ? (x.label.indexOf('10')===0?'#f0533f':'#c8473a')
            : x.side==='down' ? (x.label==='>10%'?'#2fa87a':'#3fcf8e') : '#4a5262';
    var hgt=Math.max(2,(x.count/mx)*78);
    return '<div class="bar" title="'+x.label+'：'+x.count+' 家">'+
      '<b>'+x.count+'</b><i style="height:'+hgt+'px;background:'+col+'"></i>'+
      '<span style="color:'+(x.side==='up'?'#c8473a':(x.side==='down'?'#2fa87a':'#5b6273'))+'">'+x.label+'</span></div>';
  }).join('')+'</div>';
}

/* 行业双指标图：净额 + 涨跌幅，按主力净额从低到高 */
function mv3dual(rows){
  if(!rows||!rows.length) return '<div class="empty">无行业数据</div>';
  var arr=rows.slice().sort(function(a,b){return (a.netIn||0)-(b.netIn||0)});
  var mn=Math.max.apply(null,arr.map(function(r){return Math.abs(r.netIn||0)}))||1;
  var mc=Math.max.apply(null,arr.map(function(r){return Math.abs(r.chg||0)}))||1;
  var ma=Math.max.apply(null,arr.map(function(r){return r.amount||0}))||1;
  var h='<div class="hd2"><span>行业</span><span>主力净额</span><span>亿元</span><span>涨跌幅</span><span>%</span><span>成交额</span><span>亿</span></div>';
  h+=arr.map(function(r){
    var nv=r.netIn||0, cv=r.chg||0, av=r.amount||0;
    var nw=Math.max(1.2,(Math.abs(nv)/mn)*50), cw=Math.max(1.2,(Math.abs(cv)/mc)*50);
    var aw=Math.max(1.5,(av/ma)*100);
    var nc=nv>0?'#f0533f':'#3fcf8e', cc=cv>0?'#f0533f':'#3fcf8e';
    return '<div class="hrow" title="'+esc(r.name)+'｜主力净额 '+mv3yi(nv)+' 亿｜涨跌 '+mv3pct(cv)+'｜成交 '+mv3n(av,0)+' 亿">'+
      '<span class="n">'+esc(r.name)+'</span>'+
      '<span class="b"><i style="left:'+(nv>=0?50:50-nw)+'%;width:'+nw+'%;background:'+nc+'"></i></span>'+
      '<span class="v" style="color:'+nc+'">'+mv3yi(nv)+'</span>'+
      '<span class="b"><i style="left:'+(cv>=0?50:50-cw)+'%;width:'+cw+'%;background:'+cc+'"></i></span>'+
      '<span class="v" style="color:'+cc+'">'+mv3pct(cv)+'</span>'+
      '<span class="b"><i style="left:0;width:'+aw+'%;background:#3d5a80"></i></span>'+
      '<span class="v" style="color:var(--muted)">'+mv3n(av,0)+'</span></div>';
  }).join('');
  return '<div>'+h+'</div>';
}

/* 通用表格 */
function mv3table(cols,rows,cls){
  if(!rows||!rows.length) return '<div class="empty">无数据</div>';
  var th=cols.map(function(c){return '<th'+(c.num?' class="num"':'')+'>'+c.t+'</th>'}).join('');
  var tb=rows.map(function(r){
    return '<tr>'+cols.map(function(c){
      var v=c.f?c.f(r):r[c.k];
      return '<td'+(c.num?' class="num"':'')+(c.cls?' style="color:'+c.cls(r)+'"':'')+'>'+(v==null?'—':v)+'</td>';
    }).join('')+'</tr>';
  }).join('');
  return '<div class="tbl-wrap'+(cls?' '+cls:'')+'"><table class="tbl"><thead><tr>'+th+'</tr></thead><tbody>'+tb+'</tbody></table></div>';
}

/* --- 1 账户全景（LY / HS / SS · 汇总默认 · 净资产手填 · 近20交易日倒算） --- */
function mv3Expr(v){
  var t=String(v==null?'':v).replace(/[,，\s¥￥]/g,'').replace(/万/g,'');
  if(t==='')return null;
  if(!/^[0-9+\-*/().]+$/.test(t))return null;
  try{ var r=Function('"use strict";return('+t+')')(); return (typeof r==='number'&&isFinite(r))?r:null; }catch(e){ return null; }
}
function mv3QCode(c){
  c=String(c||'').replace(/[^0-9]/g,'');
  if(!c)return '';
  if(/^(6|9)/.test(c))return 'sh'+c;
  if(/^(4|8)/.test(c))return 'bj'+c;
  return 'sz'+c;
}
var MV3ACCD=[], MV3ACCPX={}, MV3ACCNAME={};
function mv3AccClose(code,dt){
  var a=MV3ACCPX[String(code||'').replace(/[^0-9]/g,'')], i=MV3ACCD.indexOf(dt);
  if(!a||i<0)return null;
  var v=a[i]; return (v==null||v==='')?null:Number(v);
}
function mv3AccName(code){ return MV3ACCNAME[String(code||'').replace(/[^0-9]/g,'')]||null; }
var ACC_KEY='ashare_mv3_account_v1';
function saveDB(){
  if(window.__scheduleShardSave) window.__scheduleShardSave('market');
}
/* 账户数组：旧「账户一二三」迁移为 LY / HS / SS；操作统一放 d.account.ops */
function mv3AccList(d){
  if(!d)return [];
  d.account=d.account||{};
  var A=d.account.accounts, nm=['LY','HS','SS'];
  if(!A||!A.length){
    var prev=mv3PrevAcc(d), src=(prev&&prev.length)?prev:null;
    if(src){
      A=JSON.parse(JSON.stringify(src));
      A.forEach(function(a){
        a.pnl=null; a.transfer=0; a.netAsset=null; a.ops=[];
        /* 新交易日：现金/负债结转；昨收=上一交易日收盘；今日收盘待抓 */
        (a.holdings||[]).forEach(function(r){ r.prevClose=r.close; r.close=null; });
      });
    }else{
      var o=d.account;
      if(o.holdings||o.netAsset!=null||o.pnl!=null){
        A=[{name:'LY',netAsset:o.netAsset!=null?o.netAsset:null,pnl:o.pnl,transfer:o.transfer,holdings:o.holdings||[]},
           {name:'HS'},{name:'SS'}];
      }else{
        A=[{name:'LY'},{name:'HS'},{name:'SS'}];
      }
    }
    d.account.accounts=A;
  }
  while(A.length<3)A.push({name:nm[A.length]||('账户'+(A.length+1))});
  A.forEach(function(a,i){
    if(!a.name||/^账户[一二三123]$/.test(String(a.name)))a.name=nm[i]||String(a.name);
    delete a.initNA;
  });
  if(!Array.isArray(d.account.ops)){
    var g=[];
    A.forEach(function(a,i){(a.ops||[]).forEach(function(o){var q=JSON.parse(JSON.stringify(o));q.acc=i;g.push(q)});a.ops=[];});
    d.account.ops=g;
  }
  return A;
}
/* 上一交易日各账户（仅用于取持仓模板，不再自动滚净资产） */
function mv3PrevAcc(d){
  var ds=Object.keys(MV3).sort(), i=ds.indexOf(d.date);
  for(var q=i-1;q>=0;q--){
    var pa=MV3[ds[q]]&&MV3[ds[q]].account;
    if(!pa)continue;
    if(pa.accounts&&pa.accounts.length)return pa.accounts;
    if(pa.netAsset!=null||(pa.holdings&&pa.holdings.length))return [{netAsset:pa.netAsset,holdings:pa.holdings||[]}];
  }
  return [];
}
function mv3CalcAcc(a,ai,d){
  ai=Number(ai)||0; d=d||{};
  var gops=((d.account||{}).ops)||[];
  var hold=a.holdings||[], holdVal=0, stockPnl=0, cumPnl=0, noPx=0;
  var buyBy={}, sellBy={};
  gops.forEach(function(o){
    if(Number(o.acc)!==ai)return;
    var cc=String(o.code||'').replace(/[^0-9]/g,''); if(!cc)return;
    var q=Number(o.qty)||0, p=Number(o.price)||0, t=String(o.type||'');
    if(/卖|减|清/.test(t)){(sellBy[cc]=sellBy[cc]||[]).push({q:q,p:p,pc:Number(o.prevClose)||0});}
    else{(buyBy[cc]=buyBy[cc]||[]).push({q:q,p:p});}
  });
  var seen={};
  hold.forEach(function(r){
    var q=Number(r.qty)||0, c=Number(r.close)||0, pc=Number(r.prevClose)||0, cost=Number(r.cost)||0;
    var cc=String(r.code||'').replace(/[^0-9]/g,''); seen[cc]=1;
    if(!c)noPx++;
    holdVal+=q*c/10000;
    if(cost>0)cumPnl+=(c-cost)*q/10000;
    var bq=0,sq=0;
    (buyBy[cc]||[]).forEach(function(x){bq+=x.q});
    (sellBy[cc]||[]).forEach(function(x){sq+=x.q});
    var base=q-bq+sq;   /* 昨日持仓 = 当前股数 − 今日买入 + 今日卖出 */
    if(base>0&&pc>0&&c>0)stockPnl+=base*(c-pc)/10000;
    (buyBy[cc]||[]).forEach(function(x){if(c>0)stockPnl+=x.q*(c-x.p)/10000});      /* 买入: 收盘−买入价 */
    (sellBy[cc]||[]).forEach(function(x){if(pc>0)stockPnl+=x.q*(x.p-pc)/10000});     /* 卖出: 卖出价−昨收 */
  });
  /* 当日清仓标的（已从 holdings 移除）补计卖出盈亏 */
  Object.keys(sellBy).forEach(function(cc){
    if(seen[cc])return;
    sellBy[cc].forEach(function(x){
      var pc=x.pc||mv3AccClose(cc,(function(){var ds=Object.keys(MV3).sort(),i=ds.indexOf(d.date);return i>0?ds[i-1]:null})());
      if(pc>0&&x.q>0)stockPnl+=x.q*(x.p-pc)/10000;
    });
  });
  /* 融资买入：仅对尚未过账到 liability 的操作临时预览累加，防止已过账重复计息/计负债 */
  var marginAdd=0;
  gops.forEach(function(o){ if(Number(o.acc)===ai&&!o.settled&&/融资/.test(String(o.type||'')))marginAdd+=(Number(o.qty)||0)*(Number(o.price)||0)/10000; });
  var cash=Number(a.cash)||0, liab=(Number(a.liability)||0)+marginAdd;
  var totalAsset=holdVal+cash;
  var hasBS=(a.cash!=null&&a.cash!=='')||(a.liability!=null&&a.liability!=='');
  var na=hasBS?(totalAsset-liab):((a.netAsset!=null&&a.netAsset!=='')?Number(a.netAsset):null);
  var cashDisp=cash, liabDisp=liab;
  if(!hasBS&&na!=null){
    var _diff=totalAsset-na;
    if(_diff>=0){liabDisp=_diff;cashDisp=0;}else{liabDisp=0;cashDisp=-_diff;}
    totalAsset=holdVal+cashDisp;
  }
  var hasOps=gops.some(function(o){return Number(o.acc)===ai});
  var pnlAuto=stockPnl;
  var pnl=(a.pnl!=null&&a.pnl!=='')?Number(a.pnl):pnlAuto;
  var transfer=(a.transfer!=null&&a.transfer!=='')?Number(a.transfer):0;
  return {holdVal:holdVal,cash:cashDisp,liability:liabDisp,totalAsset:totalAsset,
          stockPnl:stockPnl,cumPnl:cumPnl,pnl:pnl,pnlAuto:pnlAuto,
          transfer:transfer,na:na,hasOps:hasOps,hasBS:hasBS,noPx:noPx,
          position:(na&&na!==0)?(holdVal/na*100):null,
          roe:(na&&na!==0&&pnl!=null)?(pnl/na*100):null};
}
/* ===== 近20交易日倒算：按持仓的每日涨跌反推净资产 / 盈亏 / 仓位 / ROE ===== */
function mv3AccDay(dt,prev,A){
  return A.map(function(a){
    var hv=0,pnl=0,ok=true,any=false;
    (a.holdings||[]).forEach(function(r){
      var q=Number(r.qty)||0, c=mv3AccClose(r.code,dt), pc=mv3AccClose(r.code,prev);
      if(c!=null){hv+=q*c/10000;any=true}
      if(q&&c!=null&&pc!=null)pnl+=(c-pc)*q/10000;
      else if(q&&c!=null&&pc==null)ok=false;
    });
    return {hv:hv,pnl:any?(ok?pnl:null):null};
  });
}
var ACCHD=["2026-11-12","2026-11-13","2026-11-16","2026-11-17","2026-11-18","2026-11-19","2026-11-20","2026-11-23","2026-11-24","2026-11-25","2026-11-26","2026-11-27","2026-11-30","2026-12-01","2026-12-02","2026-12-03","2026-12-04","2026-12-07","2026-12-08","2026-12-09","2026-12-10"];
var ACCHP={"688981":[111.72,110.5,106.44,113.45,115.1,122.25,125.46,121.6,126.51,122.0,116.5,134.42,135.68,131.0,132.09,130.0,129.25,127.28,128.9,130.5,127.0],"603259":[150.34,146.3,144.41,146.07,144.11,144.39,140.8,146.55,144.3,142.79,147.0,153.99,153.5,150.99,149.8,152.3,152.35,152.56,155.92,149.66,147.18],"588000":[1.381,1.354,1.282,1.294,1.322,1.344,1.3,1.298,1.319,1.254,1.233,1.447,1.499,1.451,1.477,1.459,1.442,1.401,1.448,1.463,1.47]};
function mv3AccSeries(d){
  var S={na:[],ta:[],hv:[],pnl:[],pos:[],roe:[],dates:[]};
  var realDates=Object.keys(MV3||{}).sort().filter(function(dt){
    if(String(dt)>String(d.date))return false;
    var acc=MV3[dt]&&MV3[dt].account;
    var list=acc&&acc.accounts;
    return list&&list.length&&list.some(function(a){return a&&a.holdings&&a.holdings.length&&(a.cash!=null||a.liability!=null);});
  });
  var firstReal=realDates.length?realDates[0]:'9999-99-99';
  /* 1. 历史倒推段（仅补齐真实账本起始日之前，如 12-01 ~ 12-07） */
  var baseDoc=realDates.length?MV3[realDates[0]]:d;
  var baseA=mv3AccList(baseDoc);
  var qty={}, cash0=0, liab0=0;
  baseA.forEach(function(a){
    cash0+=Number(a.cash)||0; liab0+=Number(a.liability)||0;
    (a.holdings||[]).forEach(function(r){
      var c=String(r.code||'').replace(/[^0-9]/g,''); if(!c)return;
      qty[c]=(qty[c]||0)+(Number(r.qty)||0);
    });
  });
  if(Object.keys(qty).length){
    var hvAt=function(i){var h=0;for(var c in qty){var ar=ACCHP[c];if(ar&&ar[i]!=null)h+=qty[c]*ar[i]/10000;}return h};
    for(var i=1;i<ACCHD.length;i++){
      if(String(ACCHD[i])>=firstReal||String(ACCHD[i])>String(d.date))break;
      var hv=hvAt(i), ta=hv+cash0, na=ta-liab0, pnl=hv-hvAt(i-1);
      S.dates.push(ACCHD[i]); S.hv.push(hv); S.ta.push(ta); S.na.push(na);
      S.pnl.push(pnl); S.pos.push(na?hv/na*100:null); S.roe.push(na?pnl/na*100:null);
    }
  }
  /* 2. 真实逐日账本段（12-08 起及以后每一交易日，含最新当日） */
  realDates.forEach(function(dt){
    var doc=(dt===d.date)?d:MV3[dt];
    var list=(doc.account&&doc.account.accounts)||[];
    var hv=0, ta=0, na=0, pnl=0, hasNA=false;
    list.forEach(function(a,idx){
      var c=mv3CalcAcc(a,idx,doc);
      hv+=c.holdVal; ta+=c.totalAsset;
      if(c.na!=null){na+=c.na;hasNA=true;}
      if(c.pnl!=null)pnl+=c.pnl;
    });
    if(!hasNA)return;
    S.dates.push(dt); S.hv.push(hv); S.ta.push(ta); S.na.push(na);
    S.pnl.push(pnl); S.pos.push(na?hv/na*100:null); S.roe.push(na?pnl/na*100:null);
  });
  return S;
}
function mv3MergeHoldings(A){
  var m={},order=[];
  (A||[]).forEach(function(a,ai){
    (a.holdings||[]).forEach(function(r){
      var c=String(r.code||'').replace(/[^0-9]/g,''); if(!c)return;
      if(!m[c]){m[c]={code:c,name:'',qty:0,costSum:0,costQty:0,close:null,prevClose:null,accs:[]};order.push(c);}
      var x=m[c], q=Number(r.qty)||0, cost=Number(r.cost);
      x.qty+=q;
      if(cost>0){x.costSum+=cost*q;x.costQty+=q;}
      if(x.close==null&&r.close!=null&&r.close!=='')x.close=Number(r.close);
      if(x.prevClose==null&&r.prevClose!=null&&r.prevClose!=='')x.prevClose=Number(r.prevClose);
      if(!x.name&&r.name)x.name=r.name;
      var nm=a.name||['LY','HS','SS'][ai]||'';
      if(nm&&x.accs.indexOf(nm)<0)x.accs.push(nm);
    });
  });
  return order.map(function(c){var x=m[c];x.cost=x.costQty>0?(x.costSum/x.costQty):null;return x})
    .sort(function(a,b){return (b.qty*(b.close||0))-(a.qty*(a.close||0))});
}

function mv3sec1(d){
  var A=mv3AccList(d), P=mv3PrevAcc(d);
  if(typeof UI!=='undefined'&&UI._accTab==null)UI._accTab=A.length;   /* 默认汇总 */
  var tab=(typeof UI!=='undefined'&&UI._accTab!=null)?UI._accTab:A.length;
  if(tab>A.length)tab=A.length;
  var y=(function(v,dp){ if(v==null||isNaN(v))return '—'; return (v>0?'+':'')+Number(v).toFixed(dp==null?1:dp); });
  var gops=d.account.ops||[];
  var hasOpsFor=function(i){return gops.some(function(o){return Number(o.acc)===i})};

  var tabs='<div class="acctabs">';
  A.forEach(function(a,i){ tabs+='<button class="acctab'+(i===tab?' on':'')+'" data-atab="'+i+'">'+esc(a.name||('账户'+(i+1)))+'</button>'; });
  tabs+='<button class="acctab'+(tab===A.length?' on':'')+'" data-atab="'+A.length+'">汇总</button></div>';

  var body='';
  if(tab<A.length){
    var a=A[tab], c=mv3CalcAcc(a,tab,d);
    a.netAsset=c.na;
    var hold=a.holdings||[];
    var kpi=function(label,valHtml,unit,sub,cls){
      return '<div class="kpi"><div class="k">'+label+'</div><div class="v" '+(cls?'style="color:'+cls+'"':'')+'>'+valHtml+(unit?'<span class="u">'+unit+'</span>':'')+'</div>'+(sub?'<div class="sub">'+sub+'</div>':'')+'</div>';
    };
    var inp=function(key,val,ph){
      return '<input class="accin" data-acc="'+tab+':'+key+'" value="'+(val==null?'':val)+'" placeholder="'+(ph||'填写')+'" inputmode="text">';
    };
    body+='<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">';
    body+=kpi('总资产','<span data-out="ta">'+mv3n(c.totalAsset,1)+'</span>','万','= 持仓市值 + 现金','var(--gold)');
    body+=kpi('净资产','<span data-out="na">'+mv3n(c.na,1)+'</span>','万','= 总资产 − 负债','var(--gold)');
    body+=kpi('当日盈亏','<span data-out="pnl">'+y(c.pnl,1)+'</span>','万','买入:(收盘−买入价)×股数 · 卖出:(卖出价−昨收)×股数',c.pnl>0?'#f0533f':(c.pnl<0?'#3fcf8e':'var(--ink)'));
    body+=kpi('银证转账','<span data-out="tr">'+(a.transfer?y(a.transfer,1):'—')+'</span>','万','在「汇总」标签的账户清单中调整');
    body+=kpi('持仓市值','<span data-out="hv">'+mv3n(c.holdVal,1)+'</span>','万','= Σ 股数 × 收盘价');
    body+=kpi('现金',inp('cash',a.cash,'手填，支持算式'),'万','可用资金 · 自动保存');
    body+=kpi('负债',inp('liability',a.liability,'手填，支持算式'),'万','融资负债（含利息） · 自动保存');
    body+=kpi('仓位','<span data-out="pos">'+(c.position==null?'—':mv3n(c.position,1))+'</span>','%','持仓市值 ÷ 净资产');
    body+=kpi('净资产收益率','<span data-out="roe" '+(c.roe!=null?'style="color:'+(c.roe>0?'#f0533f':'#3fcf8e')+'"':'')+'>'+(c.roe==null?'—':y(c.roe,1))+'</span>','%','当日盈亏 ÷ 净资产');
    body+=kpi('持仓累计盈亏','<span data-out="cum" style="color:'+(c.cumPnl>0?'#f0533f':(c.cumPnl<0?'#3fcf8e':'var(--ink)'))+'">'+y(c.cumPnl,1)+'</span>','万','= Σ(收盘−成本)×股数');
    body+=kpi('收盘价来源','<span style="font-size:12px;color:var(--muted)">自动抓取</span>','',
      c.noPx?('<span style="color:#f0b429">'+c.noPx+' 只缺收盘价</span>'):'股票 / ETF 按代码逐日匹配');
    body+='</div>';

    /* 持仓明细 */
    var hrows=hold.map(function(r,ix){
      var mv=(Number(r.qty)||0)*(Number(r.close)||0)/10000;
      var dp=(Number(r.close)||0)-(Number(r.prevClose)||0);
      var dayP=dp*(Number(r.qty)||0)/10000;
      var cumP=((Number(r.close)||0)-(Number(r.cost)||0))*(Number(r.qty)||0)/10000;
      var col=function(v){return v>0?'#f0533f':(v<0?'#3fcf8e':'var(--muted)')};
      return '<tr>'+
        '<td contenteditable="true" data-acc="'+tab+':h:'+ix+'" data-k="code">'+esc(r.code||'')+'</td>'+
        '<td contenteditable="true" data-acc="'+tab+':h:'+ix+'" data-k="name">'+esc(r.name||'')+'</td>'+
        '<td class="num" contenteditable="true" data-acc="'+tab+':h:'+ix+'" data-k="qty">'+(r.qty==null?'':r.qty)+'</td>'+
        '<td class="num" contenteditable="true" data-acc="'+tab+':h:'+ix+'" data-k="cost">'+(r.cost==null?'':r.cost)+'</td>'+
        '<td class="num" contenteditable="true" data-acc="'+tab+':h:'+ix+'" data-k="close">'+(r.close==null?'':r.close)+'</td>'+
        '<td class="num" contenteditable="true" data-acc="'+tab+':h:'+ix+'" data-k="prevClose">'+(r.prevClose==null?'':r.prevClose)+'</td>'+
        '<td class="num">'+mv3n(mv,1)+'</td>'+
        '<td class="num" style="color:'+col(dayP)+'">'+(dayP===0?'—':y(dayP))+'</td>'+
        '<td class="num" style="color:'+col(cumP)+'">'+(cumP===0?'—':y(cumP))+'</td>'+
        '<td class="del" data-adel="'+tab+':h:'+ix+'" title="删除该行">×</td></tr>';
    }).join('');
    body+='<div style="margin-top:12px"><div style="font-size:11px;color:var(--muted);margin-bottom:6px">持仓明细 · ETF 份额即股数；代码/股数/成本可直接改，收盘价与昨收按代码自动匹配（也可手改）</div>'+
      '<div class="tbl-wrap"><table class="stocktbl acctbl"><thead><tr><th>代码</th><th>名称</th><th>持股数</th><th>成本</th><th>收盘价</th><th>昨收</th><th>市值(万)</th><th>当日盈亏(万)</th><th>累计盈亏(万)</th><th></th></tr></thead><tbody>'+
      (hrows||'<tr><td colspan="10" style="text-align:center;color:var(--muted);font-size:11px;padding:12px">暂无持仓，点下方「新增持仓」</td></tr>')+
      '</tbody></table></div><div class="addrow" data-aadd="'+tab+':h">＋ 新增持仓</div></div>';
    body+='<div class="accnote">金额单位「万」，支持算式：<code>12.5+3.2-1</code> 直接输入，失焦自动计算并保存。总资产 = 持仓市值 + 现金，净资产 = 总资产 − 负债；现金/负债可直接改。当日盈亏：原持仓 =(收盘−昨收)×股数，当日买入 =(收盘−买入价)×股数，当日卖出 =(卖出价−昨收)×股数。当日操作请在「汇总」标签填写；融资买入需在对应账户「负债」中同步增加买入金额。</div>';
  }else{
    /* 汇总 */
    var tot={na:0,hv:0,pnl:0,ta:0,cash:0,liab:0,hasNA:false};
    var rows=A.map(function(a,i){
      var c=mv3CalcAcc(a,i,d);
      if(c.na!=null){tot.na+=c.na;tot.hasNA=true}
      tot.hv+=c.holdVal; tot.ta+=c.totalAsset; tot.cash+=c.cash; tot.liab+=c.liability;
      if(c.pnl!=null)tot.pnl+=c.pnl;
      return {name:a.name||('账户'+(i+1)),pnl:c.pnl,transfer:c.transfer,na:c.na,ta:c.totalAsset,hv:c.holdVal,cash:c.cash,liab:c.liability,pos:c.position,roe:c.roe};
    });
    var tpos=tot.hasNA&&tot.na!==0?(tot.hv/tot.na*100):null;
    var troe=tot.hasNA&&tot.na!==0?(tot.pnl/tot.na*100):null;
    var S=mv3AccSeries(d);
    var skpi=function(label,val,unit,color,sub,vals){
      var v=(vals||[]).filter(function(x){return x!=null&&!isNaN(x)}).map(function(x){return Math.round(x*100)/100});
      var dts=((S&&S.dates)||[]).slice(-v.length);
      var attr=v.length>=2?' data-series="'+esc(JSON.stringify(v))+'" data-sdates="'+esc(JSON.stringify(dts))+'" title="点击查看 '+v.length+' 个交易日走势"':' title="历史数据不足 2 个交易日"';
      return '<div class="kpi"'+attr+'><div class="k">'+label+'</div><div class="v" '+(color?'style="color:'+color+'"':'')+'>'+val+(unit?'<span class="u">'+unit+'</span>':'')+'</div><div class="sub">'+sub+'</div></div>';
    };
    body+='<div class="kpis" style="grid-template-columns:repeat(6,minmax(0,1fr))">';
    body+=skpi('当日盈亏',y(tot.pnl,1),'万',tot.pnl>0?'#f0533f':(tot.pnl<0?'#3fcf8e':'var(--ink)'),'三账户合计 · 点击查看走势',S.pnl);
    body+=skpi('总资产',mv3n(tot.ta,1),'万','var(--gold)','持仓市值 + 现金 · 点击查看走势',S.ta);
    body+=skpi('总净资产',tot.hasNA?mv3n(tot.na,1):'—','万','var(--gold)','总资产 − 负债 · 点击查看走势',S.na);
    body+=skpi('总持仓',mv3n(tot.hv,1),'万','','Σ 市值 · 点击查看走势',S.hv);
    body+=skpi('总仓位',tpos==null?'—':mv3n(tpos,1),'%','','总持仓 ÷ 总净资产 · 点击查看走势',S.pos);
    body+=skpi('净资产收益率',troe==null?'—':y(troe,1),'%',troe!=null?(troe>0?'#f0533f':'#3fcf8e'):'var(--ink)','总盈亏 ÷ 总净资产 · 点击查看走势',S.roe);
    body+='</div>';
    var tr=rows.map(function(r,i){
      var col=function(v){return v==null?'var(--muted)':(v>0?'#f0533f':(v<0?'#3fcf8e':'var(--ink)'))};
      return '<tr><td class="nm">'+esc(r.name)+'</td><td class="num" style="color:'+col(r.pnl)+'">'+(r.pnl==null?'—':y(r.pnl,1))+'</td><td class="num" contenteditable="true" data-acc="tr:'+i+'" data-k="transfer" title="可直接修改，修改后同步增减现金与净资产" style="border-bottom:1px dashed var(--muted);cursor:text">'+(r.transfer?y(r.transfer,1):'—')+'</td><td class="num" style="color:var(--gold)">'+(r.ta==null?'—':mv3n(r.ta,1))+'</td><td class="num" style="color:var(--gold)">'+(r.na==null?'—':mv3n(r.na,1))+'</td><td class="num">'+mv3n(r.hv,1)+'</td><td class="num">'+mv3n(r.cash,1)+'</td><td class="num">'+mv3n(r.liab,1)+'</td><td class="num">'+(r.pos==null?'—':mv3n(r.pos,1))+'</td><td class="num" style="color:'+col(r.roe)+'">'+(r.roe==null?'—':y(r.roe,1))+'</td></tr>';
    }).join('');
    body+='<div class="accsum"><div class="tbl-wrap"><table class="stocktbl acctbl"><thead><tr><th>账户</th><th>当日盈亏(万)</th><th>银证转账(万) ✎</th><th>总资产(万)</th><th>净资产(万)</th><th>持仓(万)</th><th>现金(万)</th><th>负债(万)</th><th>仓位(%)</th><th>ROE(%)</th></tr></thead><tbody>'+tr+'</tbody></table></div></div>';

    /* 汇总持仓明细：跨账户同代码合并，股数相加、成本按股数加权平均 */
    var MH=mv3MergeHoldings(A);
    var mrows=MH.map(function(x){
      var cl=(x.close!=null?x.close:mv3AccClose(x.code,d.date));
      var pc=(x.prevClose!=null?x.prevClose:null);
      var mv=cl!=null?(x.qty*cl/10000):null;
      var dp=(cl!=null&&pc!=null)?((cl-pc)*x.qty/10000):null;
      var cp=(cl!=null&&x.cost!=null)?((cl-x.cost)*x.qty/10000):null;
      var col=function(v){return v==null?'var(--muted)':(v>0?'#f0533f':(v<0?'#3fcf8e':'var(--ink)'))};
      return '<tr>'+
        '<td class="nm">'+esc(x.code)+'</td><td>'+esc(x.name||'—')+'</td><td style="font-size:11px;color:var(--muted)">'+esc(x.accs.join('+'))+'</td>'+
        '<td class="num">'+(x.qty||'—')+'</td><td class="num">'+(x.cost==null?'—':mv3n(x.cost,4))+'</td>'+
        '<td class="num">'+(cl==null?'—':mv3n(cl,4))+'</td><td class="num">'+(pc==null?'—':mv3n(pc,4))+'</td>'+
        '<td class="num">'+(mv==null?'—':mv3n(mv,1))+'</td>'+
        '<td class="num" style="color:'+col(dp)+'">'+(dp==null?'—':(dp===0?'—':y(dp)))+'</td>'+
        '<td class="num" style="color:'+col(cp)+'">'+(cp==null?'—':(cp===0?'—':y(cp)))+'</td></tr>';
    }).join('');
    body+='<div style="margin-top:14px"><div style="font-size:11px;color:var(--muted);margin-bottom:6px">汇总持仓明细 · 相同代码跨账户合并：股数相加，成本按股数加权平均（未填成本不计入）；修改请到对应账户标签</div>'+
      '<div class="tbl-wrap"><table class="stocktbl acctbl"><thead><tr><th>代码</th><th>名称</th><th>账户</th><th>持股数</th><th>成本(加权)</th><th>收盘价</th><th>昨收</th><th>市值(万)</th><th>当日盈亏(万)</th><th>累计盈亏(万)</th></tr></thead><tbody>'+
      (mrows||'<tr><td colspan="10" style="text-align:center;color:var(--muted);font-size:11px;padding:12px">暂无持仓</td></tr>')+
      '</tbody></table></div></div>';

    var orows=gops.map(function(r,ix){
      var nm=A[Number(r.acc)||0]?A[Number(r.acc)||0].name:['LY','HS','SS'][Number(r.acc)||0];
      return '<tr>'+
        '<td contenteditable="true" data-acc="op:'+ix+'" data-k="acc">'+esc(nm||'—')+'</td>'+
        '<td contenteditable="true" data-acc="op:'+ix+'" data-k="type">'+esc(r.type||'')+'</td>'+
        '<td contenteditable="true" data-acc="op:'+ix+'" data-k="code">'+esc(r.code||'')+'</td>'+
        '<td contenteditable="true" data-acc="op:'+ix+'" data-k="name">'+esc(r.name||'')+'</td>'+
        '<td class="num" contenteditable="true" data-acc="op:'+ix+'" data-k="qty">'+(r.qty==null?'':r.qty)+'</td>'+
        '<td class="num" contenteditable="true" data-acc="op:'+ix+'" data-k="price">'+(r.price==null?'':r.price)+'</td>'+
        '<td class="num">'+mv3n((Number(r.qty)||0)*(Number(r.price)||0)/10000,1)+'</td>'+
        '<td class="del" data-adel="op:'+ix+'" title="删除该操作" style="white-space:nowrap;color:#f0533f;cursor:pointer">删除</td></tr>';
    }).join('');
    body+='<div style="margin-top:12px"><div style="font-size:11px;color:var(--muted);margin-bottom:6px">当日操作（买入 / 加仓 / 建仓 / 卖出 / 减仓 / 清仓）· 第一列填账户简称 LY / HS / SS · 可新增 / 删除 · 有操作时对应账户盈亏需手填</div>'+
      '<div class="tbl-wrap"><table class="stocktbl acctbl"><thead><tr><th>账户</th><th>类型</th><th>代码</th><th>名称</th><th>股数</th><th>价格</th><th>金额(万)</th><th></th></tr></thead><tbody>'+
      (orows||'<tr><td colspan="8" style="text-align:center;color:var(--muted);font-size:11px;padding:12px">暂无操作记录</td></tr>')+
      '</tbody></table></div><div class="addrow" data-aadd="op">＋ 新增操作</div></div>';
    body+='<div class="accnote">口径：总资产 = 持仓市值 + 现金；净资产 = 总资产 − 负债；仓位 = 持仓市值 ÷ 净资产；ROE = 当日盈亏 ÷ 净资产。当日盈亏：原持仓 =(收盘−昨收)×股数，当日买入 =(收盘−买入价)×股数，当日卖出 =(卖出价−昨收)×股数；融资买入使负债与总资产同步增加。已于 2026-12-15 收盘按券商对账单精确校准（LY 含融资负债 29.26 万），此后每个交易日由 roll_account.py 自动结转持仓、现金、操作与融资负债。</div>';
  }

  return '<div class="sec"><div class="sec-h"><span class="sec-no">01</span><span class="sec-t">账户全景</span>'+
    '<span class="sec-n">LY · HS · SS · 汇总默认 · 总资产=持仓+现金 · 净资产=总资产−负债 · 按交易日滚动</span></div>'+
    '<div class="cardbox">'+tabs+body+'</div></div>';
}

/* --- 2 大盘资金 --- */
function mv3PrevDelta(arr,cur,dp){
  if(!arr||arr.length<2||cur==null||cur==='')return null;
  var prev=arr[arr.length-2];
  if(prev==null||prev===''||isNaN(prev))return null;
  var v=Number(cur)-Number(prev);
  if(isNaN(v))return null;
  return {v:v,txt:(v>0?'+':'')+v.toFixed(dp==null?0:dp)};
}
function mv3DeltaHtml(d,unit){
  if(!d)return '';
  var col=d.v>0?'#f0533f':(d.v<0?'#3fcf8e':'var(--muted)');
  return '<span style="color:'+col+';white-space:nowrap">较上日 '+d.txt+' '+unit+'</span>';
}
function mv3sec2(d){
  var f=(d&&d.funds)||{};
  var kpi=function(k,v,u,series,color,sub){
    return '<div class="kpi" data-mv3k="1" data-series="'+(series?esc(JSON.stringify(series)):'')+'">'+
      '<div class="k">'+k+'</div><div class="v" style="color:'+(color||'var(--ink)')+'">'+v+(u?'<span class="u">'+u+'</span>':'')+'</div>'+
      (sub?'<div class="sub">'+sub+'</div>':'')+'</div>';
  };
  var tDelta=mv3PrevDelta(f.turnover20,f.turnover,0);
  var mDelta=mv3PrevDelta(f.margin20,f.margin,0);
  var mSub='';
  if(mDelta) mSub+=mv3DeltaHtml(mDelta,'亿');
  if(f.marginDate) mSub+=(mSub?'<br>':'')+'<span style="color:var(--faint)">截至 '+f.marginDate+'</span>';
  var mInt=(f.margin==null?'—':mv3n(Math.round(f.margin),0));
  var mnInt=(f.mainNet==null?'—':((f.mainNet>0?'+':'')+mv3n(Math.round(f.mainNet),0)));
  return '<div class="sec"><div class="sec-h"><span class="sec-no">02</span><span class="sec-t">大盘资金情况</span>'+
    '<span class="sec-n">点击指标看近 20 个交易日</span></div><div class="cardbox">'+
    '<div class="kpis c3">'+
    kpi('全A成交额',(f.turnover==null?'—':mv3n(Math.round(f.turnover),0)),'亿',f.turnover20,'var(--ink)',mv3DeltaHtml(tDelta,'亿'))+
    kpi('融资余额',mInt,'亿',f.margin20,'var(--ink)',mSub)+
    kpi('主力净额',mnInt,'亿',f.mainNet20,f.mainNet>0?'#f0533f':(f.mainNet<0?'#3fcf8e':'var(--ink)'),f.mainNetBasis)+
    '</div></div></div>';
}

/* --- 3 当日走势 --- */
function mv3sec3(d){
  var ix=(d&&d.indices)||{};
  var order=['上证指数','深证成指','创业板指','科创50','沪深300','中证1000'];
  var allD=Object.keys(MV3).sort(), cur=allD.indexOf((typeof UI!=='undefined'&&UI.market)||allD[allD.length-1]);
  if(cur<0)cur=allD.length-1;
  var prevD=cur>0?MV3[allD[cur-1]]:null;
  var card=function(nm){
    var o=ix[nm]; if(!o) return '';
    var c=o.chg>0?'#f0533f':(o.chg<0?'#3fcf8e':'var(--muted)');
    var pa=prevD&&prevD.indices&&prevD.indices[nm]?prevD.indices[nm].amount:null;
    var ac=(pa!=null&&o.amount!=null)?(o.amount>pa?'#f0533f':(o.amount<pa?'#3fcf8e':'var(--muted)')):'var(--gold)';
    var atip=(pa!=null&&o.amount!=null)?('较上日 '+(o.amount-pa>0?'+':'')+mv3n(Math.round(o.amount-pa),0)+' 亿'):'';
    return '<div class="kpi" data-mv3k="1" data-ix="'+esc(nm)+'" data-series="'+(o.close20?esc(JSON.stringify(o.close20)):'')+'" style="cursor:pointer"><div class="k">'+nm+'</div>'+
      '<div class="v" style="color:'+c+';display:flex;align-items:baseline;gap:6px;flex-wrap:nowrap">'+mv3pct(o.chg)+
        '<span style="font-size:11.5px;font-weight:500;color:var(--ink2);font-family:var(--mono)">'+mv3n(o.close,2)+'</span></div>'+
      '<div class="sub" style="font-size:11px;color:var(--muted);white-space:nowrap" title="'+esc(atip)+'">成交 <b style="color:'+ac+';font-size:12.5px">'+mv3n(o.amount,0)+'</b> 亿</div>'+
      (o.intraday?mv3line(o.intraday,c,40):'')+
      '</div>';
  };
  return '<div class="sec"><div class="sec-h"><span class="sec-no">03</span><span class="sec-t">当日走势</span>'+
    '<span class="sec-n" style="white-space:nowrap">点指数看近 20 交易日收盘走势</span></div><div class="cardbox">'+
    '<div class="kpis c6">'+order.map(card).join('')+'</div></div></div>';
}

/* --- 4 涨跌情况 --- */
function mv3sec4(d){
  var b=(d&&d.breadth)||{}, sec=(d&&d.sectors)||[];
  var kpi=function(k,v,u,color,series){
    return '<div class="kpi" data-mv3k="1" data-series="'+(series?esc(JSON.stringify(series)):'')+'">'+
      '<div class="k">'+k+'</div><div class="v" style="color:'+(color||'var(--ink)')+'">'+v+(u?'<span class="u">'+u+'</span>':'')+'</div></div>';
  };
  var h='<div class="sec"><div class="sec-h"><span class="sec-no">04</span><span class="sec-t">涨跌情况</span>'+
    '<span class="sec-n">点指标看近 20 交易日 · 全A（沪+深+北）· 剔除停牌</span></div><div class="cardbox">';
  h+='<div class="kpis c6">'+
    kpi('上涨家数',mv3n(b.up,0),'家','#f0533f',b.up20)+
    kpi('下跌家数',mv3n(b.down,0),'家','#3fcf8e',b.down20)+
    kpi('上涨比例',(b.upRatio==null?'—':mv3n(b.upRatio)+'%'),'',b.upRatio>=50?'#f0533f':'#3fcf8e',b.ratio20)+
    kpi('涨停家数',mv3n(b.limitUp,0),'家','#f0533f',b.lu20)+
    kpi('跌停家数',mv3n(b.limitDown,0),'家','#3fcf8e',b.ld20)+
    kpi('平盘家数',mv3n(b.flat,0),'家','var(--muted)',null)+
    '</div>';
  if(b.distribution&&b.distribution.length) h+='<div class="chartbox"><div style="font-size:11px;color:var(--muted);margin-bottom:2px">涨跌分布</div>'+mv3dist(b.distribution)+'</div>';
  h+='<div class="chartbox"><div style="font-size:11px;color:var(--muted);margin:16px 0 4px">同花顺行业（881xxx.TI）· 主力净流入额 / 涨跌幅 / 成交额 · 按净额从低到高</div>'+mv3dual(sec)+'</div>';
  
  h+='</div></div>';
  return h;
}

function mv3EtfChart(f){
  if(!f||!f.v||!f.v.length)return '';
  var vals=f.v,dates=f.d||[],W=920,H=248,L=52,R=14,T=14,B=36;
  var pw=W-L-R,ph=H-T-B,vmax=1000,vmin=-200;
  var yof=function(v){return T+ph*(vmax-v)/(vmax-vmin)};
  var y0=yof(0),bw=pw/vals.length,bar=Math.max(2,bw*0.64);
  var o='<svg viewBox="0 0 '+W+' '+H+'" style="width:100%;height:auto;display:block" preserveAspectRatio="xMidYMid meet">';
  [-200,0,200,400,600,800,1000].forEach(function(gv){
    var y=yof(gv);
    o+='<line x1="'+L+'" y1="'+y.toFixed(1)+'" x2="'+(W-R)+'" y2="'+y.toFixed(1)+'" stroke="var(--line)" stroke-width="1" stroke-dasharray="3 3"/>';
    o+='<text x="'+(L-7)+'" y="'+(y+3.5).toFixed(1)+'" text-anchor="end" font-size="10" fill="var(--faint)">'+gv+'</text>';
  });
  vals.forEach(function(v,i){
    var x=L+i*bw+(bw-bar)/2,yv=yof(v),y=v>=0?yv:y0;
    var hh=Math.max(1,Math.abs(yv-y0));
    var col=v>=0?'#f0533f':'#3fcf8e';
    var tipTxt=(dates[i]||'')+'　'+(v>0?'净流入 +':'净流出 ')+v+' 亿元';
    o+='<rect x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+bar.toFixed(1)+'" height="'+hh.toFixed(1)+'" fill="'+col+'" opacity="0.9" data-tip="'+esc(tipTxt)+'" data-etf="1"><title>'+esc(tipTxt)+'</title></rect>';
  });
  for(var i=0;i<vals.length;i+=5){
    var dt=dates[i]||'';
    if(!dt)continue;
    var x=L+i*bw+bw/2;
    o+='<text x="'+x.toFixed(1)+'" y="'+(H-B+16)+'" text-anchor="middle" font-size="9.5" fill="var(--faint)" transform="rotate(-28 '+x.toFixed(1)+' '+(H-B+16)+')">'+esc(dt.slice(5))+'</text>';
  }
  o+='<text x="'+(W-R)+'" y="'+(H-4)+'" text-anchor="end" font-size="9.5" fill="var(--faint)">单位：亿元　净流入为红 / 净流出为绿</text>';
  o+='</svg>';
  return o;
}

/* --- 5 市场风格 + GJD --- */
function mv3sec5(d){
  var st=(d&&d.style)||{}, g=(d&&d.gjd)||{};
  var cls = (st.code==='泥沙俱下'||st.code==='普跌'||st.code==='大票更弱'||st.code==='小票更弱') ? 'down'
          : (st.code==='普天同庆'||st.code==='普涨'||st.code==='大票更强'||st.code==='小票更强') ? 'up' : 'mid';
  var on=g.intervened;
  var h='<div class="sec"><div class="sec-h"><span class="sec-no">05</span><span class="sec-t">市场风格 · GJD 动作</span>'+
    '<span class="sec-n">风格自动判定 · GJD 由 Wind 资讯 + 宽基 ETF 成交额判定</span></div><div class="cardbox">';
  h+='<div class="style-tag '+cls+'">'+(st.code||'待判定')+'</div>';
  h+='<div style="font-size:11.5px;color:var(--muted);margin-top:9px;line-height:1.75">'+(st.detail||'')+'</div>';
  var ef=(d&&d.etfFlow)||null;
  if(ef&&ef.v&&ef.v.length){
    h+='<div style="margin-top:13px;border-top:1px dashed var(--line);padding-top:10px">';
    h+='<div style="font-size:11.5px;color:var(--ink);font-weight:600;margin-bottom:2px">ETF 每日申赎净流入 <span style="font-weight:400;color:var(--faint);font-size:10px">（亿元 · 截至 '+esc(ef.asof||'')+'）</span></div>';
    var ef2=ef;try{if(d&&d.date&&ef.d&&ef.d.length){var _cut=ef.d.indexOf(d.date);if(_cut>=0)ef2=Object.assign({},ef,{d:ef.d.slice(0,_cut+1),v:ef.v.slice(0,_cut+1),asof:d.date});}}catch(e){} h+='<div class="etfbox">'+mv3EtfChart(ef2)+'</div>';
    h+='<div style="font-size:10px;color:var(--faint);line-height:1.6;margin-top:3px">口径：'+esc(ef.basis||'')+'　|　来源：'+esc(ef.src||'')+'　|　鼠标悬停查看每日数值</div>';
    h+='</div>';
  }
  h+='<div style="border-top:1px dashed var(--line);margin:13px 0 11px"></div>';
  h+='<div class="kpi" style="cursor:default"><div class="k">GJD 是否介入</div>'+
      '<div class="v" style="color:'+(on?'#f0533f':'var(--muted)')+'">'+(on?'已介入':'无')+'</div>'+
      '<div class="sub" style="line-height:1.7">'+(g.basis||'宽基ETF 放量判定')+'</div>'+
      (g.src&&g.src.u?('<div class="sub" style="margin-top:5px"><a href="'+esc(g.src.u)+'" target="_blank" rel="noopener noreferrer" style="color:var(--gold);text-decoration:none;border-bottom:1px dotted rgba(224,179,74,.5)">出处：'+esc(g.src.t||'Wind 原文')+'</a></div>'):'')+
    '</div>';
  var tg=Array.isArray(g.targets)?g.targets:[];
  if(tg.length){
    var rows=tg.map(function(r){
      var rt=r.ratio?(' <i style="font-style:normal;color:'+(r.ratio>=2?'#f0533f':'var(--faint)')+';font-size:9.5px">'+Number(r.ratio).toFixed(1)+'×</i>'):'';
      return '<tr><td>'+esc(r.code||'—')+'</td><td>'+esc(r.name||'—')+'</td><td class="num">'+(r.amt==null?'—':mv3n(r.amt,1))+rt+'</td><td class="num">'+(r.avg==null?'—':mv3n(r.avg,1))+'</td></tr>';
    }).join('');
    h+='<div style="margin-top:13px"><div style="font-size:10.5px;color:var(--muted);margin-bottom:5px">GJD 买入标的 · Wind 资讯提及的宽基 ETF（× 为当日成交额 / 前20日均值）</div>'+
      '<table class="gjdtbl"><thead><tr><th>标的代码</th><th>标的名称</th><th>成交金额(亿)</th><th>前20日均值(亿)</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
  }else{
    h+='<div style="margin-top:12px;font-size:11px;color:var(--muted);line-height:1.6">当日 Wind 资讯未提及具体宽基 ETF 放量，无标的可列。</div>';
  }
  h+='<div style="margin-top:11px"><div style="font-size:10.5px;color:var(--muted);margin-bottom:5px">人工备注（可直接编辑，失焦自动保存）</div>'+
    '<div class="editable" contenteditable="true" data-mv3e="gjd" data-ph="点击填写当日 GJD 观察…">'+esc(/^点击填写/.test(String(g.note||'').trim())?'':(g.note||''))+'</div></div>';
  h+='</div></div>';
  return h;
}

/* --- 7 叙事核心 --- */
/* --- 信息来源列表（可点击原文） --- */
function mv3newsHtml(items){
  if(!items||!items.length) return '';
  var lis=items.map(function(it,i){
    var u=String(it.u||'').trim();
    var t=esc(it.t||'未命名');
    var s=esc(it.s||'—');
    var dd=esc(it.d||'');
    var inner=u?('<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="点击查看原文">'+t+'</a>')
               :('<span style="flex:1 1 auto;color:var(--ink2)">'+t+'</span>');
    return '<li><span class="idx">'+String(i+1).padStart(2,'0')+'</span>'+inner+
      '<span class="srcmeta"><b>'+s+'</b>'+(dd?' · '+dd:'')+'</span></li>';
  }).join('');
  return '<div class="srclist"><div class="srclist-h">信息来源 · 点击标题查看原文（共 '+items.length+' 条）</div><ul>'+lis+'</ul></div>';
}

/* --- 06 叙事核心 --- */
/* 正文兜底：去掉"关键词串 + 复盘摘要"这类模板前缀，只留核心段落 */
function mv3body(s){
  s=String(s||'');
  var i=s.indexOf('复盘摘要：');
  if(i>=0)s=s.slice(i+5);
  s=s.replace(/^A股市场分析报告[^。]{0,40}/,'').replace(/^行情简讯\s*/,'').trim();
  return s;
}
function mv3sec7(d){
  var n=(d&&d.narrative)||{};
  var news=(d&&d.news)||[];
  return '<div class="sec"><div class="sec-h"><span class="sec-no">06</span><span class="sec-t">叙事核心</span>'+
    '<span class="sec-n">Wind 每日复盘为主 · 原文可点开 · 解读可手动修改</span></div><div class="cardbox">'+
    '<div style="font-size:13px;font-weight:600;color:var(--ink);margin-bottom:7px">'+(n.title||(news[0]&&news[0].t)||'待抓取')+'</div>'+
    '<div style="font-size:11.5px;color:var(--ink2);line-height:1.75">'+esc(n.body?n.body:mv3body(news[0]&&news[0].a)||'')+'</div>'+
    mv3newsHtml(news)+
    '<div style="margin-top:11px"><div style="font-size:10.5px;color:var(--muted);margin-bottom:5px">我的解读（可编辑）</div>'+
    '<div class="editable" contenteditable="true" data-mv3e="narrative" data-ph="点击填写我的解读…">'+esc(/^点击填写/.test(String(n.mine||'').trim())?'':(n.mine||''))+'</div></div>'+
    '</div></div>';
}

/* --- 11 数据出处 --- */
function mv3secSrc(d){
  var news=(d&&d.news)||[];
  var SRC=[
    ['指数行情','上证 / 深成 / 创业板 / 科创50 / 沪深300 / 中证1000 的收盘、涨跌幅、成交额','Wind 万得','日频收盘，口径以万得为准',''],
    ['全A成交额 · 主力净额','90 个同花顺二级行业成交额 / 主力净流入额合计','同花顺 iFinD','行业指数 881xxx.TI，market=指数','https://q.10jqka.com.cn/thshy/'],
    ['融资余额','沪深两市融资余额合计，T+1 披露','同花顺 iFinD EDB','展示日 = 数据日 + 1','https://data.eastmoney.com/rzrq/'],
    ['涨跌家数 · 涨跌幅分布','全A（沪+深+北）上涨 / 下跌 / 平盘家数、涨停 / 跌停家数与 11 档涨跌幅分布','同花顺 iFinD + 通达信','iFinD 同花顺全A(700001.TI) 的成份上涨/下跌/涨停/跌停数量，成份数 5570→5579（含北交所、创业板、科创板），剔除停牌；平盘=成份数−上涨−下跌；上涨比例=上涨÷成份数；11 档档位沿用通达信结构，家数按官方总数等比归一',''],
    ['市场风格','上涨比例 + 沪深300 / 中证1000 涨跌幅派生','派生计算','规则见 05 板块说明',''],
    ['强势 / 弱势板块','同花顺二级行业涨跌幅与资金流排名，附涨停 / 跌停家数','同花顺 iFinD','行业口径同「全A成交额」；家数取行业指数「指数成份涨停 / 跌停数量」','https://q.10jqka.com.cn/thshy/'],
    ['GJD 动作','是否介入 + 买入标的（代码 / 名称 / 成交额 / 前20日均值）','Wind 资讯 + Wind 基金行情','介入判定结合 Wind 当日 ETF 放量表述与宽基 ETF 成交额；均值为前 20 个交易日算术平均',''],
    ['个股榜单','最亮的仔 = 涨停（首板 / x天x板）+ 爆量上涨；最黑的仔 = 跌停 + 爆量下跌；全量不截断，按成交额降序','交易所口径涨停池 / 跌停池 + 全市场当日行情','涨停、跌停按收盘价精确等于涨跌停价判定；爆量上涨 / 下跌 = 全A（不含北证）成交额前 20 名中涨幅 / 跌幅 ≥7% 且未封板者；ST / *ST / 退市一律剔除；主力净额与二级行业取 iFinD 同花顺口径',''],
    ['叙事与新闻','每日市场复盘、主线板块、资金流向、ETF 放量表述','Wind 为主，通达信 / 同花顺补充','每条均附原文链接，可点击核对','']
  ];
  var tb=SRC.map(function(r){
    var link=r[4]?('<a href="'+esc(r[4])+'" target="_blank" rel="noopener noreferrer">打开</a>'):'<span style="color:var(--muted)">接口</span>';
    return '<tr><td><b style="color:var(--ink)">'+esc(r[0])+'</b></td><td>'+esc(r[1])+'</td>'+
      '<td><span class="lv">'+esc(r[2])+'</span></td><td style="color:var(--muted)">'+esc(r[3])+'</td>'+
      '<td style="white-space:nowrap">'+link+'</td></tr>';
  }).join('');
  return '<div class="sec"><div class="sec-h"><span class="sec-no">11</span><span class="sec-t">数据出处</span>'+
    '<span class="sec-n">'+esc(d&&d.date||'')+' · 新闻 '+(news.length||0)+' 条可点开</span></div>'+
    '<div class="cardbox"><table class="srctbl"><thead><tr><th>数据项</th><th>口径说明</th><th>来源</th><th>备注</th><th>查看</th></tr></thead><tbody>'+tb+'</tbody></table>'+
    '<div class="srcnote">新闻与复盘条目均带原文链接，点击标题即可跳转核对；结构化行情与榜单来自 Wind / 同花顺 iFinD / 通达信 接口，已标注口径与计算方式，接口数据无逐条网页快照。</div>'+
    '</div></div>';
}

/* --- 8 / 10 板块表 --- */
function mv3secSector(no,title,rows,cls){
  rows=(rows||[]).slice().sort(function(a,b){return cls>0?(b.netIn-a.netIn):(a.netIn-b.netIn)}).slice(0,5);
  var isWeak=cls<0;
  var tb=mv3table([
    {t:'板块',f:function(r){var c=String(r.code||'').replace(/\.TI$/,''),n=esc(r.name||'');return c?('<a class="nm" href="https://q.10jqka.com.cn/thshy/detail/code/'+c+'/" target="_blank" rel="noopener noreferrer" title="同花顺行业页 · 查看当日走势">'+n+' ↗</a>'):('<span class="nm">'+n+'</span>')}},
    {t:'成交额(亿)',num:1,f:function(r){return mv3n(r.amount,0)}},
    {t:'主力净额(亿)',num:1,cls:function(r){return r.netIn>0?'#f0533f':'#3fcf8e'},f:function(r){return mv3yi(r.netIn)}},
    {t:'涨跌幅',num:1,cls:function(r){return r.chg>0?'#f0533f':(r.chg<0?'#3fcf8e':'')},f:function(r){return mv3pct(r.chg)}},
    {t:isWeak?'跌停':'涨停',num:1,f:function(r){var v=isWeak?r.limitDown:r.limitUp;return v==null?'—':v}}
  ],rows);
  return '<div class="sec"><div class="sec-h"><span class="sec-no">'+no+'</span><span class="sec-t">'+title+'</span>'+
    '<span class="sec-n">同花顺行业 · 主力净'+(cls>0?'流入':'流出')+'前 5 · '+(isWeak?'跌停家数':'涨停家数')+' · 点板块名看当日走势</span></div><div class="cardbox">'+tb+'</div></div>';
}

/* --- 9 / 11 个股表 --- */
/* 核心概念：只取 3 个短语，每短语 ≤4 字，强制单行不换行 */
function mv3cpt(s){
  if(!s) return '—';
  var NOISE={'融资融券':1,'深股通':1,'沪股通':1,'转融券标的':1,'专精特新':1,'预盈预增':1,'高送转':1,
    'MSCI概念':1,'标普道琼斯A股':1,'富时罗素概念':1,'机构重仓':1,'基金重仓':1,'QFII重仓':1,
    '社保重仓':1,'券商重仓':1,'参股银行':1,'参股券商':1,'昨日涨停':1,'昨日连板':1};
  var parts=String(s).split(/[.、,，;；\/|｜·\s]+/),short=[],long=[],seen={},firstLong='';
  for(var i=0;i<parts.length;i++){
    var p=parts[i].replace(/[（(][^）)]*[）)]/g,'').replace(/[（()）\s]/g,'')
                  .replace(/(概念|板块|产业|主题|题材|指数|赛道)$/,'');
    if(!p||/^\d/.test(p)||NOISE[p]||seen[p])continue;
    seen[p]=1;
    if(/^[A-Za-z0-9]+$/.test(p)){ short.push(p.length>8?p.slice(0,8):p); }
    else if(p.length<=4){ short.push(p); }
    else if(p.length<=5){ long.push(p); }
    else { firstLong=firstLong||p; }
  }
  var out=short.slice(0,3);
  for(var j=0;j<long.length&&out.length<3;j++)out.push(long[j]);
  if(!out.length&&firstLong)out.push(firstLong.slice(0,4));
  return out.length?out.join('·'):'—';
}
/* 类型：涨停→首板 / x天x板；涨幅≥7%未封板→爆量上涨；跌停→跌停；跌幅≥7%未跌停→爆量下跌 */
function mv3stockType(r,side){
  var t=r.type||'';
  if(side>0){
    if(t==='涨停'){
      var b=String(r.board||'首板').replace(/^1天1板$/,'首板').replace(/^1天(\d+)板$/,'首板');
      return {t:b,c:'#f0533f'};
    }
    if(t==='炸板')return {t:'炸板',c:'var(--gold)'};
    return {t:'爆量上涨',c:'#f0533f'};
  }
  if(t==='跌停')return {t:'跌停',c:'#3fcf8e'};
  return {t:'爆量下跌',c:'#3fcf8e'};
}function mv3isST(r){
  var n=String(r.name||'');
  return /^\s*\*?ST/i.test(n)||/退$/.test(n)||/退市/.test(n);
}
function mv3stockNote(side,rows){
  var bd=(typeof mv3d==='function'&&mv3d()&&mv3d().breadth)||{};
  var tot=side>0?bd.limitUp:bd.limitDown;
  var mkt=side>0?('全市场涨停 '+(tot==null?'—':tot)+' 家'):('全市场跌停 '+(tot==null?'—':tot)+' 家');
  var order=side>0?['涨停','爆量上涨']:['跌停','爆量下跌'];
  var cnt={}; (rows||[]).forEach(function(r){var t=String(r.type||''); if(t)cnt[t]=(cnt[t]||0)+1;});
  var parts=[];
  order.forEach(function(k){ if(cnt[k])parts.push(k+' '+cnt[k]); });
  Object.keys(cnt).forEach(function(k){ if(order.indexOf(k)<0)parts.push(k+' '+cnt[k]); });
  return mkt+'（同花顺口径，含 ST）· 清单共 '+(rows||[]).length+' 只'+(parts.length?('（'+parts.join(' · ')+'）'):'')+' · 已剔除 ST/退市 · 成交额降序';
}
function mv3secStock(no,title,rows,side){
  rows=(rows||[]).slice();
  rows=rows.filter(function(r){return !mv3isST(r)});
  rows.sort(function(a,b){return (b.amount||0)-(a.amount||0)});
  var total=rows.length;
  var head='<div class="sec-h"><span class="sec-no">'+no+'</span><span class="sec-t">'+title+'</span>'+
    '<span class="sec-n">'+mv3stockNote(side,rows)+'</span></div>';
  if(!total){
    return '<div class="sec">'+head+'<div class="cardbox"><div class="empty" style="padding:16px 4px;font-size:11.5px;color:var(--muted);text-align:center">当日无符合条件的个股'+(side<0?'（已剔除 ST / *ST / 退市）':'')+'</div></div></div>';
  }
  var cols=[
    {t:'类型',f:function(r){var o=mv3stockType(r,side);return '<span class="tag" style="color:'+o.c+'">'+esc(o.t)+'</span>'}},
    {t:'代码',f:function(r){var c=esc(r.code||'');return c?('<a class="cd" href="https://stockpage.10jqka.com.cn/'+c+'/" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="同花顺个股页">'+c+'</a>'):'—'}},
    {t:'名称',f:function(r){var c=esc(r.code||''),n=esc(String(r.name||'').replace(/\s+/g,''));return c?('<a class="nm" href="https://stockpage.10jqka.com.cn/'+c+'/" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="同花顺个股页">'+n+'</a>'):('<span class="nm">'+n+'</span>')}},
    {t:'成交额(亿)',num:1,f:function(r){return mv3n(r.amount,1)}},
    {t:'主力净额(亿)',num:1,cls:function(r){return r.netIn>0?'#f0533f':(r.netIn<0?'#3fcf8e':'var(--muted)')},f:function(r){return r.netIn==null?'<span title="无主力净流入额口径">—</span>':mv3yi(r.netIn)}},
    {t:'涨跌幅',num:1,cls:function(r){return r.chg>0?'#f0533f':(r.chg<0?'#3fcf8e':'')},f:function(r){return mv3pct(r.chg)}},
    {t:'二级行业',f:function(r){return esc(r.industry||'—')}},
    {t:'核心概念',f:function(r){return '<span class="cpt">'+esc(mv3cpt(r.concept))+'</span>'}}
  ];
  var th=cols.map(function(c){return '<th'+(c.num?' class="num"':'')+'>'+c.t+'</th>'}).join('');
  var tb=rows.map(function(r){
    return '<tr data-code="'+esc(r.code||'')+'" data-name="'+esc(String(r.name||'').replace(/\s+/g,''))+'">'+cols.map(function(c){
      var v=c.f?c.f(r):r[c.k];
      return '<td'+(c.num?' class="num"':'')+(c.cls?' style="color:'+c.cls(r)+'"':'')+'>'+(v==null?'—':v)+'</td>';
    }).join('')+'</tr>';
  }).join('');
  return '<div class="sec">'+head+'<div class="cardbox">'+
    '<div class="tbl-wrap stockwrap"><table class="tbl stocktbl"><thead><tr>'+th+'</tr></thead><tbody>'+tb+'</tbody></table></div>'+
    '<div class="stockcount"><span>共 <b>'+total+'</b> 只 · 表头锁定 · 上下滚动看全部</span><span>首屏 10 只 ↑↓</span></div>'+
    '</div></div>';
}

/* --- 主渲染 --- */
function mv3fnum(v,dp){
  if(v==null||isNaN(v))return '—';
  if(dp===0)return String(Math.round(v));
  if(dp===-1)return String(+Number(v).toFixed(2));
  return Number(v).toFixed(dp==null?2:dp);
}
function mv3ShowChart(title,vals,opt){
  opt=opt||{};
  var allDates=Object.keys(MV3).sort();
  var endIdx=allDates.indexOf(UI.market);
  if(endIdx<0) endIdx=allDates.length-1;
  var dates=(opt.dates&&opt.dates.length===vals.length)?opt.dates:allDates.slice(Math.max(0,endIdx-vals.length+1), endIdx+1);
  var unit=opt.unit||'', dp=opt.dp==null?2:opt.dp;
  var isBar=(title==='当日盈亏'||title==='净资产收益率'||title==='主力净额'||opt.chartType==='bar');
  var mn=Math.min.apply(null,vals), mx=Math.max.apply(null,vals);
  if(opt.min!=null)mn=opt.min;
  if(opt.max!=null)mx=opt.max;
  if(isBar){mn=Math.min(0,mn);mx=Math.max(0,mx);}
  var rg=(mx-mn)||1;
  var W=640,H=190,PL=48,PR=16,PT=12,PB=24;
  var iw=W-PL-PR, ih=H-PT-PB, n=vals.length;
  var padX=isBar?Math.min(18,iw/Math.max(2,n*2)):0;
  var X=function(i){return PL+padX+(n===1?(iw-2*padX)/2:(i/(n-1))*(iw-2*padX))};
  var Y=function(v){return PT+ih-((v-mn)/rg)*ih};
  var pts=vals.map(function(v,i){return X(i).toFixed(1)+','+Y(v).toFixed(1)});
  var area='M'+PL+','+(PT+ih)+' L'+pts.join(' L')+' L'+(PL+iw)+','+(PT+ih)+' Z';
  var grid='';
  for(var g=0;g<=4;g++){
    var gy=PT+(ih/4)*g, gv=mx-((mx-mn)/4)*g;
    var gdp=(unit==='%'&&!isBar)?0:(dp<0?0:Math.min(dp,1));
    grid+='<line x1="'+PL+'" y1="'+gy+'" x2="'+(PL+iw)+'" y2="'+gy+'" stroke="#2a3450" stroke-dasharray="3 3"/>'+
      '<text x="'+(PL-6)+'" y="'+(gy+3.5)+'" fill="#7d8aa8" font-size="10" text-anchor="end">'+mv3fnum(gv,gdp)+'</text>';
  }
  var step=Math.max(1,Math.ceil(n/6));
  var xl='';
  for(var i=0;i<n;i+=step){
    xl+='<text x="'+X(i).toFixed(1)+'" y="'+(H-6)+'" fill="#7d8aa8" font-size="10" text-anchor="middle">'+((dates[i]||'').slice(5))+'</text>';
  }
  var body='';
  if(isBar){
    var y0=Y(0), bw=Math.max(4,Math.min(20,(iw-2*padX)/Math.max(1,n)*0.62));
    body=vals.map(function(v,i){
      var y=Y(v), top=Math.min(y,y0), hgt=Math.abs(y-y0);
      var col=v>=0?'#f0533f':'#3fcf8e';
      return '<rect x="'+(X(i)-bw/2).toFixed(1)+'" y="'+top.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(1,hgt).toFixed(1)+'" fill="'+col+'" rx="1.5"><title>'+((dates[i]||'')+'  '+(v>0?'+':'')+mv3fnum(v,dp)+unit)+'</title></rect>';
    }).join('')+'<line x1="'+PL+'" y1="'+y0+'" x2="'+(PL+iw)+'" y2="'+y0+'" stroke="#7d8aa8" stroke-width="1"/>';
  }else{
    body='<path d="'+area+'" fill="url(#mg)"/>'+
      '<polyline points="'+pts.join(' ')+'" fill="none" stroke="#4a9eff" stroke-width="2" vector-effect="non-scaling-stroke"/>'+
      vals.map(function(v,i){var p=pts[i].split(',');return '<circle cx="'+p[0]+'" cy="'+p[1]+'" r="2.4" fill="#4a9eff"><title>'+((dates[i]||'')+'  '+mv3fnum(v,dp)+unit)+'</title></circle>';}).join('');
  }
  var svg='<svg class="chart" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">'+
    '<defs><linearGradient id="mg" x1="0" y1="0" x2="0" y2="1">'+
    '<stop offset="0%" stop-color="#4a9eff" stop-opacity=".28"/><stop offset="100%" stop-color="#4a9eff" stop-opacity="0"/></linearGradient></defs>'+
    grid+body+
    '<line class="hoverline" x1="0" y1="'+PT+'" x2="0" y2="'+(PT+ih)+'" stroke="#e0b34a" stroke-width="1" stroke-dasharray="3 3" style="display:none"/>'+
    '<circle class="hoverdot" r="4" fill="#e0b34a" stroke="#111927" stroke-width="1.5" style="display:none"/>'+xl+'</svg>';
  var fmt=function(v){return (isBar&&v>0?'+':'')+mv3fnum(v,dp)+unit};
  var rows='';
  for(var i=n-1;i>=0;i--){
    var prev=i>0?vals[i-1]:null, d=(prev!=null)?(vals[i]-prev):null;
    var vc=isBar?(vals[i]>0?'#f0533f':(vals[i]<0?'#3fcf8e':'var(--ink)')):'';
    rows+='<tr><td>'+(dates[i]||'')+'</td><td'+(vc?' style="color:'+vc+'"':'')+'>'+(isBar&&vals[i]>0?'+':'')+mv3fnum(vals[i],dp)+'</td><td style="color:'+(d>0?'#f0533f':(d<0?'#3fcf8e':'var(--muted)'))+'">'+(d==null?'—':(d>0?'+':'')+mv3fnum(d,dp))+'</td></tr>';
  }
  var barHint=(title==='主力净额')?'红=净流入 · 绿=净流出':'红=正收益 · 绿=负收益';
  var legend=isBar?(barHint+' · 鼠标/触控查看当日数值 · 点击空白处或 × 关闭'):'鼠标移到折线上可查看当日数值 · 点击空白处或 × 关闭 · 数据来自 iFinD / Wind（成交额、主力净额为同花顺行业口径合计）';
  var mod=document.createElement('div');mod.className='mv3-modal';
  mod.innerHTML='<div class="box"><div class="hd"><h3>'+esc(title)+' · 近 '+n+' 个交易日</h3><span class="x">×</span></div>'+
    '<div class="chartwrap">'+svg+'<div class="mv3-tip"></div></div>'+
    '<table><thead><tr><th>日期</th><th>'+(unit||'数值')+'</th><th>较前一日</th></tr></thead><tbody>'+rows+'</tbody></table>'+
    '<div class="legend">'+legend+'</div></div>';
  mod.addEventListener('click',function(e){ if(e.target===mod||e.target.classList.contains('x')) document.body.removeChild(mod); });
  document.body.appendChild(mod);
  var wrap=mod.querySelector('.chartwrap'), tip=mod.querySelector('.mv3-tip');
  var svgEl=mod.querySelector('svg.chart'), dot=mod.querySelector('.hoverdot'), vline=mod.querySelector('.hoverline');
  var move=function(clientX){
    var r=svgEl.getBoundingClientRect();if(!r.width)return;
    var rel=(clientX-r.left)/r.width;
    var spanW=(iw-2*padX)||1;
    var idx=n<=1?0:Math.round(((rel-(PL+padX)/W)/(spanW/W))*(n-1));
    if(idx<0)idx=0;if(idx>n-1)idx=n-1;
    var px=X(idx), py=Y(vals[idx]);
    dot.setAttribute('cx',px);dot.setAttribute('cy',py);dot.style.display='';
    vline.setAttribute('x1',px);vline.setAttribute('x2',px);vline.style.display='';
    tip.style.display='block';
    tip.innerHTML='<b>'+(dates[idx]||'')+'</b> '+fmt(vals[idx]);
    var sx=r.width/W, sy=r.height/H;
    var left=px*sx+10, top=py*sy-tip.offsetHeight-8;
    if(left+tip.offsetWidth>r.width)left=px*sx-tip.offsetWidth-10;
    tip.style.left=Math.max(2,left)+'px';
    tip.style.top=Math.max(0,top)+'px';
  };
  wrap.addEventListener('mousemove',function(e){move(e.clientX)});
  wrap.addEventListener('touchstart',function(e){if(e.touches[0])move(e.touches[0].clientX)},{passive:true});
  wrap.addEventListener('touchmove',function(e){if(e.touches[0])move(e.touches[0].clientX)},{passive:true});
  wrap.addEventListener('mouseleave',function(){tip.style.display='none';dot.style.display='none';vline.style.display='none'});
}
/* ===== 量价趋势：价格折线（左轴）+ 成交额柱（右轴）+ 明细表 ===== */
function mv3ShowVolPrice(nm){
  var allDates=Object.keys(MV3).sort();
  var endIdx=allDates.indexOf(UI.market); if(endIdx<0)endIdx=allDates.length-1;
  var st=Math.max(0,endIdx-19);
  var dates=[],cl=[],cg=[],am=[];
  for(var i=st;i<=endIdx;i++){
    var o=((MV3[allDates[i]]||{}).indices||{})[nm]||{};
    if(o.close==null)continue;
    dates.push(allDates[i]); cl.push(o.close); cg.push(o.chg==null?0:o.chg); am.push(o.amount==null?0:o.amount);
  }
  var n=dates.length; if(!n)return;
  var W=660,H=220,PL=52,PR=58,PT=14,PB=26,iw=W-PL-PR,ih=H-PT-PB;
  var cmin=Math.min.apply(null,cl),cmax=Math.max.apply(null,cl);
  var pad=(cmax-cmin||1)*0.08; cmin-=pad; cmax+=pad;
  var amax=Math.max.apply(null,am)||1; amax*=1.15;
  var X=function(i){return PL+(n===1?iw/2:(i/(n-1))*iw)};
  var Yc=function(v){return PT+ih-((v-cmin)/(cmax-cmin))*ih};
  var Ya=function(v){return PT+ih-(v/amax)*ih};
  var bw=Math.max(3,iw/n*0.55);
  var grid='',bars='',pts=[],dots='';
  for(var g=0;g<=4;g++){
    var gy=PT+(ih/4)*g, cv=cmax-((cmax-cmin)/4)*g, av=amax-(amax/4)*g;
    grid+='<line x1="'+PL+'" y1="'+gy+'" x2="'+(PL+iw)+'" y2="'+gy+'" stroke="#2a3450" stroke-dasharray="3 3"/>'+
      '<text x="'+(PL-6)+'" y="'+(gy+3.5)+'" fill="#7d8aa8" font-size="9.5" text-anchor="end">'+mv3n(cv,0)+'</text>'+
      '<text x="'+(PL+iw+6)+'" y="'+(gy+3.5)+'" fill="#8a7a52" font-size="9.5" text-anchor="start">'+mv3n(av,0)+'</text>';
  }
  for(var i=0;i<n;i++){
    var bx=X(i)-bw/2, by=Ya(am[i]);
    bars+='<rect x="'+bx.toFixed(1)+'" y="'+by.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(0,(PT+ih-by)).toFixed(1)+'" fill="rgba(224,179,74,.30)" rx="1"/>';
    pts.push(X(i).toFixed(1)+','+Yc(cl[i]).toFixed(1));
    dots+='<circle cx="'+X(i).toFixed(1)+'" cy="'+Yc(cl[i]).toFixed(1)+'" r="2.2" fill="#4a9eff"/>';
  }
  var step=Math.max(1,Math.ceil(n/6)),xl='';
  for(var i=0;i<n;i+=step) xl+='<text x="'+X(i).toFixed(1)+'" y="'+(H-6)+'" fill="#7d8aa8" font-size="9.5" text-anchor="middle">'+dates[i].slice(5)+'</text>';
  var svg='<svg class="chart" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">'+grid+bars+
    '<polyline points="'+pts.join(' ')+'" fill="none" stroke="#4a9eff" stroke-width="2" vector-effect="non-scaling-stroke"/>'+dots+
    '<line class="hoverline" x1="0" y1="'+PT+'" x2="0" y2="'+(PT+ih)+'" stroke="#e0b34a" stroke-width="1" stroke-dasharray="3 3" style="display:none"/>'+
    '<circle class="hoverdot" r="4" fill="#e0b34a" stroke="#111927" stroke-width="1.5" style="display:none"/>'+xl+'</svg>';
  var rows='';
  for(var i=n-1;i>=0;i--){
    var pv=i>0?am[i-1]:null, d=(pv!=null)?am[i]-pv:null;
    var cc=cg[i]>0?'#f0533f':(cg[i]<0?'#3fcf8e':'var(--muted)');
    var dc=d==null?'var(--muted)':(d>0?'#f0533f':(d<0?'#3fcf8e':'var(--muted)'));
    rows+='<tr><td>'+dates[i]+'</td><td class="num">'+mv3n(cl[i],2)+'</td>'+
      '<td class="num" style="color:'+cc+'">'+(cg[i]>0?'+':'')+Number(cg[i]).toFixed(2)+'%</td>'+
      '<td class="num">'+mv3n(am[i],0)+'</td>'+
      '<td class="num" style="color:'+dc+'">'+(d==null?'—':(d>0?'+':'')+mv3n(Math.round(d),0))+'</td></tr>';
  }
  var mod=document.createElement('div');mod.className='mv3-modal';
  mod.innerHTML='<div class="box"><div class="hd"><h3>'+esc(nm)+' · 量价趋势（近 '+n+' 个交易日）</h3><span class="x">×</span></div>'+
    '<div class="chartwrap">'+svg+'<div class="mv3-tip"></div></div>'+
    '<div class="legend" style="margin:2px 0 8px">蓝线 = 收盘点位（左轴） ｜ 金柱 = 成交额（右轴，亿）</div>'+
    '<table><thead><tr><th>日期</th><th>点位</th><th>涨跌幅</th><th>成交额(亿)</th><th>较上一日(亿)</th></tr></thead><tbody>'+rows+'</tbody></table>'+
    '<div class="legend">鼠标移到图上可查看当日量价 · 点击空白处或 × 关闭 · 数据来自 iFinD / Wind</div></div>';
  mod.addEventListener('click',function(e){ if(e.target===mod||e.target.classList.contains('x')) document.body.removeChild(mod); });
  document.body.appendChild(mod);
  var wrap=mod.querySelector('.chartwrap'), tip=mod.querySelector('.mv3-tip');
  var svgEl=mod.querySelector('svg.chart'), dot=mod.querySelector('.hoverdot'), vline=mod.querySelector('.hoverline');
  var move=function(clientX){
    var r=svgEl.getBoundingClientRect(); if(!r.width)return;
    var rel=(clientX-r.left)/r.width;
    var idx=Math.round(((rel-PL/W)/(iw/W))*(n-1));
    if(idx<0)idx=0; if(idx>n-1)idx=n-1;
    var px=X(idx), py=Yc(cl[idx]);
    dot.setAttribute('cx',px); dot.setAttribute('cy',py); dot.style.display='';
    vline.setAttribute('x1',px); vline.setAttribute('x2',px); vline.style.display='';
    var pv=idx>0?am[idx-1]:null, dd=(pv!=null)?am[idx]-pv:null;
    tip.style.display='block';
    tip.innerHTML='<b>'+dates[idx]+'</b><br>点位 '+mv3n(cl[idx],2)+'<br>涨跌幅 '+(cg[idx]>0?'+':'')+Number(cg[idx]).toFixed(2)+'%<br>成交额 '+mv3n(am[idx],0)+' 亿<br>较上一日 '+(dd==null?'—':(dd>0?'+':'')+mv3n(Math.round(dd),0)+' 亿');
    var sx=r.width/W, sy=r.height/H;
    var left=px*sx+10, top=py*sy-tip.offsetHeight-8;
    if(left+tip.offsetWidth>r.width)left=px*sx-tip.offsetWidth-10;
    tip.style.left=Math.max(2,left)+'px';
    tip.style.top=Math.max(0,top)+'px';
  };
  wrap.addEventListener('mousemove',function(e){move(e.clientX)});
  wrap.addEventListener('touchstart',function(e){if(e.touches[0])move(e.touches[0].clientX)},{passive:true});
  wrap.addEventListener('touchmove',function(e){if(e.touches[0])move(e.touches[0].clientX)},{passive:true});
  wrap.addEventListener('mouseleave',function(){tip.style.display='none';dot.style.display='none';vline.style.display='none'});
}
function bindMv3(){
  $$('#marketBody .kpi[data-ix]').forEach(function(el){
    var nm=el.dataset.ix;
    el.title='点击查看量价趋势（收盘点位 + 成交额）';
    el.addEventListener('click',function(){ mv3ShowVolPrice(nm); });
  });
  $$('#marketBody .kpi[data-series]').forEach(function(el){
    if(el.dataset.ix)return;
    var sv=el.dataset.series;
    if(!sv||sv==='null'||sv==='undefined')return;
    var arr=[];try{arr=JSON.parse(sv)}catch(e){return}
    if(!arr||arr.length<2)return;
    var title=el.querySelector('.k')?el.querySelector('.k').textContent:'指标';
    var opt={unit:'',dp:1};
    var dts=[];try{dts=JSON.parse(el.dataset.sdates||'[]')}catch(e){}
    if(/^(当日盈亏|总资产|总净资产|总持仓|净资产|持仓市值|持仓累计盈亏|现金|负债)$/.test(title)){opt={unit:'万',dp:1}}
    else if(title==='净资产收益率'){opt={unit:'%',dp:1,chartType:'bar'}}
    else if(/^(总仓位|仓位)$/.test(title)){opt={unit:'%',dp:1,min:0}}
    else if(/比例|占比/.test(title)){opt={unit:'%',dp:2,min:0,max:100}}
    else if(/家数/.test(title)){opt={unit:'家',dp:0}}
    else if(title==='主力净额'){opt={unit:'亿',dp:1,chartType:'bar'}}
    else if(/成交额|融资余额|净额|金额|转帐/.test(title)){opt={unit:'亿',dp:-1}}
    else if(/指数|沪深300|中证1000|上证|深证|创业板|科创/.test(title)){opt={unit:'点',dp:2}}
    opt.dates=dts;
    el.style.cursor='pointer';
    el.title='点击查看近20个交易日走势';
    el.addEventListener('click',function(){ mv3ShowChart(title,arr,opt); });
  });
  /* ===== 账户全景：LY/HS/SS / 汇总操作 / 净资产手填 ===== */
  var A_len=function(d){return (mv3AccList(d)||[]).length};
  var curAcc=function(){var d=mv3d();if(!d)return null;d.account=d.account||{};return d};
  var refreshOut=function(d,ai){
    var A=mv3AccList(d), a=A[ai]; if(!a)return;
    var c=mv3CalcAcc(a,ai,d);
    a.netAsset=c.na;
    var set=function(k,txt,color){var el=document.querySelector('[data-out="'+k+'"]');if(!el)return;el.textContent=txt;if(color)el.style.color=color;};
    set('ta',mv3n(c.totalAsset,1));
    set('na',mv3n(c.na,1));
    set('pnl',(c.pnl>0?'+':'')+Number(c.pnl||0).toFixed(1),c.pnl>0?'#f0533f':(c.pnl<0?'#3fcf8e':'var(--ink)'));
    set('hv',mv3n(c.holdVal,1));
    set('pos',c.position==null?'—':mv3n(c.position,1));
    set('roe',c.roe==null?'—':((c.roe>0?'+':'')+c.roe.toFixed(1)), c.roe==null?'':(c.roe>0?'#f0533f':'#3fcf8e'));
    set('cum',c.cumPnl==null?'—':((c.cumPnl>0?'+':'')+c.cumPnl.toFixed(1)), c.cumPnl>0?'#f0533f':(c.cumPnl<0?'#3fcf8e':'var(--ink)'));
    set('tr',c.transfer?((c.transfer>0?'+':'')+Number(c.transfer).toFixed(1)):'—');
  };
  var rerender=function(ai){
    UI._accTab=ai;
    var y0=window.scrollY; renderMarketV3(); window.scrollTo(0,y0);
  };
  $$('#marketBody [data-atab]').forEach(function(el){
    el.addEventListener('click',function(){
      UI._accTab=parseInt(el.dataset.atab,10)||0;
      rerender(UI._accTab);
    });
  });
  $$('#marketBody [data-acc]').forEach(function(el){
    var commit=function(){
      var d=curAcc(); if(!d)return;
      var seg=String(el.dataset.acc).split(':');
      /* 汇总标签里的当日操作：d.account.ops 全局表，第一列为账户 */
      if(seg[0]==='op'){
        var g=d.account.ops||(d.account.ops=[]), ix=parseInt(seg[1],10)||0;
        while(g.length<=ix)g.push({});
        var gk=el.dataset.k, graw=String(el.textContent||'').replace(/\s+/g,'');
        if(gk==='acc'){
          var mm={LY:0,HS:1,SS:2}, acc=mm[graw.toUpperCase()];
          if(acc==null&&/^[012]$/.test(graw))acc=Number(graw);
          g[ix].acc=acc==null?0:acc;
        }else if(gk==='qty'||gk==='price'){
          g[ix][gk]=mv3Expr(graw);
        }else{
          g[ix][gk]=graw;
        }
        if(gk==='code'&&g[ix].code){
          var cn=mv3AccName(g[ix].code)||((d.px||{})[String(g[ix].code).replace(/[^0-9]/g,'')]||[])[2];
          if(cn){ g[ix].name=cn; }
        }
        if(typeof saveDB==='function')saveDB();
        rerender(A_len(d));
        return;
      }
      if(seg[0]==='tr'){
        var A0=mv3AccList(d), ai0=parseInt(seg[1],10)||0, a0=A0[ai0]; if(!a0)return;
        var oldTr=Number(a0.transfer)||0;
        var newTr=mv3Expr(String(el.textContent||'').replace(/\s+/g,''));
        var newTrNum=Number(newTr)||0;
        a0.transfer=newTr;
        /* 银证转账实时同步增减该账户现金与净资产（正=转入，负=转出） */
        if(a0.cash!=null&&a0.cash!==''){
          a0.cash=Math.round((Number(a0.cash)+(newTrNum-oldTr))*1e6)/1e6;
          a0.transferSettled=true;
        }
        if(typeof saveDB==='function')saveDB();
        rerender(A_len(d));
        return;
      }
      var ai=parseInt(seg[0],10)||0, key=seg[1], ix=seg[2]!=null?parseInt(seg[2],10):null;
      var A=mv3AccList(d), a=A[ai]; if(!a)return;
      if(ix==null){
        var v=mv3Expr(el.value);
        a[key]=v;
        if(el.tagName==='INPUT')el.value=(v==null?'':v);
        if(typeof saveDB==='function')saveDB();
        refreshOut(d,ai);
        return;
      }
      var arr=(key==='h'?(a.holdings=a.holdings||[]):(a.ops=a.ops||[]));
      while(arr.length<=ix)arr.push({});
      var k=el.dataset.k, raw=String(el.textContent||'').replace(/\s+/g,'');
      if(['qty','cost','close','prevClose','price'].indexOf(k)>=0){
        var num=mv3Expr(raw);
        arr[ix][k]=num;
        if(num!=null&&String(num)!==raw)el.textContent=num;
      }else{
        arr[ix][k]=raw;
      }
      var tr=el.parentNode, tds=tr?tr.children:null, r=arr[ix];
      if(k==='code'&&r.code){
        var cc=String(r.code).replace(/[^0-9]/g,'');
        var q=mv3AccClose(cc,d.date), pq=mv3AccClose(cc,(function(){var ds=Object.keys(MV3).sort(),i=ds.indexOf(d.date);return i>0?ds[i-1]:null})());
        if(q!=null){ if(r.close==null||r.close==='')r.close=q; }
        if(pq!=null){ if(r.prevClose==null||r.prevClose==='')r.prevClose=pq; }
        var nm=mv3AccName(cc)||((d.px||{})[cc]||[])[2];
        if(nm&&!r.name){r.name=nm;if(tds&&tds[1])tds[1].textContent=nm;}
        if(tds&&tds[4])tds[4].textContent=(r.close==null?'':r.close);
        if(tds&&tds[5])tds[5].textContent=(r.prevClose==null?'':r.prevClose);
      }
      if(tds){
        var col=function(v){return v>0?'#f0533f':(v<0?'#3fcf8e':'var(--muted)')};
        if(key==='h'&&tds.length>=9){
          var mv=(Number(r.qty)||0)*(Number(r.close)||0)/10000;
          var dp=((Number(r.close)||0)-(Number(r.prevClose)||0))*(Number(r.qty)||0)/10000;
          var cum=((Number(r.close)||0)-(Number(r.cost)||0))*(Number(r.qty)||0)/10000;
          tds[6].textContent=mv3n(mv,2);
          tds[7].textContent=dp===0?'—':((dp>0?'+':'')+dp.toFixed(2)); tds[7].style.color=col(dp);
          tds[8].textContent=cum===0?'—':((cum>0?'+':'')+cum.toFixed(2)); tds[8].style.color=col(cum);
        }
      }
      if(typeof saveDB==='function')saveDB();
      refreshOut(d,ai);
    };
    el.addEventListener('blur',commit);
    el.addEventListener('keydown',function(e){ if(e.key==='Enter'){e.preventDefault();el.blur();} });
  });
  $$('#marketBody [data-adel]').forEach(function(el){
    el.addEventListener('click',function(){
      var d=curAcc(); if(!d)return;
      var seg=String(el.dataset.adel).split(':');
      if(seg[0]==='op'){
        var g=d.account.ops||[]; g.splice(parseInt(seg[1],10),1);
        if(typeof saveDB==='function')saveDB();
        rerender(A_len(d)); return;
      }
      var ai=parseInt(seg[0],10)||0, key=seg[1], ix=parseInt(seg[2],10);
      var A=mv3AccList(d), a=A[ai]; if(!a)return;
      var arr=(key==='h'?a.holdings:a.ops);
      if(arr)arr.splice(ix,1);
      if(typeof saveDB==='function')saveDB();
      rerender(ai);
    });
  });
  /* 输入即存：不等 blur，避免未失焦时丢失 */
  var _accTimer=null;
  var quickSave=function(){clearTimeout(_accTimer);_accTimer=setTimeout(function(){if(typeof saveDB==='function')saveDB()},120)};
  $$('#marketBody .accin').forEach(function(el){
    el.addEventListener('input',function(){
      var d=curAcc();if(!d)return;
      var seg=String(el.dataset.acc).split(':');
      if(seg[0]==='op')return;
      var A=mv3AccList(d),a=A[parseInt(seg[0],10)||0];
      if(a&&seg[1]&&seg[2]==null)a[seg[1]]=mv3Expr(el.value);
      quickSave();
    });
  });
  $$('#marketBody .acctbl td[contenteditable]').forEach(function(el){
    el.addEventListener('focus',function(){
      if(String(el.textContent||'').trim()==='—') el.textContent='';
    });
    el.addEventListener('input',function(){
      var d=curAcc();if(!d)return;
      var seg=String(el.dataset.acc).split(':');
      var raw=String(el.textContent||'').replace(/\s+/g,'');
      if(seg[0]==='tr'){
        var A1=mv3AccList(d), a1=A1[parseInt(seg[1],10)||0];
        if(a1)a1.transfer=mv3Expr(String(el.textContent||'').replace(/\s+/g,''));
        quickSave();return;
      }
      if(seg[0]==='op'){
        var g=d.account.ops||[],r=g[parseInt(seg[1],10)||0];
        if(!r)return;
        var k=el.dataset.k;
        if(k==='acc'){var mm={LY:0,HS:1,SS:2},v=mm[raw.toUpperCase()];r.acc=v==null?(/^[012]$/.test(raw)?Number(raw):0):v}
        else if(k==='qty'||k==='price')r[k]=mv3Expr(raw);
        else r[k]=raw;
        quickSave();return;
      }
      var A=mv3AccList(d),a=A[parseInt(seg[0],10)||0];if(!a)return;
      var key=seg[1],ix=parseInt(seg[2],10),arr=(key==='h'?(a.holdings=a.holdings||[]):(a.ops=a.ops||[]));
      while(arr.length<=ix)arr.push({});
      var k=el.dataset.k;
      if(['qty','cost','close','prevClose','price'].indexOf(k)>=0)arr[ix][k]=mv3Expr(raw);else arr[ix][k]=raw;
      quickSave();
    });
  });
  $$('#marketBody [data-aadd]').forEach(function(el){
    el.addEventListener('click',function(){
      var d=curAcc(); if(!d)return;
      var seg=String(el.dataset.aadd).split(':');
      if(seg[0]==='op'){
        d.account.ops=d.account.ops||[]; d.account.ops.push({acc:0});
        if(typeof saveDB==='function')saveDB();
        rerender(A_len(d)); return;
      }
      var ai=parseInt(seg[0],10)||0, key=seg[1];
      var A=mv3AccList(d), a=A[ai]; if(!a)return;
      if(key==='h'){ a.holdings=a.holdings||[]; a.holdings.push({}); }
      if(typeof saveDB==='function')saveDB();
      rerender(ai);
    });
  });
  $$('#marketBody [data-mv3e]').forEach(function(el){
    el.addEventListener('focus',function(){
      if(/^点击填写/.test(String(el.textContent||'').trim())) el.textContent='';
    });
    el.addEventListener('blur',function(){
      var d=mv3d();if(!d)return;
      var k=el.dataset.mv3e;
      var txt=String(el.textContent||'').trim();
      if(!txt) el.innerHTML='';
      if(k==='gjd'){d.gjd=d.gjd||{};d.gjd.note=txt}
      if(k==='narrative'){d.narrative=d.narrative||{};d.narrative.mine=txt}
      if(typeof saveDB==='function')saveDB();
    });
  });
}

/* 收盘价自动抓取（腾讯行情，仅最新交易日；已手填的不覆盖） */
/* 账户持仓：用内置收盘价表自动填价（离线可用） */
function mv3FillPx(d){
  if(!d)return false;
  var px=(d&&d.px)||null, changed=false;
  var ds=Object.keys(MV3).sort(), di=ds.indexOf(d.date), pdt=di>0?ds[di-1]:null;
  var A=(d.account&&d.account.accounts)||[];
  A.forEach(function(a){(a.holdings||[]).forEach(function(r){
    var c=String(r.code||'').replace(/[^0-9]/g,''); if(!c)return;
    var q=mv3AccClose(c,d.date), pq=pdt?mv3AccClose(c,pdt):null;
    if(q!=null&&(r.close==null||r.close==='')){ r.close=q; changed=true; }
    if(pq!=null&&(r.prevClose==null||r.prevClose==='')){ r.prevClose=pq; changed=true; }
    if(!r.name){
      var nm=mv3AccName(c)||((px&&px[c])?px[c][2]:null);
      if(nm){ r.name=nm; changed=true; }
    }
    if(q==null&&px&&px[c]){
      if(r.close==null||r.close===''){ r.close=px[c][0]; changed=true; }
      if((r.prevClose==null||r.prevClose==='')&&px[c][1]!=null){ r.prevClose=px[c][1]; changed=true; }
    }
  })});
  return changed;
}
var _qBusy=false;
function mv3FetchQuotes(){
  var d0=mv3d();
  if(d0&&mv3FillPx(d0)){ if(typeof saveDB==='function')saveDB(); var y0=window.scrollY; renderMarketV3(); window.scrollTo(0,y0); return; }
  if(_qBusy)return;
  var d=d0; if(!d)return;
  var ds=Object.keys(MV3).sort();
  if(UI.market!==ds[ds.length-1]&&UI.market!==mv3DefaultDate())return;
  var A=(d.account&&d.account.accounts)||[];
  var uniq=[];
  A.forEach(function(a){(a.holdings||[]).forEach(function(r){
    var c=String(r.code||'').replace(/[^0-9]/g,'');
    if(c&&uniq.indexOf(c)<0)uniq.push(c);
  })});
  if(!uniq.length)return;
  var cache=window.__mv3qCache=window.__mv3qCache||{};
  var need=uniq.filter(function(c){return !cache[c]||(Date.now()-cache[c].ts)>120000});
  var apply=function(){
    var changed=false;
    A.forEach(function(a){(a.holdings||[]).forEach(function(r){
      var c=String(r.code||'').replace(/[^0-9]/g,''), q=cache[c];
      if(!q)return;
      if(r.close==null||r.close===''){ r.close=q.close; changed=true; }
      if(r.prevClose==null||r.prevClose===''){ r.prevClose=q.prevClose; changed=true; }
      if(!r.name&&q.name){ r.name=q.name; changed=true; }
    })});
    if(changed&&typeof saveDB==='function')saveDB();
    if(changed){ var y0=window.scrollY; renderMarketV3(); window.scrollTo(0,y0); }
  };
  if(!need.length){ apply(); return; }
  _qBusy=true;
  var sc=document.createElement('script');
  sc.src='https://qt.gtimg.cn/q='+need.map(mv3QCode).join(',')+'&_='+Date.now();
  sc.onload=function(){
    need.forEach(function(c){
      var raw=window['v_'+mv3QCode(c)];
      if(!raw)return;
      var f=String(raw).split('~');
      if(f.length<6)return;
      var cur=parseFloat(f[3]), pc=parseFloat(f[4]);
      if(!isFinite(cur)||cur<=0)return;
      cache[c]={close:cur,prevClose:isFinite(pc)?pc:null,ts:Date.now(),name:f[1]};
    });
    _qBusy=false;
    if(sc.parentNode)sc.parentNode.removeChild(sc);
    apply();
  };
  sc.onerror=function(){ _qBusy=false; if(sc.parentNode)sc.parentNode.removeChild(sc); };
  document.head.appendChild(sc);
}
function renderMarketV3(){
  var d=mv3d();
  var body=$('#marketBody');if(!body)return;
  if(!d){
    body.innerHTML='<div class="mv3"><div class="cardbox"><div class="empty">'+esc(UI.market)+' 暂无数据<br><span style="font-size:10.5px">可切换到 2026-12-04 查看样例</span></div></div></div>';
    return;
  }
  var h='';
  h+=mv3sec1(d);
  h+=mv3sec2(d);
  h+=mv3sec3(d);
  h+=mv3sec4(d);
  h+=mv3sec5(d);
  h+=mv3sec7(d);
  h+=mv3secSector('07','强势板块',d.strong||[],1);
  h+=mv3secStock('08','最亮的仔',d.bright||[],1);
  h+=mv3secSector('09','弱势板块',d.weak||[],-1);
  h+=mv3secStock('10','最黑的仔',d.dark||[],-1);
  h+=mv3secSrc(d);
  body.innerHTML='<div class="mv3">'+h+'</div>';
  bindMv3();
  setTimeout(function(){ try{ mv3FetchQuotes(); }catch(e){} },60);
}

renderMarket=function(){ renderMarketV3(); };
/* 末尾重新渲染一次，确保首屏即为 v3 版式 */
try{
  var _mk=Object.keys(MV3).sort();
  if(_mk.length){
    var _latestMk=mv3DefaultDate();
    if(UI.market!==_latestMk){ UI.market=_latestMk; syncMacroFromDate(_latestMk); renderMarketSide(); }
    var _md2=$('#marketDate'); if(_md2)_md2.value=UI.market;
    if(window.mktDpLabel)window.mktDpLabel();
  }
  if(UI.view==='market') renderMarketV3();
}catch(e){ console.error('mv3 init',e); }


/* ===== 12/4 样例数据 ===== */




/* 近30个交易日历史数据 · iFinD 同花顺行业口径 */
(function(){
var VD=null;
try{v2HealAll()}catch(e){if(window.console)console.warn("v2HealAll",e)}
var MQ=['理性：分析是否客观独立？数学/心理学原理用到了吗？','最优解：买股票就是买公司，愿意整体买下它吗？是一击必胜的本垒打吗？','安全边际：若失败，可能原因是什么？边际够高吗？','期望值：赔率如何（盈利概率/金额、亏损概率/金额）？','能力圈：真的理解逻辑吗？过去这类股票战绩如何？','护城河：有马太效应吗？LOLLAPALOOZA 效应？','尊崇度：客户和员工认为它是好企业吗？','大趋势：社会潮流与政策趋势下，前景与确定性如何？','心理误判：损失厌恶/偏爱/嫉妒/过度乐观/权威错误？','心态：够耐心吗？关键价位出现时能否果断出击或撤退？','是价格公道的伟大企业吗？'];

function esc2(x){return String(x==null?'':x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function n0(v){if(v==null||v===''||isNaN(v))return '—';return Math.round(Number(v)).toLocaleString('en-US')}
function n2(v,d){if(v==null||v===''||isNaN(v))return '—';return Number(v).toFixed(d==null?2:d)}
function amt(v){if(v==null||v===''||isNaN(v))return '—';var a=Math.abs(Number(v));return a>=10?Math.round(Number(v)).toLocaleString('en-US'):Number(v).toFixed(1)}
function walk(o,fn){for(var k in o){var v=o[k];if(v&&typeof v==='object'&&!Array.isArray(v))walk(v,fn);else fn(v)}}
var pctOf = window.__pctOf = function pctOf(o){var t=0,f=0;walk(o,function(v){t++;if(v!==''&&v!=null&&!(Array.isArray(v)&&!v.length))f++});return t?Math.round(f/t*100):0}
function ymd(s){var a=String(s||'').split('-');return a.length===3?a[0]+'-'+(+a[1])+'-'+(+a[2]):s}
/* TTM 口径：以最新已披露报告期为终点，向前滚动四个季度（不预测未披露季度） */
function ttmSpan(labels){
  var last=String((labels&&labels[labels.length-1])||'');
  var m=last.match(/(\d{4})\D*Q([1-4])/i)||last.match(/(\d{2})\D*Q([1-4])/i);
  if(!m){ if(/^\d{4}$/.test(last))return 'TTM＝'+last+'Q1-4'; return 'TTM＝最新四个季度'; }
  var y=parseInt(m[1],10); if(y<100)y+=2000;
  var q=parseInt(m[2],10);
  if(q===4)return 'TTM＝'+y+'Q1-4';
  var parts=[];
  if(q<4)parts.push((y-1)+'Q'+(q+1)+((q+1)===4?'':'-Q4'));
  parts.push(q===1?(y+'Q1'):(y+'Q1-'+q));
  return 'TTM＝'+parts.join('+');
}

function sec(no,title,right,body){
  return '<section class="xsec"><h3><i>'+no+'</i>'+esc2(title)+'<span class="xr">'+esc2(right||'')+'</span></h3><div class="xbd">'+body+'</div></section>';
}
function it(k,v,src,cls){
  return '<div class="xit '+(cls||'')+'"><div class="xk">'+esc2(k)+'</div><div class="xv">'+(v===''||v==null?'<span class="xnil">—</span>':esc2(v))+'</div>'+(src?'<div class="xs">'+esc2(src)+'</div>':'')+'</div>';
}
function ta(path,val,ph,rows){
  return '<textarea data-v2="'+path+'" rows="'+(rows||2)+'" placeholder="'+esc2(ph||'')+'">'+esc2(val||'')+'</textarea>';
}

/* ---- 图 ---- */
function bars(vals,unit,fmt,labels){
  var W=220,H=84,P=14,T=12,B=16,n=vals.length;
  var mx=Math.max.apply(null,vals.map(Math.abs))||1;
  var iw=(W-P*2)/n, bw=Math.min(20,iw*0.55);
  var s='<svg viewBox="0 0 '+W+' '+H+'" class="xbars">';
  vals.forEach(function(v,i){
    var neg=v<0, h=Math.abs(v)/mx*(H-T-B-6);
    var y=neg?H-B-h:H-B-h;
    s+='<rect x="'+(P+i*iw+(iw-bw)/2)+'" y="'+y+'" width="'+bw+'" height="'+Math.max(1,h)+'" class="'+(i===n-1?'bcur':'bpre')+'"><title>'+labels[i]+' '+(fmt?v.toFixed(fmt):Math.round(v))+(unit||'')+'</title></rect>';
    s+='<text x="'+(P+i*iw+iw/2)+'" y="'+(H-4)+'" class="bax" text-anchor="middle">'+labels[i]+'</text>';
  });
  return s+'</svg>';
}
function spark(vals,color){
  if(!vals||vals.length<2)return '';
  var W=150,H=34,P=3,mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals);
  var n=vals.length,st=(W-P*2)/(n-1);
  var py=function(v){return H-P-(v-mn)/(mx-mn||1)*(H-P*2)};
  var pts=vals.map(function(v,i){return (P+i*st).toFixed(1)+','+py(v).toFixed(1)}).join(' ');
  return '<svg viewBox="0 0 '+W+' '+H+'" class="xspark"><polyline points="'+pts+'" style="stroke:'+(color||'var(--accent)')+'" fill="none" stroke-width="1.4"/></svg>';
}
function pie(items){
  var W=132,H=132,cx=66,cy=66,r=54,tot=items.reduce(function(a,b){return a+b[1]},0),ang=-Math.PI/2;
  var s='<svg viewBox="0 0 '+W+' '+H+'" class="xpie">';
  items.forEach(function(it,i){
    var a=it[1]/tot*Math.PI*2,e=ang+a;
    var x1=cx+r*Math.cos(ang),y1=cy+r*Math.sin(ang),x2=cx+r*Math.cos(e),y2=cy+r*Math.sin(e);
    s+='<path d="M'+cx+','+cy+' L'+x1.toFixed(1)+','+y1.toFixed(1)+' A'+r+','+r+' 0 '+(a>Math.PI?1:0)+' 1 '+x2.toFixed(1)+','+y2.toFixed(1)+' Z" class="pc'+i+'"><title>'+esc2(it[0])+' '+it[1]+'%</title></path>';
    ang=e;
  });
  return s+'</svg>';
}
function svgPrice(d){
  var W=1080,H=560,L=84,R=96,T=70,B=56;
  var closes=d.map(function(x){return x[1]}),amts=d.map(function(x){return x[2]});
  var cmin=Math.min.apply(null,closes),cmax=Math.max.apply(null,closes),amax=Math.max.apply(null,amts);
  var iw=W-L-R,ih=H-T-B;
  var ph=220, ah=150, gap=ih-ph-ah;
  var step=iw/(d.length-1);
  var px=function(i){return L+i*step};
  var py=function(v){return T+ph-(v-cmin)/(cmax-cmin||1)*ph};
  var ay=function(v){return T+ph+gap+ah-(v/amax)*ah};
  var s='<svg viewBox="0 0 '+W+' '+H+'" class="xchart">';
  for(var g=0;g<=4;g++){
    var gy=T+ph*g/4;
    s+='<line x1="'+L+'" y1="'+gy+'" x2="'+(W-R)+'" y2="'+gy+'" class="gl"/>';
    var gv=cmax-(cmax-cmin)*g/4;
    s+='<text x="'+(L-12)+'" y="'+(gy+4)+'" class="ax" text-anchor="end">'+n2(gv,1)+'</text>';
  }
  s+='<text x="'+(L-12)+'" y="'+(T-44)+'" class="ax" text-anchor="end">价格</text>';
  d.forEach(function(x,i){
    var y=ay(x[2]),h=T+ph+gap+ah-y;
    s+='<rect x="'+(px(i)-15)+'" y="'+y+'" width="30" height="'+Math.max(1,h)+'" class="xamt"><title>'+x[0]+' 成交额 '+n2(x[2])+' 亿</title></rect>';
    s+='<text x="'+px(i)+'" y="'+(y-8)+'" class="bval" text-anchor="middle">'+n2(x[2],0)+'</text>';
  });
  s+='<text x="'+(W-R+12)+'" y="'+(T+ph+gap+ah/2)+'" class="ax">成交额</text>';
  s+='<text x="'+(W-R+12)+'" y="'+(T+ph+gap+ah/2+20)+'" class="ax">(亿)</text>';
  s+='<polyline points="'+d.map(function(x,i){return px(i)+','+py(x[1])}).join(' ')+'" class="ln"/>';
  d.forEach(function(x,i){
    s+='<circle cx="'+px(i)+'" cy="'+py(x[1])+'" r="3.2" class="pt"><title>'+x[0]+' 收盘 '+n2(x[1])+'</title></circle>';
    var _up=(i%2===0);
    var _ly=_up?(py(x[1])-10):(py(x[1])+24);
    var _an=(i===0)?'start':(i===d.length-1?'end':'middle'),_dx=(i===0)?-10:(i===d.length-1?10:0);
    s+='<text x="'+(px(i)+_dx)+'" y="'+_ly+'" class="bval" text-anchor="'+_an+'">'+n2(x[1],1)+'</text>';
  });
  d.forEach(function(x,i){
    if((i%2===0&&i!==d.length-2)||i===d.length-1)s+='<text x="'+px(i)+'" y="'+(H-14)+'" class="ax" text-anchor="middle">'+x[0]+'</text>';
  });
  return s+'</svg>';
}
function svgBig(d){
  var W=1080,H=310,T=50,B=44,ih=H-T-B,mid=T+ih/2;
  var mx=Math.max.apply(null,d.map(function(x){return Math.abs(x[4])}))||1;
  var step=(W-110)/d.length,bw=Math.min(30,step*0.6);
  var s='<svg viewBox="0 0 '+W+' '+H+'" class="xchart"><line x1="40" y1="'+mid+'" x2="'+(W-40)+'" y2="'+mid+'" class="gl"/>';
  
  d.forEach(function(x,i){
    var h=Math.abs(x[4])/mx*(ih/2-20), y=x[4]>=0?mid-h:mid;
    var cx=55+i*step+step/2;
    s+='<rect x="'+(cx-bw/2)+'" y="'+y+'" width="'+bw+'" height="'+Math.max(1,h)+'" class="'+(x[4]>=0?'bup':'bdn')+'"><title>'+x[0]+' 大单净额 '+n2(x[4])+' 亿</title></rect>';
    var ly=x[4]>=0?(y-8):(y+h+20);
    s+='<text x="'+cx+'" y="'+ly+'" class="bval" text-anchor="middle">'+n2(x[4],1)+'</text>';
  });
  d.forEach(function(x,i){
    if((i%2===0&&i!==d.length-2)||i===d.length-1)s+='<text x="'+(55+i*step+step/2)+'" y="'+(H-12)+'" class="ax" text-anchor="middle">'+x[0]+'</text>';
  });
  return s+'</svg>';
}
function svgTurn(d){
  var W=760,H=214,T=24,B=34,ih=H-T-B;
  var mx=Math.max.apply(null,d.map(function(x){return x[3]}))||1;
  var step=(W-16)/d.length,bw=Math.min(24,step*0.6);
  var s='<svg viewBox="0 0 '+W+' '+H+'" class="xchart">';
  d.forEach(function(x,i){
    var h=x[3]/mx*ih,cx=8+i*step+step/2;
    s+='<rect x="'+(cx-bw/2)+'" y="'+(T+ih-h)+'" width="'+bw+'" height="'+h+'" class="xamt" data-tip="'+x[0]+' 换手 '+n2(x[3])+'%"><title>'+x[0]+' 换手 '+n2(x[3])+'%</title></rect>';
    s+='<text x="'+cx+'" y="'+(T+ih-h-8)+'" class="bval" text-anchor="middle">'+n2(x[3],1)+'</text>';
    if((i%2===0&&i!==d.length-2)||i===d.length-1)s+='<text x="'+cx+'" y="'+(H-12)+'" class="ax" text-anchor="middle">'+x[0]+'</text>';
  });
  return s+'</svg>';
}

/* ---- 主营业务规范：只写 1 个，最多 2 个 ---- */
function pickBiz(raw){
  var s=String(raw||'').replace(/\uff5c.*$/,'').trim();
  if(!s)return '';
  var GEN=/^(生产|销售|研发|服务|制造|技术研发|其他|其他业务|国际贸易|物流产业|等)$/;
  var lines=s.split('\n').map(function(x){return x.replace(/^\d+[、.．]\s*/,'').trim()}).filter(Boolean);
  var first=lines[0]||s;
  if(first.indexOf('：')>0&&first.split('：')[0].length<=6)first=first.split('：')[1];
  var parts=first.split(/[、，,\/]/).map(function(x){return x.replace(/[（(].*$/,'').replace(/\s+/g,'').replace(/[。；;]/g,'')}).filter(Boolean);
  parts=parts.filter(function(x){return !GEN.test(x)&&!/\d+(\.\d+)?%$/.test(x)});
  parts=parts.map(function(x){return x.replace(/等.*$/,'').replace(/(的)?(研发|生产|销售|制造|服务).*$/,'')}).filter(Boolean);
  if(!parts.length)return s.slice(0,14);
  var a=parts[0].slice(0,12);
  var b=parts[1]?parts[1].slice(0,12):'';
  return (b&&a.length<=9&&b.length<=9)?a+'、'+b:a;
}

/* ---- 空骨架 + 旧字段迁移 ---- */
var blankV2 = window.__blankV2 = function blankV2(code,name){
  return {code:code,name:name,
   overview:{price:'',shares:'',cap:'',revTTM:'',npTTM:'',dedTTM:'',ocfTTM:'',peTTM:'',nature:'',floatRatio:'',ind1:'',ind2:'',mainBiz:'',concept:''},
   industry:{logic:'',cycle:'',space:'',growth:'',competition:'',players:'',valueDist:'',chainLeader:'',upstream:'',upPricing:'',downstream:'',downPricing:'',policyCN:'',policyOS:''},
   biz:{tag:'',mainBiz:'',revenue:'',mix:[],exportPct:'',exportNote:'',stickiness:'',arpu:'',moat:'',model:'',capacity:'',staff:'',staffNote:''},
   equity:{controllerBrief:'',controllerPct:'',top10:[],floatNote:'',stockType:'',holders:'',holdersQ:[],instRatio:'',instQ:[],floatRatio:'',cultureItems:[]},
   risk:{dividend:[],dividendMid:null,dividendNote:'',unlock:[],unlockNote:'',trade:[],tradeNote:'',placement:[],pledge:'',goodwill:'',goodwillPct:'',invest:[],events:[]},
   fin:[],fin3:null,labels:[],val:{invType:'',valType:'',pe:'',pb:'',ps:'',peg:'',eval:''},
   flow:{daily:[]},news:[],munger:['','','','','','','','','','',''],
   conclusion:{mktRisk:'',mktReason:'',stkRisk:'',stkReason:'',invest:'',reason:'',strategy:'',entry:'',target:'',pos:'',stopLoss:'',takeProfit:''}};
}
function migrate(s){
  var v=blankV2(s.code,s.name),f=s.fields||{};
  function g(k){var x=(f[k]||{}).value;return x==null?'':String(x).split('｜')[0].trim()}
  function pv(x){var t=String(x||'').replace(/[%％,\s]/g,'');var n=parseFloat(t);if(isNaN(n))return String(x||'');if(Math.abs(n)<=1.5)n=n*100;return n.toFixed(2)+'%'}
  function num2(x){var n=parseFloat(String(x||'').replace(/,/g,''));return isNaN(n)?'':n.toFixed(2)}
  function num0(x){var n=parseFloat(String(x||'').replace(/,/g,''));return isNaN(n)?'':String(Math.round(n))}
  v.overview.price=g('K');v.overview.cap=num0(g('L'))||g('L');v.overview.shares=g('J');
  v.overview.ind1=g('G');v.overview.ind2=g('H');v.overview.concept=g('I');
  v.overview.nature=g('F');v.overview.floatRatio=pv(g('AR'));
  v.overview.revTTM=g('BB');v.overview.npTTM=g('BO');v.overview.dedTTM=g('BP');v.overview.ocfTTM=g('BR');v.overview.peTTM=num2(g('BV'))||g('BV');
  v.overview.mainBiz=BIZMAP[String(s.code)]||pickBiz(g('AC'));
  v.industry.logic=g('M');v.industry.space=g('O');
  var gq=parseFloat(String(g('Q')).replace(/[^0-9.\-]/g,''));
  v.industry.growth=isNaN(gq)?g('Q'):(Math.abs(gq)<=1?(gq*100).toFixed(2)+'%':gq.toFixed(2)+'%');
  v.industry.prosperity=g('N');
  v.industry.competition=g('R');v.industry.players=g('U');v.industry.valueDist=g('V');
  v.industry.upstream=g('X');v.industry.upPricing=g('Y');v.industry.downstream=g('Z');v.industry.downPricing=g('AA');
  v.industry.policyCN=g('W');
  v.biz.tag=g('AB');v.biz.mainBiz=g('AC');v.biz.model=g('AD');v.biz.stickiness=g('AG');v.biz.arpu=g('AH');v.biz.moat=g('AJ');
  v.biz.revenue=g('BB')?g('BB')+' 亿（Excel）':'';
  v.biz.exportPct=pv(g('BA'));v.biz.capacity=g('T');
  var mixRaw=g('AZ');if(mixRaw){v.biz.mix=mixRaw.split(/[；;\n]/).map(function(x){var m=x.split(/[:：]/);if(m.length<2)return null;var n=parseFloat(String(m[1]).replace(/[^0-9.]/g,''));return isNaN(n)?null:[m[0].trim(),n]}).filter(Boolean)}
  v.equity.controllerBrief=g('AK');
  v.equity.holders=g('AP')?(g('AP').replace(/[^0-9.]/g,'')+' 万户'):'';
  v.equity.instRatio=pv(g('AQ'));
  v.equity.floatRatio=pv(g('AR'));v.equity.stockType=g('AO');
  var cul=[];if(g('AM'))cul.push(['企业文化',g('AM')]);if(g('AN'))cul.push(['管理能力',g('AN')]);
  v.equity.cultureItems=cul;
  v.risk.pledge=g('AW');v.risk.goodwill=g('BN');
  if(g('AS'))v.risk.dividendNote='Excel：'+g('AS');
  if(g('AT'))v.risk.tradeNote='Excel：'+g('AT');
  if(g('AU'))v.risk.unlockNote='Excel：'+g('AU');
  if(g('AV')&&!/^无$/.test(g('AV')))v.risk.placement=[['—',g('AV'),'']];
  if(g('AX'))v.risk.invest=[['—',g('AX'),'','']];
  if(g('AY'))v.risk.events=[['',g('AY'),'']];
  v.val.invType=g('BT');v.val.valType=g('BU');
  v.val.pe=num2(g('BV'))||g('BV');v.val.pb=num2(g('BX'))||g('BX');v.val.ps=num2(g('BY'))||g('BY');v.val.peg=num2(g('BZ'))||g('BZ');
  v.val.eval=g('CA');
  ['CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY'].forEach(function(k,i){v.munger[i]=g(k)});
  v.conclusion.mktReason=g('CI');v.conclusion.stkReason=g('CN');
  v.conclusion.invest=g('CJ');v.conclusion.reason=g('CJ');v.conclusion.strategy=g('CK');v.conclusion.target=g('CL');
  v.finNote='财务数据来自 Excel（单期口径，非 TTM）；7.1–7.3 三表待补。';
  return v;
}

/* ---- 01 档案 ---- */
function investBadge(v){
  var t=String(v||'').trim();
  if(t==='是'||t==='观察')return '<span class="v2j ok" title="'+esc2(t)+'">✓</span>';
  if(t==='否')return '<span class="v2j no" title="否">✗</span>';
  return '';
}
function archive(){
  var list=DB.stocks.map(function(s,i){
    var _sum=(!s.v2&&s._v2Summary)||null; var v=s.v2||(typeof V2DATA!=='undefined'&&(V2DATA[String(s.code)+'|'+String(s.date||'')]||V2DATA[String(s.code)]))||(_sum?{coreTag:_sum.coreTag,overview:_sum.overview||{},conclusion:{invest:_sum.invest||''}}:{})||{},ov=v.overview||{},f=s.fields||{};
    var nm=String(s.name||'').replace(/^\*?ST/,'');
    var code=String(s.code||'');
    var price=ov.price||String((f.K||{}).value||'').split('｜')[0];
    // 港股股价只写数字，不显示「港元」等货币后缀（口径统一）
    if(/^HK/i.test(code))price=String(price).replace(/\s*(港元|港币|HKD|人民币|元)/gi,'').trim();
    var cap=ov.cap||String((f.L||{}).value||'').split('｜')[0];
    var capN=cap?n0(parseFloat(String(cap).replace(/,/g,''))):'—';
    var ind=ov.ind1||String((f.G||{}).value||'').split('｜')[0];
    var tag=s.tag||v.coreTag||(ov.concept?String(ov.concept).split(/[、,，]/)[0]:String((f.I||{}).value||'').split(/[、,，]/)[0]);
    var p=s.v2?(s.v2.overview?pctOf(s.v2):null):(_sum?_sum.pct:(v.overview?pctOf(v):null));
    var full=s.v2?!!(s.v2.fin4&&(s.v2.fin4.pl||[]).length&&s.v2.conclusion&&(s.v2.conclusion.invest||s.v2.conclusion.reason)):(_sum?!!_sum.full:false);
    var invest=(s.v2&&s.v2.conclusion)?(s.v2.conclusion.invest||''):(_sum?(_sum.invest||''):((v.conclusion&&v.conclusion.invest)||''));
    return {i:i,s:s,nm:nm,code:code,price:price,cap:capN,ind:ind,tag:tag,date:s.date||'',p:p,full:full,invest:invest};
  }).sort(function(a,b){
    var dk=function(x){var m=String(x||'').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);return m?(+m[1])*10000+(+m[2])*100+(+m[3]):0;};
    var d=dk(b.date)-dk(a.date);
    if(d)return d;
    return String(a.code).localeCompare(String(b.code))||(a.i-b.i);
  });
  var total=list.length;
  var rows=list.map(function(r,rank){
    var q=[r.code,r.nm,r.ind,r.tag].join('\n').toLowerCase();
    return '<tr data-q="'+esc2(q)+'" data-code="'+esc2(r.code)+'" data-nm="'+esc2(r.nm)+'" data-ind="'+esc2(r.ind)+'" data-idx="'+r.i+'"'+(r.i===UI.stock?' class="sel"':'')+'><td class="xnum" style="color:var(--muted)">'+(total-rank)+'</td><td class="xca" data-judge>'+investBadge(r.invest)+'</td><td class="nowrap"><b>'+esc2(r.nm)+'</b></td><td class="xnum">'+esc2(r.code)+'</td><td class="xnum">'+esc2(r.price||'—')+'</td>'+
      '<td class="xnum">'+esc2(r.cap)+'</td><td class="nowrap">'+esc2(r.ind||'—')+'</td>'+
      '<td><input class="tagin" data-tag="'+esc2(r.code)+'" value="'+esc2(r.tag||'')+'" placeholder="填 1 个核心标签"></td>'+
      '<td class="xnum">'+esc2(ymd(r.date))+'</td>'+
      '<td class="xnum">'+(r.p==null?'—':r.p+'%')+'</td></tr>';
  }).join('');
  return '<section class="xsec"><h3><i>01</i>个股档案<span class="xr">'+DB.stocks.length+' 只 · 按分析时间由近及远 · 概念/代码/名称/拼音首字母可搜</span></h3>'+
    '<div class="xbd"><div class="xsrch"><input id="v2q" placeholder="搜索：代码 / 名称 / 一级行业 / 核心概念 / 拼音首字母"><button id="v2sw">切换档案</button></div>'+
    '<div class="xtw xarc"><table class="xtbl"><thead><tr><th class="xra">编号</th><th class="xca">判定</th><th>名称</th><th class="xra">代码</th><th class="xra">股价</th><th class="xra">总市值(亿)</th><th>一级行业</th><th>核心概念</th><th class="xra">分析日</th><th class="xra">完整度</th></tr></thead><tbody id="v2rows">'+rows+'</tbody></table></div></div></section>';
}

/* ---- 02 概览 ---- */
function overview(d){
  var o=d.overview;
  function row(items){return '<div class="xrow">'+items.join('')+'</div>'}
  function cell(k,v,sub){var t=v===''||v==null?'—':String(v);
    // 货币单位（港元/元/美元等）用小字体显示，数字保持醒目
    t=esc2(t).replace(/\s*(亿港元|万港元|亿人民币|亿元人民币|港元|人民币|美元|亿元|万元)/g,function(m,u){return '<span class="cur">'+u+'</span>'});
    return '<div class="xcell"><span class="ck">'+esc2(k)+'</span><span class="cv">'+t+'</span>'+(sub?'<span class="cs">'+esc2(sub)+'</span>':'')+'</div>'}
  var h='';
  h+=row([cell('代码',d.code),cell('名称',d.name),cell('股价',o.price),cell('总股数(亿)',n2(parseFloat(o.shares),2)),cell('总市值(亿)',n0(parseFloat(String(o.cap).replace(/,/g,''))))]);
  h+=row([cell('营业收入',amt(o.revTTM)+' 亿','TTM'),cell('归母净利润',amt(o.npTTM)+' 亿','TTM'),cell('扣非净利润',amt(o.dedTTM)+' 亿','TTM'),cell('经营现金流',amt(o.ocfTTM)+' 亿','TTM'),cell('PE(TTM)',o.peTTM)]);
  h+=row([cell('企业性质',o.nature),cell('流通股占比',o.floatRatio)]);
  h+=row([cell('一级行业',o.ind1),cell('二级行业',o.ind2),cell('主营业务',o.mainBiz),cell('核心概念',o.concept)]);
  h+='<div class="xline" style="margin-top:10px;align-items:flex-start"><div class="xk">结论综述<br><span style="font-weight:400;font-size:10px;color:var(--muted)">≤200字 · 可编辑</span></div><div class="xv" style="flex:1">'+ta('overview.summary',o.summary,'从行业、业务、财务、估值、风险、资金六层给综合投资建议',4)+'</div></div>';
  return sec('02','个股概览',ttmSpan(d.finLabels||d.labels||['2022','2023','2024','2025','26Q3']),h);
}

/* ---- 03 行业 ---- */
function industry(d){
  var a=d.industry||{};
  var cyc=['筑底','衰退','复苏','上行','过热','下行'];
  var sel='<select data-v2="industry.cycle"><option value="">—</option>'+cyc.map(function(o){return '<option value="'+o+'"'+(a.cycle===o?' selected':'')+'>'+o+'</option>'}).join('')+'</select>';
  function src(s){return s?'<div class="xs">'+esc2(s)+'</div>':''}
  var h='<div class="xsub">3.1 行业整体</div><div class="xg xc3">'+
    '<div class="xit"><div class="xk">行业逻辑</div>'+ta('industry.logic',a.logic,'',3)+src(a.logicSrc)+'</div>'+
    '<div class="xit"><div class="xk">行业景气度（周期位置）</div>'+sel+src(a.prosperitySrc)+'</div>'+
    '<div class="xit"><div class="xk">行业市场空间</div>'+ta('industry.space',a.space,'',4)+src(a.spaceSrc)+'</div>'+
    '<div class="xit"><div class="xk">行业复合增速（CAGR）</div>'+ta('industry.cagr',a.cagr||a.growth,'',3)+src(a.cagrSrc||a.growthSrc)+'</div>'+
    '<div class="xit"><div class="xk">行业竞争格局</div>'+ta('industry.competition',a.competition,'',3)+src(a.competitionSrc)+'</div>'+
    '<div class="xit"><div class="xk">行业头部玩家</div>'+ta('industry.players',a.players,'',3)+src(a.playersSrc)+'</div></div>';
  h+='<div class="xsub">3.2 竞争分析</div><div class="xg xc3">'+
    '<div class="xit"><div class="xk">产业价值分布</div>'+ta('industry.valueDist',a.valueDist,'',3)+'</div>'+
    '<div class="xit"><div class="xk">产业链链主</div>'+ta('industry.chainLeader',a.chainLeader,'',3)+'</div>'+
    '<div class="xit"><div class="xk">上游原材料</div>'+ta('industry.upstream',a.upstream,'',3)+'</div>'+
    '<div class="xit"><div class="xk">对上游定价权</div>'+ta('industry.upPricing',a.upPricing,'',3)+'</div>'+
    '<div class="xit"><div class="xk">下游客户</div>'+ta('industry.downstream',a.downstream,'',3)+src(a.downstreamSrc)+'</div>'+
    '<div class="xit"><div class="xk">对下游定价权</div>'+ta('industry.downPricing',a.downPricing,'',3)+'</div></div>';
  h+='<div class="xsub">3.3 政策分析</div><div class="xg xc2">'+
    '<div class="xit"><div class="xk">国内政策</div>'+ta('industry.policyCN',a.policyCN,'',4)+src(a.policyCNSrc)+'</div>'+
    '<div class="xit"><div class="xk">国外政策</div>'+ta('industry.policyOS',a.policyOS,'',4)+src(a.policyOSSrc)+'</div></div>';
  return sec('03','行业分析','文字可改',h);
}

/* ---- 04 业务 ---- */
function biz(d){
  var b=d.biz||{};
  var mix=b.mix||[];
  var leg=mix.map(function(x,i){return '<div class="lg"><i class="pc'+i+'"></i>'+esc2(x[0])+'<b>'+x[1]+'%</b></div>'}).join('');
  var h='<div class="xline"><div class="xk">一句话标签</div><div class="xv">'+esc2(b.tag||'')+'</div></div>';
  h+='<div class="xduo"><div class="xcard"><div class="xk">主营业务收入结构'+(b.mixYear?'（'+esc2(b.mixYear)+'）':'')+'</div>'+
     '<div class="xpiebox">'+(mix.length?pie(mix)+'<div class="xleg">'+leg+'</div>':'<div class="xnil">—</div>')+'</div>'+
     '<div class="xs">'+esc2(b.revenue||'')+'</div></div>'+
     '<div class="xcard"><div class="xk">产品市占率 / 出口占比</div>'+
     '<div style="display:flex;gap:18px;align-items:flex-start;margin-top:6px">'+
     '<div style="flex:1"><div class="xs">产品市占率</div><div class="big" style="font-size:18px">'+esc2(b.marketShare||'')+'</div><div class="xs">'+esc2(b.marketShareNote||'')+'</div></div>'+
     '<div style="flex:0 0 38%"><div class="xs">出口占比</div><div class="big" style="font-size:18px">'+esc2(b.exportPct||'')+'</div><div class="xs">'+esc2(b.exportNote||'')+'</div></div>'+
     '</div></div></div>';
  h+='<div class="xg xc2" style="margin-top:10px">'+
     '<div class="xit"><div class="xk">客户粘性</div>'+ta('biz.stickiness',b.stickiness,'',2)+'</div>'+
     '<div class="xit"><div class="xk">客单价</div>'+ta('biz.arpu',b.arpu,'',2)+'</div>'+
     '<div class="xit"><div class="xk">获客成本</div>'+ta('biz.cac',b.cac,'',2)+'</div>'+
     '<div class="xit"><div class="xk">产品/服务体验</div>'+ta('biz.ux',b.ux,'',2)+'</div>'+
     '<div class="xit"><div class="xk">销售模式</div>'+ta('biz.salesModel',b.salesModel,'',2)+'</div>'+
     '<div class="xit"><div class="xk">护城河分析</div>'+ta('biz.moat',b.moat,'',3)+'</div>'+
     '<div class="xit"><div class="xk">商业模式</div>'+ta('biz.model',b.model,'',3)+'</div>'+
     '<div class="xit"><div class="xk">产能分析</div>'+ta('biz.capacity',b.capacity,'',3)+(b.capacitySrc?'<div class="xs">'+esc2(b.capacitySrc)+'</div>':'')+'</div>'+
     '<div class="xit"><div class="xk">价格/成本分析</div>'+ta('biz.priceCost',b.priceCost,'产品具体售价（定价权/历史高低位）与单位生产成本拆解',3)+(b.priceCostSrc?'<div class="xs">'+esc2(b.priceCostSrc)+'</div>':'')+'</div>'+
     '<div class="xit"><div class="xk">员工待遇</div>'+ta('biz.staffPay',b.staffPay||b.staff,'',3)+(b.staffNote?'<div class="xs">'+esc2(b.staffNote)+'</div>':'')+'</div></div>';
  return sec('04','业务分析','',h);
}

/* ---- 05 股权 ---- */
function equity(d){
  var e=d.equity;
  function tb(rows,pctLabel){
    return '<div class="xtw"><table class="xtbl"><thead><tr><th>#</th><th>股东名称</th><th>性质</th><th class="xra">持股</th><th class="xra">'+(pctLabel||'占比')+'</th></tr></thead><tbody>'+
      rows.map(function(r,i){var nat=r[2]||r[1]||'—';return '<tr><td class="xnum">'+(i+1)+'</td><td>'+esc2(r[0])+'</td><td>'+esc2(nat)+'</td><td class="xnum">'+esc2(r[3])+'</td><td class="xnum">'+esc2(r[4])+'</td></tr>'}).join('')+'</tbody></table></div>';
  }
  function sameHolders(a,b){
    if(!a||!b||a.length!==b.length||!a.length)return false;
    for(var i=0;i<a.length;i++){
      if(String(a[i][0]||'').trim()!==String(b[i][0]||'').trim())return false;
    }
    return true;
  }
  var h='<div class="xline" style="align-items:flex-start"><div class="xk">实控人简介<br><span style="font-weight:400;font-size:10px;color:var(--muted)">背景 / 履历 / 风格</span></div><div class="xv" style="flex:1">'+ta('equity.controllerBrief',e.controllerBrief,'出生年份、学历、早期经历、创业经历、经营风格',6)+'</div></div>';
  h+='<div class="xline" style="align-items:flex-start"><div class="xk">治理与风评</div><div class="xv" style="flex:1">'+ta('equity.controllerAnalysis',e.controllerAnalysis,'治理、员工/供应商/股东口碑、争议',3)+'</div></div>';
  h+='<div class="xline"><div class="xk">实控人股权占比（含一致行动人）</div><div class="xv"><b>'+esc2(e.controllerPct)+'</b></div></div>';
  var topNil='<div class="xnil">暂未提供前十大股东，待补。</div>';
  var t10=e.top10||[], t10f=e.top10Float||[];
  h+='<div class="xsub">十大股东</div>'+(t10.length?tb(t10,'占总股本'):topNil);
  h+='<div class="xsub">十大流通股东</div>';
  if(t10f.length){
    if(sameHolders(t10,t10f)){
      h+='<div class="xnote" style="margin-top:4px;padding:7px 10px;background:var(--card2);border:1px solid var(--line);border-radius:6px;color:var(--ink2)">全流通结构：前十大流通股东名单与上方十大股东完全一致。'+(e.floatNote?('<div style="margin-top:4px;color:var(--muted)">'+esc2(e.floatNote)+'</div>'):'')+'</div>'+
         '<details class="dp-mob-more" style="margin-top:6px"><summary>查看按流通股本占比明细</summary>'+tb(t10f,'占流通股')+'</details>';
    }else{
      h+=tb(t10f,'占流通股')+(e.floatNote?'<div class="xnote">'+esc2(e.floatNote)+'</div>':'');
    }
  }else if(t10.length){
    var hasLock=t10.some(function(r){return /限售/.test(String(r[1]||'')+String(r[2]||''));});
    var tip=hasLock?'当前十大股东含限售股，独立十大流通股东明细待补充。':'全流通结构或历史分片未单列流通股表（通常与上方十大股东一致）。';
    h+='<div class="xnote" style="margin-top:4px;padding:7px 10px;background:var(--card2);border:1px solid var(--line);border-radius:6px;color:var(--muted)">'+tip+(e.floatNote?('<div style="margin-top:4px">'+esc2(e.floatNote)+'</div>'):'')+'</div>';
  }else{
    h+='<div class="xnote">'+esc2(e.floatNote||'')+'</div>';
  }
  var hq=e.holdersQ||[],iq=e.instQ||[];
  var hlab=hq.length?'点击看近 5 年季度变化':'暂无季度序列';
  var ilab=iq.length?'点击看近 5 年季度变化':'暂无季度序列';
  h+='<div class="xg xc4" style="margin-top:10px">'+
     it('股票类型',e.stockType)+
     '<div class="xit"><div class="xk">股东人数</div><div class="xv xnum xclick" data-v2modal="holders">'+esc2(e.holders)+'</div><div class="xs">'+hlab+'</div></div>'+
     '<div class="xit"><div class="xk">机构占比</div><div class="xv xnum xclick" data-v2modal="inst">'+esc2(e.instRatio)+'</div><div class="xs">'+ilab+'</div></div>'+
     it('流通股占比',e.floatRatio)+'</div>';
  var cul=e.cultureItems||[];
  if(cul.length)h+='<div class="xsub">企业文化</div><div class="xcults">'+cul.map(function(x){return '<div class="xcul"><i>'+esc2(x[0])+'</i><span>'+esc2(x[1])+'</span></div>'}).join('')+'</div><div class="xnote">来源：公司官网</div>';
  return sec('05','股权分析','',h);
}

/* ---- 06 风险 ---- */
/* 增减持金额估算：变动股数 × 当期均价；增持 +、减持 -，红涨绿跌 */
function tradeSign(x){
  var s=String((x||[])[2]||'')+String((x||[])[1]||'');
  if(/减持|卖出|减少|转出|清仓/.test(s))return '-';
  if(/增持|买入|增加|新进|增持/.test(s))return '+';
  return '';
}
function tradeAmt(x,d){
  var sg=tradeSign(x),cls=sg==='-'?'down':(sg==='+'?'up':'');
  function fmt(v){return (sg||'')+String(v).replace(/^[+\-＋－≈\s]+/,'')}
  var raw=x&&x[5];
  if(raw!==undefined&&raw!==null&&String(raw).trim()!==''&&String(raw).trim()!=='—'){
    var sv=String(raw).replace(/^[+\-＋－≈\s]+/,'');
    var v=/[\u4e00-\u9fa5亿万元]/.test(sv)?sv:(n2(sv,2)+'亿');
    return {v:fmt(v),cls:cls,tip:String((x&&x[6])||'')};
  }
  var mm=String((x||[])[2]||'').match(/([\d,.]+)\s*(亿股|万股|股)/);
  if(!mm)return {v:'—',cls:'',tip:''};
  var qty=Number(mm[1].replace(/,/g,''));
  if(mm[2]==='亿股')qty*=1e8; else if(mm[2]==='万股')qty*=1e4;
  var per=String((x||[])[0]||'');
  var px=Number(((d&&d.risk&&d.risk.tradePx)||{})[per]||0);
  if(!px||isNaN(px))return {v:'—',cls:'',tip:''};
  return {v:fmt(n2(qty*px/1e8,2)+'亿'),cls:cls,tip:per+'均价 '+n2(px,2)+' 元 × '+mm[0]+'（估算）'};
}
function risk(d){
  var r=(d&&d.risk)||{};
  var asArr=function(v){return Array.isArray(v)?v:[]};
  var arrDiv=asArr(r.dividend),arrUl=asArr(r.unlock),arrTr=asArr(r.trade),arrPl=asArr(r.placement),arrInv=asArr(r.invest),arrEv=asArr(r.events);
  function divRow(x){
    if(x.length>=7)return '<tr><td>'+esc2(x[0])+'</td><td class="xnum">'+esc2(x[1])+'</td><td>'+esc2(x[2])+'</td><td class="xnum">'+esc2(x[3])+'</td><td class="xnum">'+esc2(x[4])+'</td><td class="xnum">'+esc2(x[5])+'</td><td class="xnum">'+esc2(x[6])+'</td></tr>';
    return '<tr><td>'+esc2(x[0])+'</td><td class="xnum">'+n0(x[1])+'</td><td class="xnum">'+n2(x[2])+'</td><td class="xnum">'+n2(x[3])+'</td><td class="xnum">'+esc2(x[4])+'</td><td class="xnum">'+esc2(x[5])+'</td></tr>';
  }
  var _d7=arrDiv.some(function(x){return x.length>=7})||(r.dividendMid&&r.dividendMid.length>=7);
  var dv='<div class="xtw"><table class="xtbl"><thead><tr><th>年度</th>'+(_d7?'<th>公告日</th><th>分红方案</th>':'<th class="xra">期末市值(亿)</th>')+'<th class="xra">分红(亿)</th><th class="xra">归母净利(亿)</th><th class="xra">分红比例</th><th class="xra">股息率</th></tr></thead><tbody>'+
    (r.dividendMid&&r.dividendMid.length?divRow(r.dividendMid):'')+
    arrDiv.map(divRow).join('')+
    '</tbody></table></div><div class="xnote">'+esc2(String(r.dividendNote||'—').replace(/^Excel：\s*/,''))+'</div>';
  var ul='<div class="xtw xtall"><table class="xtbl"><thead><tr><th>解禁日</th><th class="xra">数量(股)</th><th class="xra">当日收盘</th><th class="xra">金额(亿)</th><th>限售原因</th></tr></thead><tbody>'+
    arrUl.map(function(x){return '<tr><td class="xnum">'+esc2(x[0])+'</td><td class="xnum">'+esc2(x[1])+'</td><td class="xnum">'+esc2(x[2])+'</td><td class="xnum">'+(x[3]===''||x[3]==null||isNaN(Number(x[3]))?esc2(x[3]||'—'):n2(x[3]))+'</td><td>'+esc2(x[4])+'</td></tr>'}).join('')+'</tbody></table></div><div class="xnote">'+esc2(r.unlockNote)+'</div>';
  var _tf=arrTr[0],_timeFirst=_tf&&/^\d{4}(Q\d|[-/]\d)/.test(String(_tf[0]||''));
  var tr='<div class="xtw"><table class="xtbl"><thead><tr>'+(_timeFirst?'<th>时间</th><th>股东</th><th class="xra">变动</th><th class="xra">说明 / 持股</th><th class="xra">金额(估)</th>':'<th>股东</th><th>类型</th><th class="xra">变动</th><th class="xra">占总股本</th><th class="xra">金额(估)</th>')+'</tr></thead><tbody>'+
    arrTr.map(function(x){
      var c4=esc2(x[3]),c5=esc2(x[4]);
      var _v4=String(x[4]||''),_isAmt=!/%$/.test(_v4)&&/(亿|万|元|港元|\$)/.test(_v4);
      var _a=tradeAmt(x,d),_tip=_a.tip?(' title="'+esc2(_a.tip)+'"'):'';
      var _ac='<span class="xnum'+(_a.cls?' '+_a.cls:'')+'"'+_tip+'>'+esc2(_a.v)+'</span>';
      var _last=(_isAmt&&_v4)?c5:_ac;
      if(_timeFirst&&!_isAmt){c4=c4+'（'+c5+'）';_last=_ac}
      return '<tr><td>'+esc2(x[0])+'</td><td>'+esc2(x[1])+'</td><td class="xnum">'+esc2(x[2])+'</td><td class="xnum">'+c4+'</td><td class="xnum">'+_last+'</td></tr>'
    }).join('')+'</tbody></table></div><div class="xnote">'+esc2(String(r.tradeNote||'—').replace(/^Excel：\s*/,''))+'</div>';
  var pl='<div class="xtw"><table class="xtbl"><thead><tr><th>日期</th><th>方案</th><th class="xra">募资</th></tr></thead><tbody>'+
    arrPl.map(function(x){return '<tr><td class="xnum">'+esc2(x[0])+'</td><td>'+esc2(x[1])+'</td><td class="xnum">'+esc2(x[2])+'</td></tr>'}).join('')+'</tbody></table></div>';
  var inv='<div class="xtw"><table class="xtbl"><thead><tr><th>时间</th><th>标的</th><th class="xra">对价</th><th class="xra">当前市值</th></tr></thead><tbody>'+
    arrInv.map(function(x){return '<tr><td class="xnum">'+esc2(x[0])+'</td><td>'+esc2(x[1])+'</td><td class="xnum">'+esc2(x[2])+'</td><td class="xnum">'+esc2(x[3])+'</td></tr>'}).join('')+'</tbody></table></div>';
  var ev='<div class="xtw"><table class="xtbl"><thead><tr><th>日期</th><th>事项</th><th class="xra">原文</th></tr></thead><tbody>'+
    arrEv.map(function(x){return '<tr><td class="xnum">'+esc2(x[0])+'</td><td>'+esc2(x[1])+'</td><td class="xra">'+(x[2]?'<a href="'+esc2(x[2])+'" target="_blank" rel="noopener">链接</a>':'—')+'</td></tr>'}).join('')+'</tbody></table></div>';
  var h='';
  var nil='<div class="xnil">—</div>';
  h+='<div class="xsub">分红（近 5 年，含中期）</div>'+((arrDiv.length||r.dividendMid)?dv:'<div class="xnote">'+esc2(r.dividendNote||'—')+'</div>');
  h+='<div class="xsub">限售解禁</div>'+(arrUl.length?ul:'<div class="xnote">'+esc2(r.unlockNote||'—')+'</div>');
  h+='<div class="xsub">历史增减持</div>'+(arrTr.length?tr:'<div class="xnote">'+esc2(r.tradeNote||'—')+'</div>');
  h+='<div class="xsub">增发</div>'+(arrPl.length?pl:(typeof r.placement==='string'&&r.placement.trim()?'<div class="xnote">'+esc2(r.placement)+'</div>':nil));
  h+='<div class="xsub">质押 / 商誉</div>'+'<div class="xg xc3">'+it('质押比例',r.pledge)+it('商誉金额',r.goodwill)+it('商誉占净资产',r.goodwillPct)+'</div>';
  h+='<div class="xsub">重要投资及对外持股</div>'+(arrInv.length?inv:(typeof r.invest==='string'&&r.invest.trim()?'<div class="xnote">'+esc2(r.invest)+'</div>':nil));
  h+='<div class="xsub">重大事项</div>'+(arrEv.length?ev:nil);
  h+='<div class="xsub">其他风险</div>'+ta('risk.otherRisk',r.otherRisk||'','其他未归类风险（商誉、担保、诉讼、监管、供应链等），可编辑',3);
  return sec('06','风险排查','',h);
}

/* ---- 07 财务 ---- */
function fmtQ(v,isH){
  if(v==null)return '—';
  if(isH)return v>=10000?(n2(v/10000,2)+' 万户'):(Math.round(v).toLocaleString('en-US')+' 户');
  return n2(v,2)+'%';
}
function quarterBar(series,unit,dp){
  var v=series.map(function(x){return x[1]});
  var W=1200,H=400,P=90,T=70,B=50,R=30;
  var mn=Math.min.apply(null,v),mx=Math.max.apply(null,v);
  var lo=Math.min(mn,0),hi=Math.max(mx,0),span=(hi-lo)||1;
  var ih=H-T-B,iw=(W-P-R)/v.length,bw=Math.min(34,iw*0.6);
  var isH=(unit==='户');
  var qLab=function(gv,ax){return isH?(gv>=1000?n2(gv/10000,1):Math.round(gv)):n2(gv,ax?0:1)};
  var s='<svg viewBox="0 0 '+W+' '+H+'" class="xchart2">';
  s+='<text x="'+P+'" y="24" class="ax">单位：'+(isH?'万户':'%')+'</text>';
  for(var g=0;g<=4;g++){
    var gy=T+ih*g/4;
    s+='<line x1="'+P+'" y1="'+gy+'" x2="'+(W-R)+'" y2="'+gy+'" class="gl"/>';
    var gv=hi-(hi-lo)*g/4;
    s+='<text x="'+(P-10)+'" y="'+(gy+4)+'" class="ax" text-anchor="end">'+qLab(gv,1)+'</text>';
  }
  v.forEach(function(val,k){
    var h=Math.abs(val)/span*ih,y=T+ih-h,x=P+k*iw+(iw-bw)/2;
    s+='<rect x="'+x+'" y="'+y+'" width="'+bw+'" height="'+Math.max(1,h)+'" class="'+(k===v.length-1?'bcur':'bpre')+'"><title>'+series[k][0]+' '+fmtQ(val,isH)+'</title></rect>';
    s+='<text x="'+(x+bw/2)+'" y="'+(y-8)+'" class="bval" text-anchor="middle">'+qLab(val)+'</text>';
  });
  series.forEach(function(x,k){
    s+='<text x="'+(P+k*iw+iw/2)+'" y="'+(H-B+26)+'" class="bax" text-anchor="middle">'+x[0]+'</text>';
  });
  return s+'</svg>';
}
function finBar(m,labels){
  var v=m.v, W=900,H=420,P=96,R=56,T=82,B=104;
  var nums=v.filter(function(x){return x!=null&&x!==''&&!isNaN(x)});
  if(!nums.length)return '<div class="xnil">暂无可绘制的数值序列</div>';
  var mn=Math.min.apply(null,nums),mx=Math.max.apply(null,nums);
  var lo=Math.min(mn,0),hi=Math.max(mx,0),span=(hi-lo)||1;
  var ih=H-T-B,iw=(W-P-R)/v.length,bw=Math.min(96,iw*0.46);
  var y0=T+ih*(hi/span);
  var s='<svg viewBox="0 0 '+W+' '+H+'" class="xchart2">';
  s+='<text x="'+P+'" y="'+(T-46)+'" class="ax">单位：'+(m.pct?'%':'亿元')+'</text>';
  for(var g=0;g<=4;g++){
    var gy=T+ih*g/4;
    s+='<line x1="'+P+'" y1="'+gy+'" x2="'+(W-R)+'" y2="'+gy+'" class="gl"/>';
    var gv=hi-(hi-lo)*g/4;
    s+='<text x="'+(P-10)+'" y="'+(gy+4)+'" class="ax" text-anchor="end">'+(m.pct?n2(gv,0)+'%':amt(gv))+'</text>';
  }
  if(lo<0)s+='<line x1="'+P+'" y1="'+y0+'" x2="'+(W-R)+'" y2="'+y0+'" class="gl" style="stroke:var(--muted);opacity:.6"/>';
  v.forEach(function(val,k){
    var x=P+k*iw+(iw-bw)/2;
    s+='<text x="'+(x+bw/2)+'" y="'+(H-48)+'" class="bax" text-anchor="middle">'+labels[k]+'</text>';
    if(val==null||val===''||isNaN(val)){
      s+='<text x="'+(x+bw/2)+'" y="'+(y0-10)+'" class="ax" text-anchor="middle">—</text>';
      return;
    }
    var h=Math.abs(val)/span*ih;
    var y=val>=0?y0-h:y0;
    s+='<rect x="'+x+'" y="'+y+'" width="'+bw+'" height="'+Math.max(1,h)+'" class="'+(k===v.length-1?'bcur':'bpre')+'"><title>'+labels[k]+' '+(m.pct?n2(val,1)+'%':amt(val)+' 亿')+'</title></rect>';
    var lab=m.pct?n2(val,1)+'%':amt(val);
    var ly=val>=0?(y-12):(y+h+24);
    s+='<text x="'+(x+bw/2)+'" y="'+ly+'" class="bval" text-anchor="middle">'+lab+'</text>';
    if(k>0&&v[k-1]!=null&&v[k-1]!==''&&v[k-1]!==0&&!isNaN(v[k-1])){
      var yo=(val-v[k-1])/Math.abs(v[k-1])*100;
      s+='<text x="'+(x+bw/2)+'" y="'+(H-26)+'" class="byoy" text-anchor="middle">'+(yo>0?'+':'')+n2(yo,1)+'%</text>';
    }
  });
  return s+'</svg>';
}
function finTable(m,labels){
  var rows=labels.map(function(l,k){
    var val=m.v[k];
    var valid=(val!=null&&val!==''&&!isNaN(val));
    var prev=k>0?m.v[k-1]:null;
    var prevValid=(prev!=null&&prev!==''&&prev!==0&&!isNaN(prev));
    var yo=(valid&&prevValid)?((val-prev)/Math.abs(prev)*100):null;
    return '<tr><td>'+l+'</td><td class="xnum">'+(valid?(m.pct?n2(val,2)+'%':amt(val)):'—')+'</td><td class="xnum">'+(yo==null?'—':(yo>0?'+':'')+n2(yo,1)+'%')+'</td></tr>';
  }).join('');
  return '<div class="xtw" style="margin-top:8px"><table class="xtbl"><thead><tr><th>期间</th><th class="xra">数值'+(m.pct?'':'（亿）')+'</th><th class="xra">同比</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
/* ---- 7.4 杜邦分析（优先近4季TTM，缺项自动回退前一年年报并标注分期） ---- */
function deriveDupont(d){
  if(d && d.dupont && d.dupont.roe != null) return d.dupont;
  var F=d && d.fin4, L=(d && d.finLabels)||[];
  if(!F || !L.length) return null;
  // 存量分片无单独 TTM 时，按规则回退抓取最近一个完整财年的年报数据
  var idx=-1;
  for(var i=L.length-1;i>=0;i--){
    if(/^\d{4}$/.test(String(L[i]).trim())){ idx=i; break; }
  }
  if(idx<0) idx=L.length-1;
  var periodLabel=/^\d{4}$/.test(String(L[idx]).trim())?(L[idx]+'年报（TTM缺项，回退前一完整财年）'):(L[idx]+'（最新披露期）');
  function pick(arr, names){
    if(!arr) return null;
    for(var n=0;n<names.length;n++){
      for(var j=0;j<arr.length;j++){
        if(arr[j].k===names[n]){
          var v=arr[j].v && arr[j].v[idx];
          if(v!=null&&v!==''&&!isNaN(v)) return Number(v);
        }
      }
    }
    return null;
  }
  var rev=pick(F.pl,['营业收入']);
  var cost=pick(F.pl,['营业成本']);
  var gm=pick(F.pl,['毛利率']);
  var sf=pick(F.pl,['销售费用']);
  var mf=pick(F.pl,['管理费用']);
  var rd=pick(F.pl,['研发费用']);
  var ff=pick(F.pl,['财务费用']);
  var tax=pick(F.pl,['所得税费用']);
  var np=pick(F.pl,['归母净利润','净利润']);
  var roeRep=pick(F.pl,['ROE(加权)','ROE']);
  var assets=pick(F.bs,['总资产']);
  var eq=pick(F.bs,['归母净资产','所有者权益合计']);
  var dar=pick(F.bs,['资产负债率']);
  var cash=pick(F.bs,['总现金','货币资金']);
  var inv=pick(F.bs,['存货']);
  var ar=pick(F.bs,['应收票据及应收账款','应收账款']);
  var fix=pick(F.bs,['固定资产']);
  var debt=pick(F.bs,['总负债']);
  if(debt==null && assets!=null && dar!=null) debt=assets*dar/100;
  if(rev==null || np==null || assets==null || !rev || !assets) return null;
  if(eq==null && assets!=null && dar!=null) eq=assets*(1-dar/100);
  if(!eq) return null;
  var npm=np/rev*100;
  var ato=rev/assets;
  var em=assets/eq;
  var roeCalc=npm*ato*em;
  var feeSum=(sf||0)+(mf||0)+(rd||0)+(ff||0);
  var expRatio=rev?(feeSum/rev*100):null;
  var drv=npm>=15?'高盈利能力（高净利率）':(ato>=1.0?'高资产周转率':'财务杠杆（权益乘数）');
  return {
    period: periodLabel,
    basis: 'annual',
    roe: Number(roeCalc.toFixed(2)),
    roeReported: roeRep,
    netMargin: Number(npm.toFixed(2)),
    assetTurnover: Number(ato.toFixed(2)),
    equityMultiplier: Number(em.toFixed(2)),
    netProfit: Number(np.toFixed(2)),
    revenue: Number(rev.toFixed(2)),
    avgAssets: Number(assets.toFixed(2)),
    avgEquity: Number(eq.toFixed(2)),
    cost: cost!=null?Number(cost.toFixed(2)):null,
    grossMargin: gm!=null?Number(gm.toFixed(2)):(cost!=null?Number(((rev-cost)/rev*100).toFixed(2)):null),
    expenseRatio: expRatio!=null?Number(expRatio.toFixed(2)):null,
    tax: tax!=null?Number(tax.toFixed(2)):null,
    cash: cash!=null?Number(cash.toFixed(2)):null,
    inventory: inv!=null?Number(inv.toFixed(2)):null,
    receivables: ar!=null?Number(ar.toFixed(2)):null,
    fixedAssets: fix!=null?Number(fix.toFixed(2)):null,
    totalAssets: Number(assets.toFixed(2)),
    totalDebt: debt!=null?Number(debt.toFixed(2)):null,
    parentEquity: Number(eq.toFixed(2)),
    debtRatio: dar!=null?Number(dar.toFixed(2)):Number(((assets-eq)/assets*100).toFixed(2)),
    note: '未提供近4季度完整TTM口径，已自动回退采用 '+L[idx]+' 年度报告数据进行杜邦分解（归母净利润/期末净资产口径）。',
    diagnosis: '核心驱动偏重'+drv+'；净利率 '+npm.toFixed(2)+'% × 总资产周转率 '+ato.toFixed(2)+'次 × 权益乘数 '+em.toFixed(2)+'倍 ＝ 拆解ROE '+roeCalc.toFixed(2)+'%'+(roeRep!=null?'（财报加权ROE '+roeRep.toFixed(2)+'%）':'')+'。'
  };
}
function renderDupont(d){
  var dp=deriveDupont(d);
  if(!dp) return '';
  function fyi(v){ return (v==null||isNaN(v))?'—':(amt(v)+' 亿'); }
  function fpct(v){ return (v==null||isNaN(v))?'—':(n2(v,2)+'%'); }
  function fnum(v,u){ return (v==null||isNaN(v))?'—':(n2(v,2)+(u||'')); }
  var isTtm=(dp.basis==='ttm');
  var badge='<span class="dp-badge '+(isTtm?'ttm':'ann')+'">分期口径：'+esc2(dp.period||'')+'</span>';
  var cashDebt=(dp.cash!=null&&dp.totalDebt&&dp.totalDebt>0)?(n2(dp.cash/dp.totalDebt,2)+'x'):'—';

  var profitItems=[
    ['营业成本', fyi(dp.cost)],
    ['销售毛利率', fpct(dp.grossMargin)],
    ['期间费用率', fpct(dp.expenseRatio)],
    ['所得税费用', fyi(dp.tax)]
  ];
  if(dp.da!=null) profitItems.push(['折旧摊销', fyi(dp.da)]);

  var assetItems=[];
  if(dp.currentAssets!=null) assetItems.push(['流动资产', fyi(dp.currentAssets)]);
  if(dp.nonCurrentAssets!=null) assetItems.push(['非流动资产', fyi(dp.nonCurrentAssets)]);
  assetItems.push(['货币资金/现金', fyi(dp.cash)]);
  if(dp.inventory!=null) assetItems.push(['存货', fyi(dp.inventory)]);
  if(dp.receivables!=null) assetItems.push(['应收账款', fyi(dp.receivables)]);
  if(dp.fixedAssets!=null && dp.currentAssets==null) assetItems.push(['固定资产', fyi(dp.fixedAssets)]);

  var levItems=[
    ['资产负债率', fpct(dp.debtRatio)],
    ['总负债', fyi(dp.totalDebt)],
    ['归母净资产', fyi(dp.parentEquity!=null?dp.parentEquity:dp.avgEquity)],
    ['现金/总负债', cashDebt]
  ];
  if(dp.netProfitParent!=null) levItems.push(['归母净利(TTM)', fyi(dp.netProfitParent)]);

  function kvList(arr){
    return arr.map(function(x){
      return '<div class="dp-kv"><span>'+esc2(x[0])+'</span><b>'+esc2(x[1])+'</b></div>';
    }).join('');
  }

  var fiveStep='';
  if(dp.taxBurden!=null && dp.interestBurden!=null && dp.opMargin!=null){
    fiveStep='<div class="dp-5bar">'+
      '<div class="dp-5hd">五因子拓展杜邦分解（Extended 5-Step DuPont）</div>'+
      '<div class="dp-5row">'+
        '<div class="dp-5cell"><span>税负因子</span><b>'+fpct(dp.taxBurden)+'</b><i>净利 ÷ 利润总额</i></div>'+
        '<div class="dp-5op">×</div>'+
        '<div class="dp-5cell"><span>非经营/利息因子</span><b>'+fpct(dp.interestBurden)+'</b><i>利润总额 ÷ 营业利润</i></div>'+
        '<div class="dp-5op">×</div>'+
        '<div class="dp-5cell"><span>营业利润率</span><b>'+fpct(dp.opMargin)+'</b><i>营业利润 ÷ 营收</i></div>'+
        '<div class="dp-5op">×</div>'+
        '<div class="dp-5cell"><span>总资产周转率</span><b>'+fnum(dp.assetTurnover,' 次')+'</b><i>营收 ÷ 总资产</i></div>'+
        '<div class="dp-5op">×</div>'+
        '<div class="dp-5cell"><span>权益乘数</span><b>'+fnum(dp.equityMultiplier,' 倍')+'</b><i>总资产 ÷ 净资产</i></div>'+
        '<div class="dp-5op">=</div>'+
        '<div class="dp-5cell hi"><span>ROE</span><b>'+fpct(dp.roe)+'</b><i>恒等校验</i></div>'+
      '</div></div>';
  }

  function fshort(v){
    if(v==null||isNaN(v)) return '—';
    var av=Math.abs(v);
    if(av>=1000) return Math.round(v).toLocaleString('en-US')+'亿';
    if(av>=100) return Math.round(v)+'亿';
    return n2(v,1)+'亿';
  }
  var mobQuick=[
    ['毛利率', fpct(dp.grossMargin)],
    ['费用率', fpct(dp.expenseRatio)],
    ['折旧摊销', fshort(dp.da)],
    ['资产负债率', fpct(dp.debtRatio)],
    ['货币资金', fshort(dp.cash)],
    ['现金/负债', cashDebt]
  ];
  var mobMoreItems=[];
  if(dp.taxBurden!=null && dp.interestBurden!=null && dp.opMargin!=null){
    mobMoreItems.push(['税负因子', fpct(dp.taxBurden)], ['利息/非经营', fpct(dp.interestBurden)], ['营业利润率', fpct(dp.opMargin)]);
  }
  if(dp.netProfitParent!=null) mobMoreItems.push(['归母净利', fshort(dp.netProfitParent)]);
  if(dp.totalDebt!=null) mobMoreItems.push(['总负债', fshort(dp.totalDebt)]);
  if(dp.currentAssets!=null) mobMoreItems.push(['流动资产', fshort(dp.currentAssets)]);
  if(dp.nonCurrentAssets!=null) mobMoreItems.push(['非流动资产', fshort(dp.nonCurrentAssets)]);
  if(dp.inventory!=null) mobMoreItems.push(['存货', fshort(dp.inventory)]);
  if(dp.receivables!=null) mobMoreItems.push(['应收账款', fshort(dp.receivables)]);
  if(dp.tax!=null) mobMoreItems.push(['所得税', fshort(dp.tax)]);

  var mobHtml='<div class="dp-mob">'+
    '<div class="dpm-hero">'+
      '<div class="dpm-hero-k">净资产收益率 (ROE)</div>'+
      '<div class="dpm-hero-v">'+fpct(dp.roe)+'</div>'+
      '<div class="dpm-hero-eq"><span>'+fpct(dp.netMargin)+'</span><i>×</i><span>'+fnum(dp.assetTurnover,'次')+'</span><i>×</i><span>'+fnum(dp.equityMultiplier,'倍')+'</span></div>'+
    '</div>'+
    '<svg class="dpm-conn" viewBox="0 0 300 18" preserveAspectRatio="none">'+
      '<path d="M150 0 V9 M50 9 H250 M50 9 V18 M150 9 V18 M250 9 V18" fill="none" stroke="#3a4a66" stroke-width="1.3"/>'+
    '</svg>'+
    '<div class="dpm-tri">'+
      '<div class="dpm-card c-profit"><div class="dpm-ck">销售净利率</div><div class="dpm-cv">'+fpct(dp.netMargin)+'</div><div class="dpm-cs">净利 '+fshort(dp.netProfit)+'</div><div class="dpm-cs">营收 '+fshort(dp.revenue)+'</div></div>'+
      '<div class="dpm-card c-turn"><div class="dpm-ck">资产周转率</div><div class="dpm-cv">'+fnum(dp.assetTurnover,'次')+'</div><div class="dpm-cs">营收 '+fshort(dp.revenue)+'</div><div class="dpm-cs">资产 '+fshort(dp.avgAssets)+'</div></div>'+
      '<div class="dpm-card c-lev"><div class="dpm-ck">权益乘数</div><div class="dpm-cv">'+fnum(dp.equityMultiplier,'倍')+'</div><div class="dpm-cs">资产 '+fshort(dp.avgAssets)+'</div><div class="dpm-cs">权益 '+fshort(dp.avgEquity)+'</div></div>'+
    '</div>'+
    '<div class="dpm-grid">'+mobQuick.map(function(x){return '<div class="dpm-g"><span>'+esc2(x[0])+'</span><b>'+esc2(x[1])+'</b></div>';}).join('')+'</div>'+
    (dp.diagnosis?'<div class="dp-diag"><b>结论：</b>'+esc2(dp.diagnosis)+'</div>':'')+
    (mobMoreItems.length?'<details class="dp-mob-more"><summary>展开五因子与资产明细</summary><div class="dpm-more-grid">'+mobMoreItems.map(function(x){return '<div class="dpm-mg"><span>'+esc2(x[0])+'</span><b>'+esc2(x[1])+'</b></div>';}).join('')+'</div></details>':'')+
  '</div>';

  return '<div class="dp-head"><div class="xsub" style="margin:0">7.4 杜邦分析</div>'+badge+'</div>'+
    '<div class="dp-wrap">'+mobHtml+'<div class="dp-canvas">'+
      /* 第1层：ROE 根节点 */
      '<div class="dp-l1"><div class="dp-node root">'+
        '<div class="dp-k">净资产收益率 (ROE)</div>'+
        '<div class="dp-v">'+fpct(dp.roe)+'</div>'+
        '<div class="dp-f">销售净利率 × 总资产周转率 × 权益乘数</div>'+
      '</div></div>'+
      /* 顶部1分3连接线 */
      '<svg class="dp-conn" viewBox="0 0 900 32" preserveAspectRatio="none">'+
        '<path d="M450 0 V16 M150 16 H750 M150 16 V32 M450 16 V32 M750 16 V32" fill="none" stroke="#3a4a66" stroke-width="1.6"/>'+
      '</svg>'+
      /* 第2层 + 第3层 + 第4层：三列分支 */
      '<div class="dp-cols">'+
        /* 分支1：销售净利率 */
        '<div class="dp-col">'+
          '<div class="dp-node l2 profit"><div class="dp-k">销售净利率 · 盈利能力</div><div class="dp-v">'+fpct(dp.netMargin)+'</div><div class="dp-f">净利润 ÷ 营业收入</div></div>'+
          '<div class="dp-vbar"></div>'+
          '<div class="dp-pair">'+
            '<div class="dp-node l3"><span>净利润</span><b>'+fyi(dp.netProfit)+'</b></div>'+
            '<div class="dp-op">÷</div>'+
            '<div class="dp-node l3"><span>营业收入</span><b>'+fyi(dp.revenue)+'</b></div>'+
          '</div>'+
          '<div class="dp-vbar"></div>'+
          '<div class="dp-leaf"><div class="dp-leaf-t">盈利结构拆解</div>'+kvList(profitItems)+'</div>'+
        '</div>'+
        /* 分支2：总资产周转率 */
        '<div class="dp-col">'+
          '<div class="dp-node l2 turn"><div class="dp-k">总资产周转率 · 营运效率</div><div class="dp-v">'+fnum(dp.assetTurnover,' 次')+'</div><div class="dp-f">营业收入 ÷ '+(isTtm?'平均总资产':'总资产')+'</div></div>'+
          '<div class="dp-vbar"></div>'+
          '<div class="dp-pair">'+
            '<div class="dp-node l3"><span>营业收入</span><b>'+fyi(dp.revenue)+'</b></div>'+
            '<div class="dp-op">÷</div>'+
            '<div class="dp-node l3"><span>'+(isTtm?'平均总资产':'期末总资产')+'</span><b>'+fyi(dp.avgAssets)+'</b></div>'+
          '</div>'+
          '<div class="dp-vbar"></div>'+
          '<div class="dp-leaf"><div class="dp-leaf-t">资产配置结构（期末）</div>'+kvList(assetItems)+'</div>'+
        '</div>'+
        /* 分支3：权益乘数 */
        '<div class="dp-col">'+
          '<div class="dp-node l2 lev"><div class="dp-k">权益乘数 · 财务杠杆</div><div class="dp-v">'+fnum(dp.equityMultiplier,' 倍')+'</div><div class="dp-f">'+(isTtm?'平均总资产 ÷ 平均净资产':'总资产 ÷ 净资产')+'</div></div>'+
          '<div class="dp-vbar"></div>'+
          '<div class="dp-pair">'+
            '<div class="dp-node l3"><span>'+(isTtm?'平均总资产':'期末总资产')+'</span><b>'+fyi(dp.avgAssets)+'</b></div>'+
            '<div class="dp-op">÷</div>'+
            '<div class="dp-node l3"><span>'+(isTtm?'平均净资产':'期末净资产')+'</span><b>'+fyi(dp.avgEquity)+'</b></div>'+
          '</div>'+
          '<div class="dp-vbar"></div>'+
          '<div class="dp-leaf"><div class="dp-leaf-t">杠杆与偿债安全垫</div>'+kvList(levItems)+'</div>'+
        '</div>'+
      '</div>'+
      fiveStep+
      (dp.diagnosis?'<div class="dp-diag"><b>驱动诊断：</b>'+esc2(dp.diagnosis)+'</div>':'')+
      (dp.note?'<div class="xnote" style="margin-top:6px">'+esc2(dp.note)+'</div>':'')+
    '</div></div>';
}
function fin(d){
  var F=d.fin4,L=d.finLabels||['2022','2023','2024','2025','26Q3'];
  if(!F)return sec('07','财务分析','','<div class="xnil">该标的暂无结构化财务数据，待补。</div>');
  function group(title,arr,key,cols){
    if(!arr||!arr.length)return '';
    var body;
    if(key==='pl'){
      var rateIdx={};arr.forEach(function(m,i){if(/率$/.test(m.k))rateIdx[m.k]=i});
      var used={},out=[],hasDA=false;
      arr.forEach(function(m,i){
        if(m.k==='少数股东损益')return;
        if(m.k==='折旧摊销')hasDA=true;
        if(used[i])return;
        var ri=rateIdx[m.k+'率'];
        if(/费用$/.test(m.k)&&ri!=null){
          used[i]=used[ri]=1;
          var rm=arr[ri],lv=m.v[m.v.length-1],rv=rm.v[rm.v.length-1];
          var lt=(lv==null||lv==='')?'—':n2(lv,2);
          var rt=(rv==null||rv==='')?'—':n2(rv,2)+'%';
          out.push('<button class="xchip xchipPair" data-fin="'+key+':'+i+'" data-finpair="'+i+','+ri+'"><span>'+esc2(m.k)+' / 费率</span><b>'+lt+' <i class="xu">·</i> '+rt+'</b></button>');
        }else{
          used[i]=1;
          var last=m.v[m.v.length-1],_u=m.u||(m.pct?'%':'亿');
          var disp=(last==null||last==='')?'—':(m.pct?(n2(last,2)+'%'):(amt(last)+'<i class="xu">'+_u+'</i>'));
          out.push('<button class="xchip" data-fin="'+key+':'+i+'"><span>'+esc2(m.k)+'</span><b>'+disp+'</b></button>');
        }
      });
      if(!hasDA){
        out.push('<button class="xchip" type="button" title="历史档案暂未补录折旧摊销，重新分析后自动补齐"><span>折旧摊销</span><b>—</b></button>');
      }
      body=out.join('');
    }else if(key==='bs'){
      var bsOrder=['总资产','所有者权益合计','总负债','资产负债率','货币资金','存货','应收账款','固定资产','在建工程','应付账款','应付票据及应付账款','合同负债','长期借款'];
      var items=[];
      arr.forEach(function(m,i){
        if(m.k==='归母净资产')return;
        var ord=bsOrder.indexOf(m.k);
        items.push({m:m,i:i,ord:ord<0?999+i:ord});
      });
      items.sort(function(a,b){return a.ord-b.ord});
      body=items.map(function(it){
        var m=it.m,i=it.i,last=m.v[m.v.length-1];
        var _u=m.u||(m.pct?'%':'亿');
        var disp=(last==null||last==='')?'—':(m.pct?(n2(last,2)+'%'):(amt(last)+'<i class="xu">'+_u+'</i>'));
        return '<button class="xchip" data-fin="'+key+':'+i+'"><span>'+esc2(m.k)+'</span><b>'+disp+'</b></button>';
      }).join('');
    }else{
      body=arr.map(function(m,i){
        var last=m.v[m.v.length-1];
        var _u=m.u||(m.pct?'%':'亿');
        var disp=(last==null||last==='')?'—':(m.pct?(n2(last,2)+'%'):(amt(last)+'<i class="xu">'+_u+'</i>'));
        return '<button class="xchip" data-fin="'+key+':'+i+'"><span>'+esc2(m.k)+'</span><b>'+disp+'</b></button>';
      }).join('');
    }
    return '<div class="xsub">'+title+'</div><div class="xfin xfin'+(cols||5)+'">'+body+'</div>';
  }
  var h=group('7.1 利润表',F.pl,'pl',6)+group('7.2 资产负债表',F.bs,'bs',6)+group('7.3 现金流量表',F.cf,'cf',3);
  h+='<div class="xnote">标签显示最新一期数值（'+(L[L.length-1]||'')+'）；点击任一指标看 '+(L[0]||'')+'–'+(L[L.length-1]||'')+' 柱状图与同比。'+esc2(d.finNote||'')+'</div>';
  h+=renderDupont(d);
  return sec('07','财务分析','点击指标看近 5 年 · 含杜邦分解图',h);
}


/* ---- 08 估值 ---- */
function val(d){
  var v=d.val;
  return sec('08','估值',d.date||'',grid([
    '<div class="xit"><div class="xk">投资类型（单选）</div><select data-v2="val.invType"><option value="">—</option>'+['成长','周期','高股息','新市场','烟蒂'].map(function(o){return '<option value="'+o+'"'+(v.invType===o?' selected':'')+'>'+o+'</option>'}).join('')+'</select><div class="xs">成长-PEG · 周期-PE · 高股息-股息率 · 新市场-PS · 烟蒂-PE</div></div>',
    it('PE(TTM)',v.pe),it('PB',v.pb),it('PS',v.ps),it('PEG',v.peg,v.pegNote||''),it('股息率(前一财年)',v.divYieldPrev),
    '<div class="xit xspan2"><div class="xk">估值结论</div>'+ta('val.conclusion',v.conclusion||v.eval,'高估/合理/低估，给理由',3)+'</div>'
  ],'xc3'));
}
function grid(items,cls){return '<div class="xg '+(cls||'')+'">'+items.join('')+'</div>'}

/* ---- 09 资金面 ---- */
function flowSummary(d){
  var f=d.flow||{},daily=f.daily||[];
  if(daily.length)return '';
  if(!f.mainNet5&&!f.mainNet10&&!f.mainNet20&&!f.mainNetNote)return '';
  function c0(k,v){return '<div class="xit"><div class="xk">'+esc2(k)+'</div><div class="xv">'+(v==null||v===''?'<span class="xnil">—</span>':esc2(v))+'</div></div>'}
  var h='<div class="xg xc2">'+c0('近5日主力净额',f.mainNet5)+c0('近10日主力净额',f.mainNet10)+c0('近20日主力净额',f.mainNet20)+c0('融资余额',f.margin)+'</div>';
  if(f.mainNetNote)h+='<div class="xnote">'+esc2(f.mainNetNote)+'</div>';
  return sec('09','资金面','近20日汇总',h);
}
function flow(d){
  var f=d.flow||{daily:[]},daily=f.daily||[];
  if(!daily.length)return '';
  var avgAmt=daily.reduce(function(a,b){return a+b[2]},0)/daily.length;
  var avgTurn=daily.reduce(function(a,b){return a+b[3]},0)/daily.length;
  var bigSum=daily.reduce(function(a,b){return a+b[4]},0);
  var isHK=/^HK/i.test(String(d.code||''));
  var amtCell='<div class="xit"><div class="xk">近 20 日平均成交额</div><div class="xv xnum xclick" data-v2modal="amt">'+n2(avgAmt)+' 亿</div><div class="xs">点击看每日</div></div>';
  var turnCell='<div class="xit"><div class="xk">近 20 日平均换手率</div><div class="xv xnum xclick" data-v2modal="turn">'+n2(avgTurn)+'%</div><div class="xs">口径＝成交量 ÷ 流通股</div></div>';
  var bigCell='<div class="xit"><div class="xk">主力净额累计</div><div class="xv xnum xclick" data-v2modal="big">'+(bigSum>0?'+':'')+n2(bigSum)+' 亿</div><div class="xs">东方财富 f52 主力净流入（超大单+大单），点击看每日</div></div>';
  var h='<div class="xg '+(isHK?'xc2':'xc3')+'">'+amtCell+turnCell+(isHK?'':bigCell)+'</div>';
  h+='<div class="xsub">量价走势（折线＝收盘价，柱＝成交额）</div>'+svgPrice(daily);
  if(!isHK)h+='<div class="xsub">主力净额（亿元）</div>'+svgBig(daily);
  return sec('09','资金面','近 20 个交易日',h);
}

/* ---- 10 消息面 ---- */
function news(d){
  var rows=(d.news||[]).map(function(x){
    return '<tr><td class="xnum">'+x[0]+'</td><td><span class="xtag">'+esc2(x[1])+'</span></td><td class="nw">'+(x[3]?'<a href="'+esc2(x[3])+'" target="_blank" rel="noopener">':'')+esc2(x[2])+(x[3]?'</a>':'')+'</td></tr>';
  }).join('');
  return sec('10','消息面','长周期关键信息 · 点标题看原文','<div class="xtw"><table class="xtbl"><thead><tr><th>日期</th><th>类型</th><th>核心内容</th></tr></thead><tbody>'+rows+'</tbody></table></div><div class="xnote">口径：覆盖近 6–12 个月。只收股吧/雪球/同花顺/东财等论坛热门观点、重大产品发布及对经营有实质影响的新闻；不收机构调研、季度报告、业绩预告等例行披露流水。</div>');
}

/* ---- 11 芒格 ---- */
function munger(d){
  var h='<div class="xmg">';
  MQ.forEach(function(q,i){h+='<div class="xmi"><div class="xq"><b>'+String(i+1).padStart(2,'0')+'</b>'+esc2(q)+'</div>'+ta('munger.'+i,d.munger[i],'',2)+'</div>'});
  return sec('11','芒格校验','11 问 · 手填',h+'</div>');
}

/* ---- 12 结论 ---- */
function conclusion(d){
  var c=d.conclusion;
  function sel(path,v,opts){
    var s='<select data-v2="'+path+'"><option value="">—</option>';
    opts.forEach(function(o){s+='<option value="'+o+'"'+(v===o?' selected':'')+'>'+o+'</option>'});
    return s+'</select>';
  }
  function col(label,ctrl){return '<div class="xcol"><div class="xk">'+esc2(label)+'</div>'+ctrl+'</div>'}
  var h='<div class="xrisk">'+
    col('市场风险评估',sel('conclusion.mktRisk',c.mktRisk||'高',['极大','高','中','低','无']))+
    col('市场风险原因',ta('conclusion.mktReason',c.mktReason,'',3))+'</div>';
  h+='<div class="xrisk">'+
    col('个股风险',sel('conclusion.stkRisk',c.stkRisk,['高','中','低']))+
    col('个股风险原因',ta('conclusion.stkReason',c.stkReason,'',3))+'</div>';
  h+='<div class="xrisk">'+
    col('是否投资',sel('conclusion.invest',c.invest,['是','否','观察']))+
    col('原因',ta('conclusion.reason',c.reason,'',3))+'</div>';
  h+='<div class="xsub">交易计划</div><div class="xplan">'+
    col('购买策略',ta('conclusion.strategy',c.strategy,'',2))+
    col('建仓价格',ta('conclusion.entry',c.entry,'元',2))+
    col('计划/总仓位（万元）',ta('conclusion.pos',c.pos,'万元',2))+
    col('目标价格（元）',ta('conclusion.target',c.target,'元',2))+
    col('止损金额（万元）',ta('conclusion.stopLoss',c.stopLoss,'万元',2))+
    col('止盈金额（万元）',ta('conclusion.takeProfit',c.takeProfit,'万元',2))+'</div>';
  return sec('12','结论','手写 · 自动保存',h);
}

/* ---- 主渲染 ---- */
/* 空壳判定：overview 是「有键无值」的 dict，不能用 truthy 判断；有 fin4/news/flow 实质内容才算完整 */
function v2IsShell(v){
  if(!v||typeof v!=='object')return true;
  var secs=['overview','industry','biz','equity','risk','conclusion','valuation'];
  for(var a=0;a<secs.length;a++){var sub=v[secs[a]]||{};
    if(sub&&typeof sub==='object'){for(var k in sub){if(typeof sub[k]==='string'&&sub[k].trim())return false}}}
  if((v.fin4&&(v.fin4.pl||v.fin4.bs||v.fin4.cf))||((v.flow||{}).daily||[]).length||(v.news||[]).length)return false;
  if((v.munger||[]).some(function(x){return String(x||'').trim()}))return false;
  return true;
}
function v2Lookup(code,date){
  // 1) 精确 code|date  2) 纯 code  3) 按 code 前缀模糊匹配（取日期最大的一条）
  var c=String(code),d=String(date||'');
  if(d&&V2DATA[c+'|'+d])return {key:c+'|'+d,d:V2DATA[c+'|'+d]};
  if(V2DATA[c])return {key:c,d:V2DATA[c]};
  var pref=c+'|',best=null;
  for(var k in V2DATA){
    if(k.indexOf(pref)===0){if(!best||k>best)best=k}
  }
  if(best)return {key:best,d:V2DATA[best]};
  return null;
}
function v2Pick(s){
  var hit=v2Lookup(s.code,s.date);
  var alt=(hit&&hit.d)||(String(s.code)==='603259'?VD:migrate(s));
  // 命中 V2DATA 完整档案时：补齐用户存档缺失的客观数据块（fin4/flow/news/分红/增减持…），
  // 用户已填的非空主观文字一律保留，避免"填了字就再也拿不到完整数据"。
  if(hit&&hit.d&&!v2IsShell(hit.d)){
    var full=hit.d;
    if(!s.v2||v2IsShell(s.v2)){
      s.v2=full;
      if(hit.key.indexOf('|')>0)s.date=hit.key.split('|')[1];
      return full;
    }
    var u=s.v2;
    if(hit.key.indexOf('|')>0)s.date=hit.key.split('|')[1];
    /* 核心概念以服务端档案为准，避免 localStorage 旧标签（如「领跑者」）遮挡 */
    if(full.coreTag){u.overview=u.overview||{};u.overview.concept=full.coreTag;s.tag=full.coreTag;if(u.biz)u.biz.tag=full.coreTag}
    ['fin4','finLabels','flow','news','labels','fin','coreTag','mktHint'].forEach(function(k){
      if(u[k]==null&&full[k]!=null)u[k]=full[k];
    });
    ['risk','equity','industry','biz','overview','val','conclusion'].forEach(function(sec){
      var a=u[sec],b=full[sec];if(!b||typeof b!=='object')return;
      if(!a||typeof a!=='object'){u[sec]=b;return}
      // 数组客观数据块：用户空 -> 补齐
      ['dividend','dividendMid','trade','invest','events','top10','holdersQ','instQ','cultureItems','mix'].forEach(function(k){
        var A=a[k],B=b[k];
        if((!A||!A.length)&&B&&B.length){a[k]=B;return}
        if(Array.isArray(A)&&Array.isArray(B))A.forEach(function(row,i){
          var br=B[i];if(!Array.isArray(row)||!Array.isArray(br))return;
          br.forEach(function(val,j){if(row[j]===undefined||row[j]===null||row[j]==='')row[j]=val});
        });
      });
      if(a.tradePx==null&&b.tradePx!=null)a.tradePx=b.tradePx;
    });
    return u;
  }
  return (v2IsShell(s.v2)?alt:(s.v2||alt));
}

/* 启动兜底：凡 s.v2 仍为空壳的，一律从 V2DATA 补全（localStorage 旧存档/日期错位都能救） */
function v2HealAll(){
  var n=0;
  (DB.stocks||[]).forEach(function(s){
    try{
      if(v2IsShell(s.v2)){
        var p=v2Pick(s);
        if(!v2IsShell(p)){s.v2=p;n++}
      }
    }catch(e){}
  });
  if(n){
    if(window.console)console.log('[v2HealAll] 补全档案',n,'只');
    try{if(typeof saveDB==='function')saveDB()}catch(e){}
  }
  return n;
}
function syncArchiveSelection(){
  var s=DB.stocks[UI.stock];
  document.querySelectorAll('#v2rows tr').forEach(function(tr){
    var idx=parseInt(tr.dataset.idx,10);
    tr.classList.toggle('sel', idx===UI.stock);
    if(idx===UI.stock && s && s.v2){
      var tds=tr.children;
      if(tds && tds.length && s.v2.overview){
        var p=pctOf(s.v2);
        tds[tds.length-1].textContent=(p==null?'—':p+'%');
      }
      var jtd=tr.querySelector('[data-judge]');
      if(jtd){
        var inv=(s.v2.conclusion&&s.v2.conclusion.invest)||'';
        jtd.innerHTML=investBadge(inv);
      }
    }
  });
}
function filterV2Rows(raw){
  var v=String(raw||'').toLowerCase().trim();
  document.querySelectorAll('#v2rows tr').forEach(function(tr){
    var q=tr.dataset.q||'';
    var ok=!v||(window.__pyMatch?window.__pyMatch(q,v):q.indexOf(v)>=0);
    tr.style.display=ok?'':'none';
  });
}
function ensureArchiveShell(forceArchive){
  var sb=document.getElementById('stockBody');
  if(!sb)return null;
  var arcWrap=document.getElementById('v2ArchiveWrap');
  var detWrap=document.getElementById('v2DetailWrap');
  var needRebuild=!arcWrap || !detWrap || forceArchive===true || Number(arcWrap.dataset.count)!==DB.stocks.length;
  if(needRebuild){
    var oldBox=sb.querySelector('.xtw.xarc');
    var prevScroll=oldBox?oldBox.scrollTop:0;
    var oldQ=document.getElementById('v2q');
    var prevQ=oldQ?oldQ.value:'';
    sb.innerHTML='<div class="v2"><div id="v2ArchiveWrap" data-count="'+DB.stocks.length+'">'+archive()+'</div><div id="v2DetailWrap"></div></div>';
    bindArchive();
    if(prevQ){
      var nq=document.getElementById('v2q');
      if(nq){
        nq.value=prevQ;
        filterV2Rows(prevQ);
      }
    }
    var newBox=sb.querySelector('.xtw.xarc');
    if(newBox && prevScroll)newBox.scrollTop=prevScroll;
    detWrap=document.getElementById('v2DetailWrap');
  } else {
    syncArchiveSelection();
  }
  return detWrap;
}
function renderStock(forceArchive){
  var detWrap=ensureArchiveShell(forceArchive);
  if(!detWrap)return;
  var s=DB.stocks[UI.stock];
  if(s && !s.v2 && s._fileKey && !s._loadingV2 && window.__ensureStockItem){
    s._loadingV2 = true;
    detWrap.innerHTML='<div class="xsec"><div class="xbd">正在按需加载 '+esc(s.name)+' ('+esc(s.code)+') 深度档案…</div></div>';
    window.__ensureStockItem(s).then(function(){
      s._loadingV2 = false;
      renderStock(false);
    });
    return;
  }
  if(!s){detWrap.innerHTML='<div class="xsec"><div class="xbd">暂无档案。</div></div>';return}
  var _ak=String(s.code)+'|'+String(s.date||'');
  var d=v2Pick(s);
  if(d&&!s.v2)s.v2=d;
  if(d&&d.overview){
    var _b=BIZMAP[String(s.code)];
    if(_b&&d.overview.mainBiz!==_b)d.overview.mainBiz=_b;
    else if(!_b&&(!d.overview.mainBiz||String(d.overview.mainBiz).length>14))d.overview.mainBiz=pickBiz(d.overview.mainBiz);
  }
  var h='';
  [overview,industry,biz,equity,risk,fin,val,flow,news,munger,conclusion].forEach(function(fn){
    try{h+=fn(d)||''}catch(e){if(window.console)console.warn('render block error:',e&&e.message)}
  });
  detWrap.innerHTML=h;
  syncArchiveSelection();
  bindDetail();
}
function bindArchive(){
  var q=document.getElementById('v2q');
  if(q){
    q.addEventListener('input',function(){
      filterV2Rows(this.value);
    });
    q.addEventListener('keydown',function(e){
      if(e.key!=='Enter')return;
      var first=[].filter.call(document.querySelectorAll('#v2rows tr'),function(tr){return tr.style.display!=='none'})[0];
      if(!first)return;
      UI.stock=parseInt(first.dataset.idx,10);UI._sel=UI.stock;
      renderStock(false);
    });
  }
  var rowsEl=document.querySelectorAll('#v2rows tr');
  rowsEl.forEach(function(tr){
    tr.addEventListener('click',function(e){
      if(e && e.target && e.target.closest && e.target.closest('input.tagin'))return;
      rowsEl.forEach(function(x){x.classList.remove('sel')});
      tr.classList.add('sel');
      var ix=parseInt(tr.dataset.idx,10);
      UI._sel=ix;
      // 点档案即切换；同代码有多份分析时，自动跳到该代码最新一份
      var cur=DB.stocks[ix];
      if(cur){
        var best=ix,bd=String(cur.date||'');
        DB.stocks.forEach(function(x,i){
          if(String(x.code)===String(cur.code)&&String(x.date||'')>bd){best=i;bd=String(x.date||'')}
        });
        ix=best;
      }
      UI.stock=ix;UI._sel=ix;
      renderStock(false);
    });
  });
  var sw=document.getElementById('v2sw');
  if(sw)sw.addEventListener('click',function(){
    var i=(UI._sel!=null)?UI._sel:UI.stock;
    if(i==null||!DB.stocks[i])return;
    UI.stock=i;UI._sel=i;
    renderStock(false);
  });
  document.querySelectorAll('#v2ArchiveWrap [data-tag]').forEach(function(el){
    el.addEventListener('input',function(){
      var c=el.dataset.tag,s=null;
      DB.stocks.forEach(function(x){if(String(x.code)===c)s=x});
      if(!s)return;
      s.tag=el.value;
      s.v2=s.v2||{};s.v2.coreTag=el.value;
      if(s.v2.overview)s.v2.overview.concept=el.value;
      var row=el.closest&&el.closest('tr');
      if(row)row.dataset.q=[row.dataset.code||'',row.dataset.nm||'',row.dataset.ind||'',el.value||''].join('\n').toLowerCase();
      if(typeof save==='function')save();v2saved();
    });
  });
}
function autoGrowV2(root){
  var scope=root||document.getElementById('stockBody');
  if(!scope)return;
  var ro=document.body&&document.body.classList&&document.body.classList.contains('cloud-readonly');
  scope.querySelectorAll('textarea').forEach(function(t){
    try{
      if(ro)t.readOnly=true;
      if(!t.value||!String(t.value).trim()){t.style.height='';return}
      t.style.height='auto';
      var sh=t.scrollHeight;
      if(sh>0)t.style.height=(sh+4)+'px';
    }catch(e){}
  });
}
if(!window.__v2ResizeBound){
  window.__v2ResizeBound=true;
  var _v2rt=null;
  window.addEventListener('resize',function(){
    clearTimeout(_v2rt);
    _v2rt=setTimeout(function(){autoGrowV2()},120);
  });
}
function bindDetail(){
  autoGrowV2();
  requestAnimationFrame(function(){autoGrowV2()});
  document.querySelectorAll('#stockBody textarea').forEach(function(t){
    if(t.__v2ag)return;
    t.__v2ag=true;
    t.addEventListener('input',function(){
      try{this.style.height='auto';this.style.height=(this.scrollHeight+4)+'px'}catch(e){}
    });
  });
  document.querySelectorAll('#stockBody [data-fin]').forEach(function(el){
    el.addEventListener('click',function(){
      var s=DB.stocks[UI.stock],d=s.v2;if(!d||!d.fin4)return;
      var p=String(el.dataset.fin).split(':'),g=p[0],ix=parseInt(p[1],10)||0;
      var grp=d.fin4[g];if(!grp||!grp[ix])return;
      var m=grp[ix],L=d.finLabels||['2022','2023','2024','2025','26Q3'];
      document.querySelectorAll('#stockBody .xchip').forEach(function(x){x.classList.remove('on')});
      el.classList.add('on');
      var pair=el.dataset.finpair,body=finBar(m,L)+finTable(m,L);
      if(pair){
        var ps=String(pair).split(','),m2=grp[parseInt(ps[1],10)];
        if(m2)body+='<div class="xsub">'+esc2(m2.k)+'</div>'+finBar(m2,L)+finTable(m2,L);
      }
      modal(m.k+(pair?' 与费率':'')+' · 近 5 年',body+(m.note?'<div class="xnote">'+esc2(m.note)+'</div>':''));
    });
  });
  document.querySelectorAll('#stockBody [data-v2modal]').forEach(function(el){
    el.addEventListener('click',function(){
      var k=el.dataset.v2modal,s=DB.stocks[UI.stock],d=s.v2,daily=d.flow.daily;
      if(k==='turn'){
        modal('每日换手率（成交量 ÷ 流通股）',svgTurn(daily)+'<div class="xtw"><table class="xtbl"><thead><tr><th>日期</th><th class="xra">换手率</th><th class="xra">成交额(亿)</th></tr></thead><tbody>'+
          daily.map(function(x){return '<tr><td class="xnum">'+x[0]+'</td><td class="xnum">'+n2(x[3])+'%</td><td class="xnum">'+n2(x[2])+'</td></tr>'}).join('')+'</tbody></table></div>');
      }else if(k==='amt'){
        modal('每日成交额与收盘价','<div class="xtw"><table class="xtbl"><thead><tr><th>日期</th><th class="xra">收盘</th><th class="xra">成交额(亿)</th></tr></thead><tbody>'+
          daily.map(function(x){return '<tr><td class="xnum">'+x[0]+'</td><td class="xnum">'+n2(x[1])+'</td><td class="xnum">'+n2(x[2])+'</td></tr>'}).join('')+'</tbody></table></div>');
      }else if(k==='holders'||k==='inst'){
        var isH=(k==='holders'), sr=isH?(d.equity.holdersQ||[]):(d.equity.instQ||[]);
        var unit=isH?'户':'%', ttl=isH?'股东人数':'机构占比';
        if(!sr.length){modal(ttl,'<div class="xnil">暂无季度序列</div>');return}
        var vals=sr.map(function(x){return x[1]});
        var first=vals[0],last=vals[vals.length-1];
        var chg=first?((last-first)/Math.abs(first)*100):null;
        modal(ttl+' · 近 5 年季度（'+sr[0][0]+'–'+sr[sr.length-1][0]+'）',
          quarterBar(sr,unit,isH?0:2)+
          '<div class="xnote">最新 '+sr[sr.length-1][0]+'：<b>'+fmtQ(last,isH)+'</b>；区间变化 '+(chg==null?'—':(chg>0?'+':'')+n2(chg,1)+'%')+'</div>'+
          '<div class="xtw" style="margin-top:8px"><table class="xtbl"><thead><tr><th>季度</th><th class="xra">'+ttl+'</th><th class="xra">环比</th></tr></thead><tbody>'+
          sr.map(function(x,i){
            var q=i>0&&sr[i-1][1]?((x[1]-sr[i-1][1])/Math.abs(sr[i-1][1])*100):null;
            return '<tr><td>'+x[0]+'</td><td class="xnum">'+fmtQ(x[1],isH)+'</td><td class="xnum">'+(q==null?'—':(q>0?'+':'')+n2(q,1)+'%')+'</td></tr>';
          }).join('')+'</tbody></table></div>');
      }else{
        modal('每日主力净额（亿元）',svgBig(daily)+'<div class="xtw"><table class="xtbl"><thead><tr><th>日期</th><th class="xra">主力净额(亿)</th></tr></thead><tbody>'+
          daily.map(function(x){return '<tr><td class="xnum">'+x[0]+'</td><td class="xnum">'+n2(x[4])+'</td></tr>'}).join('')+'</tbody></table></div>');
      }
    });
  });
}
function modal(title,html){
  var m=document.getElementById('v2modal');
  if(!m){m=document.createElement('div');m.id='v2modal';m.className='v2modal';document.body.appendChild(m)}
  m.innerHTML='<div class="mbox"><div class="mhd"><b>'+esc2(title)+'</b><span class="mx">×</span></div><div class="mbd v2">'+html+'</div></div>';
  m.style.display='flex';
  m.querySelector('.mx').onclick=function(){m.style.display='none'};
  m.onclick=function(e){if(e.target===m)m.style.display='none'};
}

/* ---- 新建分析（不依赖 prompt，面板内可用） ---- */
function askForm(title,fields){
  return new Promise(function(res){
    var m=document.createElement('div');m.className='askmask';
    m.innerHTML='<div class="askbox"><div class="askh">'+esc2(title)+'</div><div class="askb">'+
      fields.map(function(f,i){return '<label class="askf"><span>'+esc2(f.label)+'</span><input id="askf_'+i+'" value="'+esc2(f.value||'')+'" placeholder="'+esc2(f.ph||'')+'"></label>'}).join('')+
      '</div><div class="askft"><button class="askc">取消</button><button class="askok">确定</button></div></div>';
    document.body.appendChild(m);
    var ins=fields.map(function(f,i){return m.querySelector('#askf_'+i)});
    setTimeout(function(){try{ins[0].focus();ins[0].select()}catch(e){}},40);
    function close(v){try{m.remove()}catch(e){}res(v)}
    m.querySelector('.askc').onclick=function(){close(null)};
    m.querySelector('.askok').onclick=function(){
      var o={};fields.forEach(function(f,i){o[f.key]=String(ins[i].value||'').trim()});close(o);
    };
    m.onclick=function(e){if(e.target===m)close(null)};
    m.addEventListener('keydown',function(e){
      if(e.key==='Enter'){e.preventDefault();m.querySelector('.askok').click()}
      else if(e.key==='Escape'){e.preventDefault();close(null)}
    });
  });
}
function normCode(v){
  var t=String(v||'').trim().toUpperCase().replace(/[^0-9HK]/g,'');
  if(/^HK\d+$/.test(t))return t;
  return t.replace(/\D/g,'');
}
function normStockCode(raw){
  var t=String(raw||'').trim().toUpperCase().replace(/\s+/g,'');
  if(/^HK\d{4}$/.test(t))return t;               // 港股 HK + 4 位
  if(/^\d{6}$/.test(t))return t;                  // A 股 6 位
  return '';
}
function newAnalysis(code,name,prefill){
  var c0=normStockCode(code||''),n0=name||'',q0=String(prefill||'').trim();
  if(!c0&&q0){
    var hit=null;
    DB.stocks.forEach(function(x){
      if(String(x.name||'').indexOf(q0)>=0||String(x.code||'')===normStockCode(q0))hit=x;
    });
    if(hit){c0=String(hit.code||'');n0=hit.name||''}
    else c0=normStockCode(q0);
  }
  var m=document.createElement('div');m.className='askmask';
  m.innerHTML='<div class="askbox" style="max-width:440px">'+
    '<div class="askh">新建分析 · 输入股票代码</div>'+
    '<div class="askb">'+
      '<label class="askf"><span>股票代码</span><input id="naCode" value="'+esc2(c0)+'" placeholder="A股 6 位，如 600519；港股 HK0700"></label>'+
      '<div class="xnote" style="margin-top:8px;line-height:1.7">点「立即执行」后：当前版本原样保留并整体复制到新版本文件；代码回传后台，按个股分析 SOP 完成全维度分析，生成 CSV 与新版本 HTML（新标的置顶并选中）。</div>'+
    '</div>'+
    '<div class="askft"><button class="askc">取消</button><button class="askok" id="naGo">立即执行</button></div>'+
  '</div>';
  document.body.appendChild(m);
  var inp=m.querySelector('#naCode');
  setTimeout(function(){try{inp.focus();inp.select()}catch(e){}},40);
  function close(){try{m.remove()}catch(e){}}
  m.querySelector('.askc').onclick=close;
  m.onclick=function(e){if(e.target===m)close()};
  function go(){
    var code2=normStockCode(inp.value);
    if(!code2){toast('代码格式：A股 6 位数字 或 港股 HK+4 位数字');inp.focus();return}
    var dt=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
    var btn=m.querySelector('#naGo');btn.disabled=true;btn.textContent='提交中…';
    close();
    if(window.__createNewStockShard){
      window.__createNewStockShard(code2, n0, dt).then(function(fk){
        showCmd('按个股分析 SOP 分析 '+code2+' ('+dt+')，写入分片 data/stocks/items/'+fk+'.json 并同步 stocks_meta.json',
          '已为你创建并保存空白分片档案（置顶选中，刷新不丢）。复制上方指令发给 Antigravity 即可极省额度填充该分片。');
      });
    } else {
      showCmd('分析 '+code2+' · '+dt);
    }
  }
  m.querySelector('#naGo').onclick=go;
  m.addEventListener('keydown',function(e){
    if(e.key==='Enter'){e.preventDefault();go()}
    else if(e.key==='Escape'){e.preventDefault();close()}
  });
}
function showCmd(text,note){
  var m=document.createElement('div');m.className='askmask';
  m.innerHTML='<div class="askbox"><div class="askh">已提交 · 复制指令发给助手</div>'+
    '<div class="askb"><textarea id="cmdtxt" rows="2" style="width:100%;background:var(--card2);border:1px solid var(--line);border-radius:5px;padding:8px;color:var(--ink);font-size:13px;resize:none">'+esc2(text)+'</textarea>'+
    '<div class="xnote" style="margin-top:8px">'+esc2(note||'把上面这句发到对话里，我按 SOP 完整分析并生成 CSV 与新版本 HTML。')+'</div></div>'+
    '<div class="askft"><button class="askc">关闭</button><button class="askok" id="cmdcopy">复制指令</button></div></div>';
  document.body.appendChild(m);
  function close(){try{m.remove()}catch(e){}}
  m.querySelector('.askc').onclick=close;
  m.querySelector('#cmdcopy').onclick=function(){
    var t=m.querySelector('#cmdtxt');t.select();
    try{navigator.clipboard.writeText(text).then(function(){toast('已复制指令')},function(){document.execCommand('copy');toast('已复制指令')})}
    catch(e){try{document.execCommand('copy');toast('已复制指令')}catch(e2){}}
  };
  m.onclick=function(e){if(e.target===m)close()};
}
try{window.__newAnalysis=newAnalysis;}catch(e){}
try{window.__showCmd=showCmd;}catch(e){}

document.addEventListener('input',function(e){
  var t=e.target;if(!t||!t.dataset||!t.dataset.v2)return;
  var s=DB.stocks[UI.stock];if(!s)return;
  var p=t.dataset.v2.split('.'),o=s.v2=s.v2||{};
  for(var i=0;i<p.length-1;i++){o[p[i]]=o[p[i]]||{};o=o[p[i]]}
  o[p[p.length-1]]=t.value;
  if(typeof save==='function')save();v2saved();
  try{if(window.__SYNCOK&&typeof SYNC!=='undefined'&&SYNC.post){clearTimeout(window.__v2Auto);window.__v2Auto=setTimeout(function(){SYNC.post('文字编辑')},1200)}}catch(e){}
});
document.addEventListener('change',function(e){
  var t=e.target;if(!t||!t.dataset||!t.dataset.v2)return;
  var s=DB.stocks[UI.stock];if(!s)return;
  var p=t.dataset.v2.split('.'),o=s.v2=s.v2||{};
  for(var i=0;i<p.length-1;i++){o[p[i]]=o[p[i]]||{};o=o[p[i]]}
  o[p[p.length-1]]=t.value;
  if(t.dataset.v2==='conclusion.invest'){
    if(s._v2Summary)s._v2Summary.invest=t.value||'';
    syncArchiveSelection();
  }
  if(typeof save==='function')save();v2saved();
  try{if(window.__SYNCOK&&typeof SYNC!=='undefined'&&SYNC.post){clearTimeout(window.__v2Auto);window.__v2Auto=setTimeout(function(){SYNC.post('文字编辑')},1200)}}catch(e){}
});
var _st=null;
function v2saved(){
  var el=document.getElementById('v2saved');
  if(!el){el=document.createElement('div');el.id='v2saved';el.className='v2saved';document.body.appendChild(el)}
  el.textContent='已自动保存 '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  el.classList.add('on');clearTimeout(_st);_st=setTimeout(function(){el.classList.remove('on')},1600);
}
var _tip=null;
document.addEventListener('mouseover',function(e){
  var t=e.target.closest?e.target.closest('[data-tip]'):null;
  if(!t)return;
  if(!_tip){_tip=document.createElement('div');_tip.className='v2tip';document.body.appendChild(_tip)}
  _tip.textContent=t.getAttribute('data-tip');_tip.style.display='block';
});
document.addEventListener('mousemove',function(e){
  if(_tip&&_tip.style.display==='block'){_tip.style.left=(e.clientX+12)+'px';_tip.style.top=(e.clientY-28)+'px'}
});
document.addEventListener('mouseout',function(e){
  var t=e.target.closest?e.target.closest('[data-tip]'):null;
  if(t&&_tip)_tip.style.display='none';
});
window.renderStock=renderStock;
try{window.__V2={VD:VD,migrate:migrate};}catch(e){}
window.renderStockV2=renderStock;
window.renderStockSide=renderStockSide;
})();

renderStock = window.renderStockV2;

/* ================= 分片按需加载、跨日骨架同步与完整索引闭环 ================= */
function setStatus(txt, ok){
  var d = document.getElementById('sdot');
  var s = document.getElementById('stxt');
  var isRo = !!(window.CloudAdapter && typeof window.CloudAdapter.isReadOnlyCloud === 'function' && window.CloudAdapter.isReadOnlyCloud());
  if(s) s.textContent = (isRo && (!txt || txt === '就绪' || /已保存/.test(txt))) ? '只读查阅' : txt;
  if(d) d.className = 'dot ' + (ok === true ? 'ok' : (ok === false ? 'err' : ''));
}

// 从完整单日数据提取轻量骨架（保持 _slim_history.json 同步）
function extractSlimDay(dayData){
  var slimIndices = {};
  if(dayData.indices){
    Object.keys(dayData.indices).forEach(function(nm){
      var ix = dayData.indices[nm] || {};
      slimIndices[nm] = { close: ix.close, chg: ix.chg, amount: ix.amount };
    });
  }
  var accCodes = {};
  var scan = function(arr){ (arr||[]).forEach(function(r){ var c=String(r.code||'').replace(/[^0-9]/g,''); if(c)accCodes[c]=1; }); };
  var acc = dayData.account || {};
  scan(acc.holdings); scan(acc.ops);
  (acc.accounts||[]).forEach(function(a){ scan(a.holdings); scan(a.ops); });
  var slimPx = undefined;
  if(dayData.px){
    Object.keys(dayData.px).forEach(function(c){
      if(accCodes[c]){ if(!slimPx) slimPx = {}; slimPx[c] = dayData.px[c]; }
    });
  }
  var f = dayData.funds || {}, b = dayData.breadth || {};
  return {
    _isSlim: true,
    date: dayData.date,
    weekday: dayData.weekday || '',
    account: acc,
    funds: {
      turnover: f.turnover != null ? f.turnover : dayData.turnover,
      margin: f.margin != null ? f.margin : dayData.margin,
      marginDate: f.marginDate,
      mainNet: f.mainNet != null ? f.mainNet : dayData.mainNet,
      mainNetBasis: f.mainNetBasis
    },
    indices: slimIndices,
    breadth: { up: b.up, down: b.down, flat: b.flat, total: b.total, upRatio: b.upRatio, limitUp: b.limitUp, limitDown: b.limitDown },
    style: dayData.style ? { code: dayData.style.code } : undefined,
    gjd: dayData.gjd ? { intervened: dayData.gjd.intervened, amount: dayData.gjd.amount } : undefined,
    px: slimPx
  };
}

// 从单只股票构建 stocks_meta 摘要条目（保持 79 只总表实时准确）
function buildMetaFromStock(st){
  var v2 = st.v2 || null;
  var ov = (v2 && v2.overview) || {};
  var pct = (v2 && v2.overview && typeof window.__pctOf === 'function') ? window.__pctOf(v2) : (st._v2Summary ? st._v2Summary.pct : null);
  var full = v2 ? !!(v2.fin4 && (v2.fin4.pl||[]).length && v2.conclusion && (v2.conclusion.invest || v2.conclusion.reason)) : (st._v2Summary ? !!st._v2Summary.full : false);
  var fileKey = st._fileKey || (String(st.code||'') + '_' + String(st.date||'nodate').replace(/[^0-9A-Za-z_-]/g, ''));
  st._fileKey = fileKey;
  var summary = (v2 || st._v2Summary) ? {
    coreTag: (v2 && v2.coreTag) || (st._v2Summary && st._v2Summary.coreTag) || st.tag || '',
    pct: pct,
    full: full,
    invest: (v2 && v2.conclusion) ? String(v2.conclusion.invest || '').trim() : String((st._v2Summary && st._v2Summary.invest) || '').trim(),
    overview: {
      price: ov.price != null && ov.price !== '' ? ov.price : ((st._v2Summary && st._v2Summary.overview && st._v2Summary.overview.price) || st.price || ''),
      cap: ov.cap != null && ov.cap !== '' ? ov.cap : ((st._v2Summary && st._v2Summary.overview && st._v2Summary.overview.cap) || st.cap || ''),
      ind1: ov.ind1 || (st._v2Summary && st._v2Summary.overview && st._v2Summary.overview.ind1) || '',
      ind2: ov.ind2 || (st._v2Summary && st._v2Summary.overview && st._v2Summary.overview.ind2) || '',
      concept: ov.concept || (st._v2Summary && st._v2Summary.overview && st._v2Summary.overview.concept) || '',
      mainBiz: BIZMAP[String(st.code)] || ov.mainBiz || (st._v2Summary && st._v2Summary.overview && st._v2Summary.overview.mainBiz) || ''
    }
  } : null;
  st._v2Summary = summary;
  var slimFields = undefined;
  if(st.fields){
    slimFields = {};
    ['C','D','E','G','I','K','L'].forEach(function(fk){ if(st.fields[fk]) slimFields[fk] = st.fields[fk]; });
    if(!Object.keys(slimFields).length) slimFields = undefined;
  }
  return {
    key: String(st.code||'') + '|' + String(st.date||''),
    fileKey: fileKey,
    code: String(st.code||''),
    name: st.name || (v2 && v2.name) || '',
    date: st.date || '',
    tag: st.tag || (summary && summary.coreTag) || '',
    price: st.price != null ? st.price : '',
    pe: st.pe != null ? st.pe : '',
    pb: st.pb != null ? st.pb : '',
    roe: st.roe != null ? st.roe : '',
    cap: st.cap != null ? st.cap : '',
    rating: st.rating || '',
    fields: slimFields,
    v2Summary: summary
  };
}

window.__ensurePanoSeed = async function(dateStr){
  if(__loadedState.panoSeed) return;
  var pDate = window.__MANIFEST && window.__MANIFEST.panoSeedDate;
  if(!pDate || (dateStr && dateStr !== pDate)) return;
  __loadedState.panoSeed = true;
  var ps = await CloudAdapter.fetchShard('pano_seed.json');
  if(ps){
    SEED.panoramaSeed = ps;
    SEED_IMG = ps.images || {};
    SEED_IMG_DATE = ps.date || '';
  }
};

window.__ensureMarketDate = async function(dateStr){
  if(!dateStr) return;
  if(!__loadedState.marketBase){
    __loadedState.marketBase = true;
    var pair = await Promise.all([
      CloudAdapter.fetchShard('market/_acc_px.json'),
      CloudAdapter.fetchShard('market/_slim_history.json')
    ]);
    var px = pair[0], slim = pair[1];
    if(px){
      MV3ACCD = px.dates || [];
      MV3ACCPX = px.px || {};
      MV3ACCNAME = px.names || {};
    }
    if(slim){
      __SLIM_HISTORY = slim;
      Object.keys(slim).forEach(function(dt){
        if(!MV3[dt]) MV3[dt] = slim[dt];
        if(!DB.market[dt]) DB.market[dt] = { date: dt };
      });
    }
  }
  // 按需加载全景图默认种子
  await window.__ensurePanoSeed(dateStr);

  // 如果当天还未加载完整分片（为空或仅为 _isSlim 骨架），拉取当天完整 JSON
  var needFull = !MV3[dateStr] || MV3[dateStr]._isSlim;
  var inManifest = window.__MANIFEST && (window.__MANIFEST.marketDates||[]).indexOf(dateStr) >= 0;
  if(needFull && inManifest){
    setStatus('正在加载 ' + dateStr + '…');
    var data = await CloudAdapter.fetchShard('market/' + dateStr + '.json');
    if(data){
      MV3[dateStr] = data;
      DB.market[dateStr] = DB.market[dateStr] || { date: dateStr };
    }
  }
  setStatus('就绪 · 分片模式', true);
};

window.__ensureMacroData = async function(){
  if(__loadedState.macro) return;
  setStatus('正在加载宏观数据…');
  var m = await CloudAdapter.fetchShard('macro/macro.json');
  if(m){
    SEED.phaseMatrix = m.phaseMatrix || [];
    SEED.macroMonthly = m.macroMonthly || [];
    SEED.macroV2 = m.macroV2 || null;
    SEED.macroV4 = m.macroV4 || null;
    SEED.meta = m.meta || {};
    DB.macro = m.macroMap || {};
    DB.meta = m.meta || {};
    window.WB_AUTO_DATA = m.autoData || {};
    if(window.__refreshMacroV4) window.__refreshMacroV4();
    if(!UI.macro || !DB.macro[UI.macro]){
      var ms = Object.keys(DB.macro).sort().reverse();
      UI.macro = ms[0] || '';
    }
    __loadedState.macro = true;
  }
  setStatus('就绪 · 分片模式', true);
};

window.__ensureStocksMeta = async function(){
  if(__loadedState.stocksMeta) return;
  setStatus('正在加载个股清单…');
  var meta = await CloudAdapter.fetchShard('stocks/stocks_meta.json');
  if(meta){
    __STOCKS_META_RAW = meta;
    SEED.stockGroups = meta.stockGroups || [];
    SEED.trades = meta.trades || [];
    BIZMAP = meta.bizMap || {};
    DB.focusStock = meta.focusStock || '';
    DB.stocks = (meta.stocks || []).map(function(item){
      return {
        code: item.code,
        name: item.name,
        date: item.date,
        tag: item.tag,
        price: item.price,
        pe: item.pe,
        pb: item.pb,
        roe: item.roe,
        cap: item.cap,
        rating: item.rating,
        fields: item.fields || {},
        _fileKey: item.fileKey,
        _v2Summary: item.v2Summary || null,
        v2: null
      };
    });
    var cntEl = document.getElementById('cntStock');
    if(cntEl) cntEl.textContent = DB.stocks.length;
    __loadedState.stocksMeta = true;
  }
  setStatus('就绪 · 分片模式', true);
};

window.__ensureStockItem = async function(stockObj){
  if(!stockObj || !stockObj._fileKey) return;
  setStatus('正在加载 ' + (stockObj.name || stockObj.code) + '…');
  var item = await CloudAdapter.fetchShard('stocks/items/' + stockObj._fileKey + '.json');
  if(item){
    if(item.stock){
      for(var k in item.stock){
        if(k !== '_fileKey' && k !== '_v2Summary' && k !== '_loadingV2') stockObj[k] = item.stock[k];
      }
    }
    if(item.v2){
      stockObj.v2 = item.v2;
      V2DATA[String(stockObj.code) + '|' + String(stockObj.date || '')] = item.v2;
      buildMetaFromStock(stockObj); // 同步刷新摘要缓存
    }
  }
  setStatus('就绪 · 分片模式', true);
};

window.__ensureViewData = async function(viewName){
  if(viewName === 'macro'){
    await window.__ensureMacroData();
    renderMacroSide();
    renderMacro();
  } else if(viewName === 'market'){
    await window.__ensureMarketDate(UI.market);
    renderMarketSide();
    renderMarket();
  } else if(viewName === 'stock'){
    await window.__ensureStocksMeta();
    renderStockSide();
    renderCand();
    renderStock();
  }
};

// 新建个股分片档案并立即同步索引
window.__createNewStockShard = async function(code, name, dateStr){
  await window.__ensureStocksMeta();
  var fileKey = String(code) + '_' + String(dateStr).replace(/[^0-9A-Za-z_-]/g, '');
  var existIdx = -1;
  for(var i=0;i<DB.stocks.length;i++){
    if(String(DB.stocks[i].code)===String(code) && String(DB.stocks[i].date||'')===String(dateStr)){
      existIdx = i; break;
    }
  }
  if(existIdx >= 0){
    UI.stock = existIdx;
  } else {
    var st = { code: code, name: name || code, date: dateStr, tag: '', fields: {}, _fileKey: fileKey, v2: null };
    if(typeof window.__blankV2 === 'function') st.v2 = window.__blankV2(code, name || code);
    else st.v2 = { code: code, name: name || code, overview: {}, conclusion: {} };
    buildMetaFromStock(st);
    DB.stocks.unshift(st);
    UI.stock = 0;
  }
  var cntEl = document.getElementById('cntStock');
  if(cntEl) cntEl.textContent = DB.stocks.length;
  renderStockSide();
  renderStock();
  await saveCurrentScope('stock', false);
  return fileKey;
};

// 同步更新 manifest.json（当日期、月份或个股数量变化时才写入，避免无谓请求）
async function syncManifestIfChanged(){
  if(!window.__MANIFEST) return;
  var m = window.__MANIFEST;
  var changed = false;

  // 检查市场日期
  var mvDates = Object.keys(MV3 || {}).sort();
  if(mvDates.length && JSON.stringify(mvDates) !== JSON.stringify(m.marketDates || [])){
    m.marketDates = mvDates;
    m.latestMarketDate = mvDates[mvDates.length - 1];
    changed = true;
    var cmk = document.getElementById('cntMarket');
    if(cmk) cmk.textContent = mvDates.length;
  }

  // 检查宏观月份
  if(__loadedState.macro){
    var allMonths = {};
    ((SEED.macroV4 && SEED.macroV4.months) || []).forEach(function(x){ allMonths[x] = 1; });
    Object.keys(DB.macro || {}).forEach(function(x){ if(/^\d{4}-\d{2}$/.test(x)) allMonths[x] = 1; });
    var mList = Object.keys(allMonths).sort().reverse();
    if(mList.length && JSON.stringify(mList) !== JSON.stringify(m.macroMonths || [])){
      m.macroMonths = mList;
      m.latestMacroMonth = mList[0];
      changed = true;
      var cm = document.getElementById('cntMacro');
      if(cm) cm.textContent = mList.length;
    }
  }

  // 检查个股数量
  if(__loadedState.stocksMeta && DB.stocks.length !== m.stockCount){
    m.stockCount = DB.stocks.length;
    changed = true;
    var cs = document.getElementById('cntStock');
    if(cs) cs.textContent = m.stockCount;
  }

  if(changed){
    await CloudAdapter.saveShard('manifest.json', m);
  }
}

// 增量保存：保存当前修改的分片 + 同步对应轻量索引分片
var __shardSaveTimers = {};
window.__scheduleShardSave = function(scope){
  if(window.CloudAdapter && typeof window.CloudAdapter.isReadOnlyCloud === 'function' && window.CloudAdapter.isReadOnlyCloud()){
    return;
  }
  var target = scope || UI.view || 'market';
  clearTimeout(__shardSaveTimers[target]);
  setStatus('待保存…');
  __shardSaveTimers[target] = setTimeout(function(){
    saveCurrentScope(target, true);
  }, 800);
};

async function saveCurrentScope(scope, silent){
  if(window.CloudAdapter && typeof window.CloudAdapter.isReadOnlyCloud === 'function' && window.CloudAdapter.isReadOnlyCloud()){
    return { ok: false, readOnly: true };
  }
  var targetScope = scope || UI.view || 'market';
  setStatus('正在保存分片…');
  var res = null;

  if(targetScope === 'market' && UI.market && MV3[UI.market]){
    var dayObj = MV3[UI.market];
    // 只有非 _isSlim 的完整数据（或新建日）才写入单日完整分片；如果仅改了账户，确保去掉 _isSlim 之前先拉取完整数据
    if(dayObj._isSlim && window.__MANIFEST && (window.__MANIFEST.marketDates||[]).indexOf(UI.market) >= 0){
      var fullDay = await CloudAdapter.fetchShard('market/' + UI.market + '.json', { ignoreLocal: true });
      if(fullDay){
        fullDay.account = dayObj.account;
        MV3[UI.market] = dayObj = fullDay;
      } else {
        delete dayObj._isSlim;
      }
    }
    res = await CloudAdapter.saveShard('market/' + UI.market + '.json', dayObj);
    // 同步更新 _slim_history.json 中当天的轻量骨架
    __SLIM_HISTORY[UI.market] = extractSlimDay(dayObj);
    await CloudAdapter.saveShard('market/_slim_history.json', __SLIM_HISTORY);
    await syncManifestIfChanged();

  } else if(targetScope === 'stock' && DB.stocks[UI.stock]){
    var st = DB.stocks[UI.stock];
    var metaEntry = buildMetaFromStock(st);
    var stCopy = {};
    Object.keys(st).forEach(function(k){
      if(k !== '_fileKey' && k !== '_v2Summary' && k !== '_loadingV2') stCopy[k] = st[k];
    });
    res = await CloudAdapter.saveShard('stocks/items/' + st._fileKey + '.json', { stock: stCopy, v2: st.v2 });
    // 同步更新 stocks_meta.json 摘要索引，保证总表刷新后 100% 最新
    var allMeta = DB.stocks.map(function(item){ return buildMetaFromStock(item); });
    await CloudAdapter.saveShard('stocks/stocks_meta.json', {
      stocks: allMeta,
      stockGroups: SEED.stockGroups || [],
      trades: SEED.trades || [],
      bizMap: BIZMAP || {},
      focusStock: DB.focusStock || ''
    });
    await syncManifestIfChanged();

  } else if(targetScope === 'macro' && __loadedState.macro){
    res = await CloudAdapter.saveShard('macro/macro.json', {
      phaseMatrix: SEED.phaseMatrix,
      macroMonthly: SEED.macroMonthly,
      macroMap: DB.macro,
      macroV2: SEED.macroV2,
      macroV4: SEED.macroV4,
      autoData: window.WB_AUTO_DATA || {},
      meta: SEED.meta
    });
    await syncManifestIfChanged();
  }

  if(res && res.ok){
    var tag = res.backend === 'github' ? '已推送至 GitHub' : (res.backend === 'worker' ? '已同步至云端' : (res.backend === 'local' ? '已保存至本地分片' : '已暂存至离线队列'));
    setStatus(tag, true);
    if(!silent) toast(tag);
  } else if(res){
    setStatus('已暂存离线队列' + (res.error ? ' (' + res.error + ')' : ''), false);
    if(!silent) toast('同步失败，已暂存离线队列');
  } else {
    setStatus('就绪 · 分片模式', true);
  }
}

// 覆盖全局 save() 与 doExport()
function save(silent){
  saveCurrentScope(UI.view, silent);
}

doExport = async function(){
  setStatus('正在打包备份…');
  await window.__ensureMacroData();
  await window.__ensureStocksMeta();
  var imgs = await idbAll();
  var payload = {
    __v: 2,
    exportedAt: new Date().toISOString(),
    source: 'DAILY STOCK MARKET (Antigravity Sharded)',
    manifest: window.__MANIFEST,
    macro: DB.macro,
    mv3Loaded: Object.fromEntries(Object.entries(MV3).filter(function(kv){ return !kv[1]._isSlim; })),
    slimHistory: __SLIM_HISTORY,
    stocksMeta: DB.stocks.map(buildMetaFromStock),
    stocksLoaded: DB.stocks.filter(function(s){ return !!s.v2; }),
    pano: Object.assign({}, DB.pano),
    images: imgs,
    meta: DB.meta
  };
  var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'DAILY_STOCK_MARKET_backup_' + todayStr() + '.json';
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1000);
  setStatus('备份已导出', true);
  toast('备份已导出');
};

// 接管导入恢复，使其写回分片并更新索引
(function(){
  var fi = document.getElementById('fileImport');
  if(!fi) return;
  // 克隆节点清除原版旧同步监听器，替换为完整的分片持久化导入监听器
  var neo = fi.cloneNode(true);
  fi.parentNode.replaceChild(neo, fi);
  neo.addEventListener('change', function(e){
    var f = e.target.files[0]; if(!f) return;
    var fr = new FileReader();
    fr.onload = async function(){
      try{
        var j = JSON.parse(fr.result);
        await window.__ensureMacroData();
        await window.__ensureStocksMeta();
        if(j.macro){
          DB.macro = Object.assign(DB.macro, j.macro);
          await saveCurrentScope('macro', true);
        }
        if(j.mv3Loaded){
          for(var dt in j.mv3Loaded){
            MV3[dt] = j.mv3Loaded[dt];
            __SLIM_HISTORY[dt] = extractSlimDay(MV3[dt]);
            await CloudAdapter.saveShard('market/' + dt + '.json', MV3[dt]);
          }
          await CloudAdapter.saveShard('market/_slim_history.json', __SLIM_HISTORY);
        }
        if(Array.isArray(j.stocksLoaded) && j.stocksLoaded.length){
          for(var i=0;i<j.stocksLoaded.length;i++){
            var imp = j.stocksLoaded[i];
            var hit = DB.stocks.find(function(x){ return String(x.code)===String(imp.code) && String(x.date||'')===String(imp.date||''); });
            if(hit){
              Object.assign(hit, imp);
            } else {
              DB.stocks.unshift(imp);
            }
            var target = hit || imp;
            buildMetaFromStock(target);
            var cp = Object.assign({}, target);
            delete cp._fileKey; delete cp._v2Summary; delete cp._loadingV2;
            await CloudAdapter.saveShard('stocks/items/' + target._fileKey + '.json', { stock: cp, v2: target.v2 });
          }
          var allMeta = DB.stocks.map(buildMetaFromStock);
          await CloudAdapter.saveShard('stocks/stocks_meta.json', {
            stocks: allMeta, stockGroups: SEED.stockGroups||[], trades: SEED.trades||[], bizMap: BIZMAP||{}, focusStock: DB.focusStock||''
          });
        }
        var imgs = j.images || {};
        Object.keys(imgs).forEach(function(k){ idbPut(k, imgs[k]); });
        await syncManifestIfChanged();
        await window.__ensureViewData(UI.view);
        toast('备份导入并持久化完成');
      }catch(err){
        toast('导入失败：' + err.message);
      }
    };
    fr.readAsText(f);
    e.target.value = '';
  });
})();

// 绑定云端设置弹窗与快捷键（避免与原版委托事件重复绑定）
function bindCloudControls(){
  document.addEventListener('keydown', function(e){
    if((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 's'){
      e.preventDefault();
      save(false);
    }
  });

  // 档案表「核心概念」列编辑时触发个股分片保存
  document.addEventListener('input', function(e){
    var t = e.target;
    if(t && t.classList && t.classList.contains('tagin')){
      window.__scheduleShardSave('stock');
    }
  });

  var modal = document.getElementById('cloudModal');
  var cfgMode = document.getElementById('cfgMode');
  var ghBox = document.getElementById('cfgGithubBox');
  var wkBox = document.getElementById('cfgWorkerBox');

  function toggleModeBoxes(){
    var v = cfgMode.value;
    ghBox.style.display = v === 'github' ? 'block' : 'none';
    wkBox.style.display = v === 'worker' ? 'block' : 'none';
  }
  if(cfgMode) cfgMode.addEventListener('change', toggleModeBoxes);

  var btnCloud = document.getElementById('btnCloud');
  if(btnCloud) btnCloud.addEventListener('click', async function(){
    var cfg = CloudAdapter.loadConfig();
    cfgMode.value = cfg.mode || 'auto';
    document.getElementById('cfgGhOwner').value = cfg.githubOwner || '';
    document.getElementById('cfgGhRepo').value = cfg.githubRepo || '';
    document.getElementById('cfgGhBranch').value = cfg.githubBranch || 'main';
    document.getElementById('cfgGhToken').value = cfg.githubToken || '';
    document.getElementById('cfgWorkerUrl').value = cfg.workerUrl || '';
    document.getElementById('cfgWorkerToken').value = cfg.workerToken || '';
    toggleModeBoxes();
    var qCnt = await CloudAdapter.getQueueCount();
    document.getElementById('cfgQueueInfo').textContent = '待同步队列：' + qCnt + ' 条';
    modal.classList.add('on');
  });

  document.getElementById('btnCloudClose')?.addEventListener('click', function(){ modal.classList.remove('on'); });
  document.getElementById('btnCloudSave')?.addEventListener('click', function(){
    CloudAdapter.saveConfig({
      mode: cfgMode.value,
      githubOwner: document.getElementById('cfgGhOwner').value.trim(),
      githubRepo: document.getElementById('cfgGhRepo').value.trim(),
      githubBranch: document.getElementById('cfgGhBranch').value.trim() || 'main',
      githubToken: document.getElementById('cfgGhToken').value.trim(),
      workerUrl: document.getElementById('cfgWorkerUrl').value.trim(),
      workerToken: document.getElementById('cfgWorkerToken').value.trim()
    });
    modal.classList.remove('on');
    toast('云端存储设置已保存');
  });

  document.getElementById('btnFlushQueue')?.addEventListener('click', async function(){
    var res = await CloudAdapter.flushQueue();
    var qCnt = await CloudAdapter.getQueueCount();
    document.getElementById('cfgQueueInfo').textContent = '待同步队列：' + qCnt + ' 条';
    toast('同步完成：成功 ' + res.okCount + ' 条，失败 ' + res.failCount + ' 条');
  });

  var ss = document.getElementById('stockSearch');
  if(ss) ss.addEventListener('input', function(){ UI.stockQ = this.value.trim(); renderStockSide(); });
}

// 启动入口
async function bootShardedWorkbench(){
  bindCloudControls();
  if(typeof window.__ensureWorkbenchAuth === 'function'){
    await window.__ensureWorkbenchAuth();
  }
  var manifest = await CloudAdapter.fetchShard('manifest.json');
  if(!manifest){
    document.getElementById('bootSub').textContent = '加载 manifest.json 失败，请通过 HTTP 服务打开（python3 serve.py）';
    return;
  }
  window.__MANIFEST = manifest;

  var cm = document.getElementById('cntMacro');
  var cmk = document.getElementById('cntMarket');
  var cs = document.getElementById('cntStock');
  if(cm) cm.textContent = (manifest.macroMonths || []).length;
  if(cmk) cmk.textContent = (manifest.marketDates || []).length;
  if(cs) cs.textContent = manifest.stockCount || 0;

  var latestDate = manifest.latestMarketDate || todayStr();
  UI.macro = manifest.latestMacroMonth || '';

  // 首屏先加载跨日轻量骨架 (31KB) + 最新交易日完整市场分片
  await window.__ensureMarketDate(latestDate);
  // 看板默认日期永远落在今天（今天未收盘/非交易日时，沿用最新交易日完整数据展示）
  UI.market = typeof mv3DefaultDate === 'function' ? mv3DefaultDate() : todayStr();
  if((manifest.marketDates || []).indexOf(UI.market) >= 0 && UI.market !== latestDate){
    await window.__ensureMarketDate(UI.market);
  }
  if(window.mktDpLabel) window.mktDpLabel();
  renderMarketSide();
  renderMarket();

  var mask = document.getElementById('bootMask');
  if(mask) mask.classList.add('hide');

  var fm = document.getElementById('footMeta');
  if(fm) fm.textContent = '版本：' + (manifest.build || BUILD) + ' · 首屏按需加载模式';
  setStatus('就绪 · 分片按需模式', true);
}

bootShardedWorkbench();

})();
