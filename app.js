(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const resolveAsset = path => window.RESIN_ASSETS?.[path] || path;
  const defaults = {route:'paa',diameter:700,cutMode:'section',axis:'z',cut:15,azimuth:35,elevation:20,thickness:20,porosity:54,roughness:70,poreScale:19,seed:42,view:'material',diffusivity:-12,time:30,pH:6,pKa:5,concentration:2,affinity:.5,temperature:25,bedVoidage:40,velocity:10,step:0,sem:'5000'};
  let state = {...defaults}, page = 'structure', renderer, semRenderer, playing = false, playFrame = 0, autoRotate = false, dftRecord = null;
  const bounds = {diameter:[300,1600],cut:[-95,95],azimuth:[0,360],elevation:[-85,85],thickness:[5,70],porosity:[20,65],roughness:[10,90],poreScale:[6,22],seed:[0,999999],diffusivity:[-14,-10],time:[0,360],pH:[0,14],pKa:[-3,9],concentration:[0,20],affinity:[.05,3],temperature:[5,140],bedVoidage:[30,55],velocity:[1,60],step:[0,2]};
  const enums = {route:['paa','ps'],cutMode:['section','slab','whole'],axis:['x','y','z','oblique'],view:['material','sem','sites','diffusion'],sem:['2000','5000']};
  const pages = {
    structure:['01','从一颗树脂，看见内部世界','让真实形貌、微观结构与功能机理，在同一个小球里相遇。'],
    sem:['02','让模拟形貌，向真实切片靠近','从实拍 SEM 的孔腔、结节与粗糙孔壁出发，构建候选体结构。'],
    chemistry:['03','从单体出发，赋予小球功能','连接聚合骨架、交联网络与官能位点，区分真实产品与材料对照。'],
    diffusion:['04','看见分子，逐步深入球心','用同一径向浓度场连接扩散曲线与三维截面。'],
    equilibrium:['05','让微观机理，落在工程边界内','在明确假设下，探索位点解离、示意负载与床层压降。'],
    dft:['06','从一个位点，理解分子作用','生成真实可用的量子化学计算输入，并记录外部计算结果。']
  };
  function notify(message) { $('toast').textContent=message; $('toast').hidden=false; clearTimeout(notify.timer); notify.timer=setTimeout(()=>$('toast').hidden=true,4200); }
  function download(data,name,type='application/json') {
    const url=URL.createObjectURL(new Blob([data],{type})); const a=document.createElement('a'); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function duration(seconds) { return seconds<60?`${seconds.toFixed(1)} s`:seconds<3600?`${(seconds/60).toFixed(1)} min`:seconds<86400?`${(seconds/3600).toFixed(1)} h`:`${(seconds/86400).toFixed(1)} d`; }
  function diffusion() { return ResinScience.diffusion({diameterUm:state.diameter,diffusivity:10**state.diffusivity,timeSeconds:state.time*60,radialSamples:161}); }
  function equilibrium() { return ResinScience.equilibrium({pH:state.pH,pKa:state.pKa,concentrationMm:state.concentration,affinity:state.affinity,capacityEqL:state.route==='paa'?ResinScience.spec.capacityMinEqL:0,temperatureC:state.temperature,diameterUm:state.diameter,bedVoidage:state.bedVoidage/100,velocityMh:state.velocity}); }
  function setPage(next) {
    if(!pages[next]) return;
    if(page==='diffusion' && next!=='diffusion') stopPlayback();
    page=next;
    document.querySelectorAll('.page').forEach(el=>el.classList.toggle('active',el.id===`page-${page}`));
    document.querySelectorAll('.rail>[data-page]').forEach(el=>{el.classList.toggle('active',el.dataset.page===page);el.setAttribute('aria-current',el.dataset.page===page?'page':'false');});
    document.querySelectorAll('[data-controls]').forEach(el=>el.hidden=!el.dataset.controls.split(' ').includes(page));
    $('pageNumber').textContent=pages[page][0]; $('pageTitle').textContent=pages[page][1];
    const dot=document.createElement('span');dot.className='heading-dot';dot.textContent='.';$('pageTitle').append(dot);
    $('pageDescription').textContent=pages[page][2];
    if(renderer) renderer.setState({autoRotate:page==='structure'&&autoRotate});
    if(page==='sem'&&!semRenderer) semRenderer=new ResinRenderer($('semCanvas'));
    refresh();
  }
  function rendererState() {
    const d=diffusion();
    return {cutEnabled:state.cutMode!=='whole',cut:state.cut/100,axis:state.axis,azimuth:state.azimuth,elevation:state.elevation,slab:state.cutMode==='slab',thickness:state.thickness/100,porosity:state.porosity/100,roughness:state.roughness/100,poreScale:state.poreScale,seed:state.seed,view:state.view,diffusionFo:d.fo,uptake:d.uptake};
  }
  function updateSelection(selector,key) {
    document.querySelectorAll(selector).forEach(el=>{const active=el.dataset[key]===String(state[key==='cutmode'?'cutMode':key]);el.classList.toggle('active',active);el.setAttribute('aria-pressed',String(active));});
  }
  function refresh() {
    for(const key of Object.keys(bounds)){if($(key))$(key).value=state[key];}
    $('route').value=state.route; $('cutQuick').value=state.cut; $('timeSlider').value=state.time;
    const output={diameter:`${state.diameter} μm`,cut:`${state.cut>=0?'+':''}${state.cut}%`,azimuth:`${state.azimuth}°`,elevation:`${state.elevation}°`,thickness:`${state.thickness}%`,porosity:`${state.porosity}%`,roughness:`${state.roughness}%`,poreScale:String(state.poreScale),diffusivity:`${(10**state.diffusivity).toExponential(1)} m²/s`,pH:state.pH.toFixed(1),pKa:state.pKa.toFixed(1),concentration:state.concentration.toFixed(1),affinity:state.affinity.toFixed(2),temperature:`${state.temperature} °C`,bedVoidage:`${state.bedVoidage}%`,velocity:`${state.velocity} m/h`};
    Object.entries(output).forEach(([key,text])=>{if($(key+'Out'))$(key+'Out').textContent=text;});
    $('seedValue').textContent=state.seed;
    $('obliqueControls').hidden=state.axis!=='oblique'; $('thicknessControl').hidden=state.cutMode!=='slab';
    $('cut').disabled=state.cutMode==='whole';$('cutQuick').disabled=state.cutMode==='whole';
    ['view','axis','cutmode','step','sem'].forEach(key=>updateSelection(`[data-${key}]`,key));
    const pos=state.cut/100*state.diameter/2;
    $('sectionLabel').textContent=state.cutMode==='whole'?'完整球体':`${state.axis==='oblique'?'任意法向':state.axis.toUpperCase()+' 轴'} · ${pos>=0?'+':''}${pos.toFixed(1)} μm`;
    $('sectionRadius').textContent=state.cutMode==='whole'?`球径 ${state.diameter} μm`:`截面 Ø ${(state.diameter*Math.sqrt(1-(state.cut/100)**2)).toFixed(0)} μm`;
    const ps=state.route==='ps';
    $('materialLabel').textContent=ps?'对照体系 · 磺化聚苯乙烯':'C104Plus · 多孔聚丙烯酸';
    $('routeDescription').textContent=ps?'假设对照材料 · 非 C104Plus 产品配方':'产品资料确认 · 弱酸阳离子交换树脂';
    $('capacitySpec').textContent=ps?'未设定':'≥4.7 eq/L'; $('ionicSpec').textContent=ps?'H⁺（假设）':'H⁺ 型';
    $('chemistryTitle').textContent=ps?'苯乙烯 → 聚苯乙烯网络 → 磺酸位点':'丙烯酸 → 交联网络 → 羧酸位点';
    $('routeTag').textContent=ps?'独立材料对照':'产品骨架示意';
    $('monomerName').textContent=ps?'苯乙烯':'丙烯酸';$('groupName').textContent=ps?'—SO₃H / —SO₃⁻':'—COOH / —COO⁻';
    $('chemistryNote').textContent=ps?'苯乙烯加成聚合形成聚苯乙烯，交联网络再经芳环磺化引入 —SO₃H。图中显示假设 pKa 下的主要质子化形式；这是机理示意，未模拟反应动力学。':'以丙烯酸直接聚合作为示意路线：聚合消耗碳碳双键，单体羧基保留。产品制造工艺与交联配方未公开；图中显示假设 pKa 下的主要质子化形式，不代表所有位点完全一致。';
    $('backboneTitle').textContent=ps?'交联聚苯乙烯':'多孔交联聚丙烯酸';
    $('backboneText').textContent=ps?'常见示意路线以苯乙烯和交联单体形成网络。该分支用于比较，未将 C104Plus 参数移用为此材料的实验数据。':'产品资料确认的骨架。交联剂配方与工艺条件未公开，图中连接方式用于说明网络结构。';
    $('functionTitle').textContent=ps?'磺酸型阳离子交换':'弱酸型阳离子交换';
    $('functionText').textContent=ps?'磺酸官能团提供酸性位点；图示位置与位点数量只表示化学功能，未模拟实际磺化程度和均匀性。':'羧基解离形成带负电的位点。位点解离程度随 pH 变化，受树脂局部环境影响。';
    $('dftFragmentTitle').textContent=ps?'磺酸位点 · 苯磺酸片段':'羧酸位点 · 醋酸片段';
    $('dftPreview').textContent=ResinScience.dftInput(state.route);
    if(page==='structure'&&renderer)renderer.setState(rendererState());
    if(page==='sem'&&semRenderer){semRenderer.setState({...rendererState(),view:'sem',micro:true,cutEnabled:true,slab:false,zoom:state.sem==='5000'?1:0.6});$('semReference').src=resolveAsset(`assets/sem-${state.sem}.jpg`);$('semReference').alt=`${Number(state.sem).toLocaleString()}倍SEM照片透视裁剪`;$('semMagnification').textContent=Number(state.sem).toLocaleString()+'×';}
    if(page==='chemistry')drawMolecule();
    if(page==='diffusion')drawDiffusion();
    if(page==='equilibrium')drawEquilibrium();
    if(page==='dft')drawDftRecord();
    updateLegend();
  }
  function updateLegend() {
    let legend=$('fieldLegend');
    if(!legend){legend=document.createElement('div');legend.id='fieldLegend';legend.className='field-legend';$('viewport').append(legend);}
    legend.hidden=!['diffusion','sites'].includes(state.view);
    if(state.view==='diffusion'){legend.textContent=`c/cₛ   0 ━━━━━ 1   ·   t = ${state.time.toFixed(0)} min`;legend.style.color='#9ec0bb';}
    if(state.view==='sites'){legend.textContent=`● ${state.route==='paa'?'—COOH / —COO⁻':'—SO₃H / —SO₃⁻'} 位点示意 · 数量与尺寸已放大`;legend.style.color='#b7d1a6';}
  }
  function canvasContext(id) {
    const canvas=$(id),box=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
    const w=Math.max(320,box.width),h=box.height||300; canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    const c=canvas.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);return {canvas,c,w,h};
  }
  function chart(id,{xmax=1,ymax=1,xlabel,ylabel,series,marker,xformat=x=>x.toFixed(1),yformat=y=>y.toFixed(1)}) {
    const {c,w,h}=canvasContext(id),m={l:48,r:20,t:28,b:46},pw=w-m.l-m.r,ph=h-m.t-m.b;
    c.fillStyle='#fff';c.fillRect(0,0,w,h);c.lineWidth=1;c.font='9px -apple-system, sans-serif';
    for(let i=0;i<=4;i++){let y=m.t+ph*(1-i/4);c.strokeStyle='#edf0e8';c.beginPath();c.moveTo(m.l,y);c.lineTo(w-m.r,y);c.stroke();c.fillStyle='#98a38c';c.textAlign='right';c.fillText(yformat(ymax*i/4),m.l-9,y+3);let x=m.l+pw*i/4;c.textAlign='center';c.fillText(xformat(xmax*i/4),x,h-m.b+19);}
    c.fillStyle='#829274';c.textAlign='left';c.font='9px -apple-system, sans-serif';c.fillText(ylabel,4,12);c.textAlign='center';c.fillText(xlabel,m.l+pw/2,h-7);
    series.forEach((s,index)=>{c.strokeStyle=s.color||'#729661';c.lineWidth=s.width||2;c.setLineDash(s.dashed?[5,4]:[]);c.beginPath();s.values.forEach(([x,y],i)=>{let xx=m.l+x/xmax*pw,yy=m.t+ph*(1-y/ymax);i?c.lineTo(xx,yy):c.moveTo(xx,yy);});c.stroke();c.setLineDash([]);if(s.label){c.fillStyle=s.color||'#729661';c.textAlign='left';c.font='9px -apple-system, sans-serif';c.fillText('— '+s.label,m.l+10,m.t+12+index*17);}});
    if(marker){let x=m.l+marker.x/xmax*pw,y=m.t+ph*(1-marker.y/ymax);c.setLineDash([3,4]);c.strokeStyle='#b7c4a3';c.beginPath();c.moveTo(x,m.t);c.lineTo(x,m.t+ph);c.stroke();c.setLineDash([]);c.fillStyle='#56764a';c.beginPath();c.arc(x,y,4,0,Math.PI*2);c.fill();}
  }
  function drawDiffusion() {
    const d=diffusion();
    const reference=ResinScience.diffusion({diameterUm:state.diameter,diffusivity:10**state.diffusivity,timeSeconds:d.t50,radialSamples:101});
    chart('diffusionCanvas',{xlabel:'归一化半径 r/R（球心 → 表面）',ylabel:'归一化浓度 c/cₛ',series:[{values:d.radius.map((r,i)=>[r,d.concentration[i]]),label:`当前 · ${state.time.toFixed(0)} min`,color:'#648957',width:2.5},{values:reference.radius.map((r,i)=>[r,reference.concentration[i]]),label:'平均吸收 50% 时',color:'#b6bf9e',dashed:true}]});
    $('uptakeValue').textContent=(d.uptake*100).toFixed(1)+'%';$('t90Value').textContent=duration(d.t90);$('foValue').textContent=d.fo.toExponential(2);$('timeValue').textContent=state.time.toFixed(0)+' min';
  }
  function drawEquilibrium() {
    const eq=equilibrium(),ps=state.route==='ps';
    $('alphaValue').textContent=(eq.alpha*100).toFixed(1)+'%';$('loadingValue').textContent=ps?'未设容量':eq.loadingEqL.toFixed(2);$('pressureValue').textContent=eq.pressureDropKPaM.toFixed(2);
    const pts=Array.from({length:141},(_,i)=>{const ph=i/10;return [ph,100/(1+10**(state.pKa-ph))];});
    chart('equilibriumCanvas',{xmax:14,ymax:100,xlabel:'溶液 pH',ylabel:'酸性位点解离度 α（%）',series:[{values:pts,label:`假设 pKa = ${state.pKa.toFixed(1)}`,color:'#729461'}],marker:{x:state.pH,y:eq.alpha*100},xformat:x=>x.toFixed(1),yformat:y=>y.toFixed(0)});
    const list=$('constraintList');list.replaceChildren();
    const checks=ps?[{label:'产品适用范围',status:'assumption',value:'独立假设材料',source:'C104Plus 容量与温度上限不适用于此分支'},{label:'水黏度模型',status:state.temperature>100?'warning':'assumption',value:`${state.temperature} °C`,source:'Ergun 使用液态水物性；高温液态需压力条件'},{label:'床层空隙率',status:'assumption',value:`${state.bedVoidage}%`,source:'用户假设，非颗粒内孔隙率'}]:eq.checks;
    checks.forEach(item=>{const row=document.createElement('div');row.className='constraint-row '+(item.status==='warning'?'warn':item.status);const icon=document.createElement('span');icon.className='status';icon.textContent=item.status==='pass'?'✓':item.status==='fail'?'!':'○';const title=document.createElement('div');title.textContent=item.label;const src=document.createElement('small');src.textContent=item.source;title.append(src);const value=document.createElement('b');value.textContent=String(item.value);row.append(icon,title,value);list.append(row);});
  }
  function drawMolecule() {
    const {c,w,h}=canvasContext('moleculeCanvas'); const ps=state.route==='ps',step=state.step;
    c.fillStyle='#f8faf4';c.fillRect(0,0,w,h);
    const k=Math.min(1,w/660),ox=w/2,oy=h/2;
    c.save();c.translate(ox,oy);c.scale(k,k);
    function bond(x1,y1,x2,y2,double=false,dashed=false){c.strokeStyle=dashed?'#b0bba2':'#8d9b82';c.lineWidth=double?2:3;c.setLineDash(dashed?[5,5]:[]);c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();if(double){c.beginPath();c.moveTo(x1,y1+5);c.lineTo(x2,y2+5);c.stroke();}c.setLineDash([]);}
    function atom(x,y,label,color='#879b72',radius=12){c.beginPath();c.arc(x+2,y+2,radius,0,Math.PI*2);c.fillStyle='#d9e1ce';c.fill();c.beginPath();c.arc(x,y,radius,0,Math.PI*2);c.fillStyle=color;c.fill();c.fillStyle='#fff';c.font='10px -apple-system, sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(label,x,y+.5);}
    function text(x,y,txt,color='#73856a',size=13){c.fillStyle=color;c.font=`${size}px -apple-system, sans-serif`;c.textAlign='center';c.textBaseline='middle';c.fillText(txt,x,y);}
    function ring(x,y,r=28,group=false){const pts=Array.from({length:6},(_,i)=>[x+Math.cos(i*Math.PI/3-Math.PI/2)*r,y+Math.sin(i*Math.PI/3-Math.PI/2)*r]);pts.forEach((p,i)=>bond(...p,...pts[(i+1)%6]));c.beginPath();c.arc(x,y,r*.53,0,Math.PI*2);c.strokeStyle='#94a287';c.lineWidth=1;c.stroke();if(group){bond(x,y+r,x,y+r+17);text(x,y+r+30,state.pH>state.pKa?'SO₃⁻':'SO₃H','#b39750',12);}}
    if(step===0){
      if(ps){ring(-70,5,48);bond(-70,-43,-70,-78);bond(-70,-78,-15,-102,true);atom(-70,-78,'CH',undefined,16);atom(-15,-102,'CH₂',undefined,18);text(75,0,'C₆H₅—CH=CH₂','#526b46',22);text(75,35,'苯乙烯单体','#91a181',12);}
      else{bond(-160,0,-75,0,true);bond(-75,0,5,0);bond(5,0,55,-52,true);bond(5,0,66,47);bond(66,47,119,47);atom(-160,0,'CH₂',undefined,21);atom(-75,0,'CH',undefined,20);atom(5,0,'C',undefined,15);atom(55,-52,'O','#bc8571',16);atom(66,47,'O','#bc8571',16);atom(119,47,'H','#b9bfaa',12);text(0,100,'丙烯酸单体 · CH₂=CH—COOH','#6d845d',14);}
    }else{
      const count=6,spacing=79,start=-197;
      for(let i=0;i<count;i++){const x=start+i*spacing,y=i%2?12:-12;if(i<count-1)bond(x,y,x+spacing,(i+1)%2?12:-12);if(i%2===1){bond(x,y,x,y+30);if(ps){ring(x,y+57,26,step===2);}else{const alpha=1/(1+10**(state.pKa-state.pH));text(x,y+48,step===2&&alpha>.5?'COO⁻':'COOH','#b5846b',16);c.strokeStyle='#c8d3bc';if(step===2){c.beginPath();c.ellipse(x,y+47,33,17,0,0,Math.PI*2);c.stroke();}}}atom(x,y,i%2?'CH':'CH₂',undefined,i%2?15:17);}
      bond(start-24,-12,start-17,-12);text(start-36,-12,'…');bond(start+5*spacing+15,12,start+5*spacing+25,12);text(start+5*spacing+37,12,'…');
      // Network connectivity is an independent sketch: attaching an extra bond
      // to a labelled CH backbone site would incorrectly draw pentavalent carbon.
      bond(-125,-70,-42,-85,false,true);bond(-42,-85,40,-65,false,true);bond(40,-65,120,-84,false,true);bond(-42,-85,-15,-46,false,true);text(-8,-111,'上方虚线：网络连通示意，非原子化学键 · 配方未公开','#97a48a',10);
      text(0,143,ps?(step===2?'芳环官能化 → 磺酸位点':'聚苯乙烯骨架 · 官能化前'):(step===2?'保留的羧基 ⇌ 解离位点（受 pH 影响）':'聚合消耗 C=C，羧基保留于侧链'),'#79916b',12);
    }
    c.restore();c.fillStyle='#a0ac94';c.font='9px -apple-system, sans-serif';c.textAlign='left';c.fillText('化学结构与反应路径示意 · 非原子尺度动力学',15,22);
  }
  function drawDftRecord() {
    const el=$('dftResults');el.replaceChildren();el.hidden=!dftRecord;if(!dftRecord)return;
    const h=document.createElement('h3');h.textContent='已导入计算记录 · '+dftRecord.molecule;el.append(h);
    const fields=[['method','方法'],['source','来源'],['energyHartree','电子总能 / Hartree'],['homoEv','HOMO / eV'],['lumoEv','LUMO / eV'],['dipoleDebye','偶极矩 / Debye']];
    fields.forEach(([key,label])=>{if(dftRecord[key]!==undefined){const line=document.createElement('div');line.textContent=label+'：'+dftRecord[key];el.append(line);}});
    const note=document.createElement('small');note.textContent='此处展示用户文件中的记录，未自动验证计算收敛性或与当前材料分支的一致性。';el.append(note);
  }
  function stopPlayback(){playing=false;cancelAnimationFrame(playFrame);$('playDiffusion').textContent='▶ 播放扩散';}
  function startPlayback(){if(playing){stopPlayback();return;}playing=true;if(state.time>=360)state.time=0;$('playDiffusion').textContent='Ⅱ 暂停扩散';let last=0;function tick(now){if(!playing)return;if(!last)last=now;const dt=Math.min(120,now-last);last=now;state.time=Math.min(360,state.time+dt*.009);$('timeSlider').value=state.time;drawDiffusion();if(state.time>=360){stopPlayback();return;}playFrame=requestAnimationFrame(tick);}playFrame=requestAnimationFrame(tick);}
  function validateConfig(raw){if(!raw||raw.schema!=='resin-studio-v4'||!raw.parameters)throw Error('这不是 Resin Studio v4 配置文件。');const clean={...defaults};for(const[key,value]of Object.entries(raw.parameters)){if(bounds[key]){const [lo,hi]=bounds[key];if(typeof value!=='number'||!Number.isFinite(value)||value<lo||value>hi)throw Error(`参数 ${key} 超出允许范围。`);clean[key]=value;}else if(enums[key]){if(!enums[key].includes(value))throw Error(`参数 ${key} 无效。`);clean[key]=value;}}if(!Number.isInteger(clean.seed)||!Number.isInteger(clean.step))throw Error('种子与聚合步骤必须为整数。');return clean;}
  async function readJson(file){if(!file)throw Error('请选择文件。');if(file.size>2*1024*1024)throw Error('JSON 文件需小于 2 MB。');return JSON.parse(await file.text());}
  function wire(){
    document.querySelectorAll('[data-page]').forEach(el=>el.addEventListener('click',()=>setPage(el.dataset.page)));
    Object.keys(bounds).filter(key=>$(key)).forEach(key=>$(key).addEventListener('input',e=>{state[key]=Number(e.target.value);refresh();}));
    $('cutQuick').addEventListener('input',e=>{state.cut=Number(e.target.value);refresh();});
    [['cutmode','cutMode'],['axis','axis'],['view','view'],['step','step'],['sem','sem']].forEach(([data,key])=>document.querySelectorAll(`[data-${data}]`).forEach(el=>el.addEventListener('click',()=>{state[key]=key==='step'?Number(el.dataset[data]):el.dataset[data];refresh();})));
    $('route').addEventListener('change',e=>{state.route=e.target.value;state.pKa=state.route==='ps'?-1:5;state.step=0;refresh();notify(state.route==='ps'?'已切换为独立聚苯乙烯对照；未套用本品容量。':'已返回 C104Plus 产品模型。');});
    $('centerSlice').addEventListener('click',()=>{state.cut=0;state.cutMode='section';refresh();});
    $('newSeed').addEventListener('click',()=>{state.seed=(state.seed*1664525+1013904223)>>>0;state.seed%=1000000;refresh();});
    $('resetView').addEventListener('click',()=>renderer?.resetView());
    $('autoRotate').addEventListener('click',()=>{autoRotate=!autoRotate;$('autoRotate').setAttribute('aria-pressed',String(autoRotate));renderer?.setState({autoRotate});});
    $('fullScreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('viewport').requestFullscreen();}catch{notify('当前浏览器不支持全屏，可使用浏览器缩放。');}});
    $('resetAll').addEventListener('click',()=>{stopPlayback();state={...defaults};autoRotate=false;$('autoRotate').setAttribute('aria-pressed','false');renderer?.setState({autoRotate:false});renderer?.resetView();semRenderer?.resetView();refresh();notify('已恢复默认参数。');});
    $('timeSlider').addEventListener('input',e=>{stopPlayback();state.time=Number(e.target.value);refresh();});
    $('playDiffusion').addEventListener('click',startPlayback);
    $('seeDiffusion3d').addEventListener('click',()=>{state.view='diffusion';state.cutMode='section';setPage('structure');});
    ['openSources','showSources'].forEach(id=>$(id).addEventListener('click',()=>$('sourceDialog').showModal()));
    document.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>$(el.dataset.close).close()));
    document.querySelectorAll('dialog').forEach(el=>el.addEventListener('click',e=>{if(e.target===el){const r=el.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)el.close();}}));
    document.querySelectorAll('[data-photo]').forEach(el=>el.addEventListener('click',()=>{$('photoPreview').src=el.dataset.photo;$('photoDialog').showModal();}));
    $('saveProject').addEventListener('click',()=>{download(JSON.stringify({schema:'resin-studio-v4',savedAt:new Date().toISOString(),parameters:state,notes:'3D candidate morphology; not a unique reconstruction. D and pKa are assumptions.'},null,2),'resin-studio-config.json');notify('配置已导出，包含随机种子与所有模拟参数。');});
    $('importProject').addEventListener('change',async e=>{try{const next=validateConfig(await readJson(e.target.files[0]));stopPlayback();state=next;refresh();notify('已恢复配置。');}catch(error){notify('导入失败：'+error.message);}finally{e.target.value='';}});
    $('downloadDft').addEventListener('click',()=>download(ResinScience.dftInput(state.route),state.route==='paa'?'acetic-acid-orca.inp':'benzenesulfonic-acid-orca.inp','text/plain'));
    $('dftSchema').addEventListener('click',()=>{download(JSON.stringify({schema:'resin-dft-v1',molecule:'请填写实际计算分子',method:'请填写方法/基组/溶剂',source:'请填写计算日志名称',energyHartree:null,homoEv:null,lumoEv:null,dipoleDebye:null},null,2),'dft-result-template.json');notify('已下载格式模板；将 null 替换为计算结果，未计算的字段可删除。');});
    $('importDft').addEventListener('change',async e=>{try{const data=await readJson(e.target.files[0]);if(data.schema!=='resin-dft-v1')throw Error('请使用结果格式模板。');for(const key of ['molecule','method','source'])if(typeof data[key]!=='string'||!data[key].trim()||data[key].length>300||data[key].startsWith('请填写'))throw Error(`请填写有效 ${key}。`);let count=0;const clean={schema:data.schema,molecule:data.molecule,method:data.method,source:data.source};for(const key of ['energyHartree','homoEv','lumoEv','dipoleDebye'])if(data[key]!==undefined&&data[key]!==null){if(typeof data[key]!=='number'||!Number.isFinite(data[key])||(key==='dipoleDebye'&&data[key]<0))throw Error(`${key} 必须为有效数值。`);clean[key]=data[key];count++;}if(!count)throw Error('至少填写一项计算结果。');dftRecord=clean;drawDftRecord();notify('计算记录已载入。');}catch(error){notify('导入失败：'+error.message);}finally{e.target.value='';}});
    $('exportImage').addEventListener('click',exportCurrent);
    let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(refresh,100);});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPlayback();});
  }
  async function exportCurrent(){
    try{
      const out=document.createElement('canvas');let source;
      if(page==='structure'){renderer.exportPNG();source=$('resinCanvas');}
      else if(page==='sem'){semRenderer.exportPNG();source=$('semCanvas');}
      else if(page==='chemistry')source=$('moleculeCanvas');
      else if(page==='diffusion')source=$('diffusionCanvas');
      else if(page==='equilibrium')source=$('equilibriumCanvas');
      else{download(ResinScience.dftInput(state.route),state.route==='paa'?'acetic-acid-orca.inp':'benzenesulfonic-acid-orca.inp','text/plain');notify('DFT 模块已导出计算输入。');return;}
      const compare=page==='sem';out.width=Math.max(1100,source.width);out.height=Math.round(out.width*(compare?.47:source.height/source.width))+150;const c=out.getContext('2d');c.fillStyle='#f3f4ef';c.fillRect(0,0,out.width,out.height);c.fillStyle='#294333';c.font='bold 23px sans-serif';c.fillText(`RESIN STUDIO / ${pages[page][1]}`,28,38);const bodyH=out.height-150;if(compare){const img=$('semReference');await img.decode();const cover=(image,x)=>{const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height,dw=out.width/2,scale=Math.max(dw/iw,bodyH/ih),sw=dw/scale,sh=bodyH/scale;c.drawImage(image,(iw-sw)/2,(ih-sh)/2,sw,sh,x,65,dw,bodyH);};cover(img,0);cover(source,out.width/2);}else c.drawImage(source,0,65,out.width,bodyH);c.fillStyle='#61765a';c.font='14px sans-serif';c.fillText(`${state.route==='paa'?'C104Plus / PAA':'PS / 假设对照'} · Ø ${state.diameter} μm · ${state.axis.toUpperCase()} ${(state.cut/100).toFixed(2)}R · seed ${state.seed} · ${compare?'左：实拍参考 / 右：模拟形貌':state.view}`,28,out.height-49);c.font='12px sans-serif';c.fillText(`候选体结构，孔结构视觉放大；非唯一真实重建。D = ${(10**state.diffusivity).toExponential(1)} m²/s；t = ${state.time.toFixed(0)} min。`,28,out.height-24);const a=document.createElement('a');a.download=`resin-${page}-${state.seed}.png`;a.href=out.toDataURL('image/png');a.click();notify('图像已导出，包含模型参数与来源说明。');
    }catch(error){notify('导出未完成：'+error.message);}
  }
  try{renderer=new ResinRenderer($('resinCanvas'));}catch(error){$('renderFallback').hidden=false;$('renderFallback').textContent=error.message;}
  wire();setPage('structure');
  window.ResinStudio={getState:()=>({...state}),validateConfig,get page(){return page;}};
})();
