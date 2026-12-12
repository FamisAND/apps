import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root=new URL('../../',import.meta.url);
const ft=fs.readFileSync(new URL('full_training.html',root),'utf8');
const pat=fs.readFileSync(new URL('patrimonio.html',root),'utf8');
function between(source,start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,`No se encontró ${start}`);
  return source.slice(a,b);
}
function context(source,globals={}){
  const ctx=vm.createContext({console,structuredClone,...globals});
  vm.runInContext(source,ctx);
  return ctx;
}
const money=v=>v==null||v===''?NaN:Number(String(v).replace(',','.'));

test('dividendos y transferencias no afectan al resultado, y PRESTEC solo al resultado después',()=>{
  const ctx=context(between(ft,'const FT_TRANSFER_CATS','const SEED_CLIENTS'));
  const gastos=[
    {desc:'Alquiler',cat:'instalaciones',amount:500},
    {desc:'DIVIS SERGIO',cat:'dividendos',amount:8575},
    {desc:'DIVIS GERARD',cat:'dividendos',amount:8925},
    {desc:'PRESTEC',cat:'financiero',amount:968.06},
    {desc:'Traspaso',cat:'inversion_aporte',amount:1000},
    {desc:'Reembolso',cat:'inversion_retiro',amount:300,direction:'credit'}
  ];
  const expense=mode=>gastos.filter(g=>ctx.isOperatingExpense(g,mode)).reduce((s,g)=>s+g.amount,0);
  assert.equal(expense('before'),500);
  assert.equal(expense('after'),1468.06);
  assert.equal(ctx.confirmedLoanTotal({gastos}),968.06);
  assert.equal(10000-expense('before'),9500);
  assert.equal(10000-expense('after'),8531.94);
  assert.equal(ctx.effectiveGastoCat({desc:'PRESTEC',cat:'traspaso_interno'}),'traspaso_interno');
});

test('la gráfica de inversiones usa solo depósitos guardados y NAV original, sin leer gastos',()=>{
  const months={
    '2026-01':{gastos:[{cat:'inversion_aporte',amount:1000}],meta:{inversiones:4000}},
    '2026-02':{gastos:[{cat:'inversion_aporte',amount:500},{cat:'inversion_retiro',amount:200}],meta:{inversiones:4500}}
  };
  const ctx=context(between(ft,'function validInvestmentDate','let _dashCharts'),{db:{months}});
  assert.equal(ctx.investmentStatsAt('2026-01').deposited,null);
  assert.equal(ctx.investmentStatsAt('2026-01').market,4000);
  ctx.db.investmentMovements=[
    {id:'a',date:'2026-01-20',amount:50000,type:'deposit'},
    {id:'b',date:'2026-02-15',amount:1000,type:'withdrawal'}
  ];
  assert.equal(ctx.investmentStatsAt('2025-12').deposited,null);
  assert.equal(ctx.investmentStatsAt('2026-01').deposited,50000);
  assert.equal(ctx.investmentStatsAt('2026-02').deposited,49000);
  assert.equal(ctx.investmentStatsAt('2026-02').market,4500);
  assert.equal(months['2026-02'].gastos.length,2);
});

test('el panel permite alta, edición y borrado sin alterar NAV, gastos ni capital previo',()=>{
  const months={'2026-01':{gastos:[{id:'g1',amount:950,cat:'financiero'}],meta:{inversiones:82500}}};
  const db={months,investmentBasis:{month:'2026-01',amount:70000,complete:true}};
  const original=structuredClone(db);
  const nodes=Object.fromEntries(['investmentMoveDate','investmentMoveAmount','investmentMoveType','investmentMoveError','investmentMoveSave','investmentMoveCancel','investmentMovesPanel'].map(id=>[id,{value:'',textContent:'',classList:{add(){},remove(){}},open:false}]));
  let saves=0;
  const ctx=context(between(ft,'function validInvestmentDate','let _dashCharts')+between(ft,'let editInvestmentMoveId=null','function openGastoModal'),{
    db,document:{getElementById:id=>nodes[id]},curKey:()=> '2026-01',uid:()=> 'mov1',save:()=>{saves++;},
    renderInvestmentMovements:()=>{},toast:()=>{},confirm:()=>true,fmt:v=>String(v)
  });
  ctx.renderInvestmentMovements=()=>{};
  nodes.investmentMoveDate.value='2026-01-20';nodes.investmentMoveAmount.value='50000';nodes.investmentMoveType.value='deposit';
  ctx.saveInvestmentMovement();
  assert.equal(saves,1);assert.equal(db.investmentMovements.length,1);
  nodes.investmentMoveDate.value='2026-01-20';nodes.investmentMoveAmount.value='50000';nodes.investmentMoveType.value='deposit';
  ctx.saveInvestmentMovement();assert.equal(saves,1);assert.match(nodes.investmentMoveError.textContent,/ya está registrado/);
  nodes.investmentMoveDate.value='2026-02-30';nodes.investmentMoveAmount.value='1';
  ctx.saveInvestmentMovement();assert.equal(saves,1);assert.equal(db.investmentMovements.length,1);
  ctx.editInvestmentMovement('mov1');nodes.investmentMoveAmount.value='51000';ctx.saveInvestmentMovement();
  assert.equal(saves,2);assert.equal(db.investmentMovements[0].amount,51000);
  assert.equal(ctx.investmentStatsAt('2026-01').deposited,51000);
  ctx.deleteInvestmentMovement('mov1');assert.equal(saves,3);assert.equal(db.investmentMovements.length,0);
  ctx.save=()=>{throw new Error('No se pudo guardar');};
  nodes.investmentMoveDate.value='2026-01-20';nodes.investmentMoveAmount.value='51000';
  ctx.saveInvestmentMovement();assert.equal(db.investmentMovements.length,0);
  assert.deepEqual(db.months,original.months);assert.deepEqual(db.investmentBasis,original.investmentBasis);
});

test('la tarjeta de beneficio conserva la presentación anterior y no ofrece selector de financiación',()=>{
  assert.match(ft,/<div class="card"><div class="card-title">Beneficio mensual<\/div><div style="height:180px;"><canvas id="cBen"><\/canvas><\/div><\/div>/);
  assert.doesNotMatch(ft,/dashFinanceMode|setDashFinanceMode|Criterio del beneficio/);
  assert.match(ft,/Inversiones · NAV y capital depositado/);
});

test('el dashboard incluye el mes actual con gastos o caja, excluye futuros y no inventa medias de beneficio',()=>{
  const ctx=context(between(ft,'function hasRecordedOperatingExpense','function getChartLimits'),{
    isOperatingExpense:g=>!['dividendos','traspaso_interno'].includes(g.cat)
  });
  const months={
    '2026-09':{gastos:[{cat:'personal',amount:100}]},
    '2026-10':{gastos:[{cat:'personal',amount:100}]},
    '2026-11':{gastos:[{cat:'personal',amount:100}],meta:{caja:1500}},
    '2026-12':{gastos:[{cat:'personal',amount:100}]}
  };
  assert.deepEqual(Array.from(ctx.dashboardMonthKeys(months,'2026-11')),['2026-09','2026-10','2026-11']);
  months['2026-11']={gastos:[{cat:'dividendos',amount:1000}],meta:{caja:1500}};
  assert.equal(ctx.hasRecordedOperatingExpense(months['2026-11']),false);
  assert.deepEqual(Array.from(ctx.dashboardMonthKeys(months,'2026-11')),['2026-09','2026-10','2026-11']);
  assert.deepEqual(Array.from(ctx.calcMovingAverage([100,200,null],2)),[null,150,null]);
  months['2026-11']={gastos:[{cat:'dividendos',amount:1000}]};
  assert.deepEqual(Array.from(ctx.dashboardMonthKeys(months,'2026-11')),['2026-09','2026-10']);
});

test('la gráfica muestra la caja de un mes sin gastos y deja su beneficio sin calcular',()=>{
  const charts={};
  const Chart=class{constructor(node,config){charts[node.id]=config;}destroy(){}};
  const nodes=new Map();
  const document={getElementById:id=>{
    if(id==='cGymOcup'||id==='dashTrainerSelect')return null;
    if(!nodes.has(id))nodes.set(id,{id,innerHTML:''});
    return nodes.get(id);
  }};
  const db={clients:[],team:[],services:[],months:{
    '2026-10':{entries:[{price:1000}],gastos:[{cat:'personal',amount:200}],meta:{caja:1000}},
    '2026-11':{entries:[{price:1500}],gastos:[],meta:{caja:2000}}
  }};
  const fixedDate=class extends Date{constructor(...args){super(...(args.length?args:['2026-11-30T12:00:00Z']));}};
  const src=between(ft,'function hasRecordedOperatingExpense','function getChartLimits')+
    between(ft,'function renderDashboard','// Render del chart de ocupación por trainer mes a mes');
  const ctx=context(src,{db,Date:fixedDate,document,Chart,
    isOperatingExpense:g=>g.cat!=='dividendos',destroyDashCharts:()=>{},getChartLimits:()=>({min:0,max:100}),
    calcTicketForMonth:()=>10,calcTicketForKeys:()=>10,
    calcBreakEvenForKey:()=>({BE:100}),calcBreakEvenForKeys:()=>({BE:100}),
    calcGymOccupancy:()=>({labels:[],data:[],horasMax:[],horasReales:[]}),
    investmentStatsAt:()=>({deposited:null,market:null}),
    effectiveGastoCat:g=>g.cat,renderMgnSegChart:()=>{},renderBEPersonalChart:()=>{},
    fmt:v=>String(v),MES:['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'],
    CAT_COL:{},CAT_LBL:{},GAS_COL:{},GAS_LBL:{},ZCFG:{},
    dashRangeMonths:12,dashViewMode:'monthly',_dashCharts:{}});
  ctx.renderDashboard();
  assert.deepEqual(Array.from(charts.cDeuda.data.labels),['Oct 26','Nov 26']);
  assert.deepEqual(Array.from(charts.cDeuda.data.datasets[1].data),[1000,2000]);
  assert.deepEqual(Array.from(charts.cBen.data.datasets[0].data),[800,null]);
  assert.deepEqual(Array.from(charts.cFG.data.datasets[0].data),[1000,null]);
  db.months['2026-11'].gastos=[{cat:'personal',amount:300}];
  ctx.renderDashboard();
  assert.deepEqual(Array.from(charts.cBen.data.datasets[0].data),[800,1200]);
  assert.match(nodes.get('dashKpis').innerHTML,/Facturación YTD 2026/);
});

test('CSV de abonos permite retiradas internas sin convertirlas en facturación',()=>{
  const src=between(ft,'function parseExtractoRows','function openImportPreview');
  const ctx=context(src,{
    _norm:v=>String(v).toLowerCase(),
    _parseAmount:v=>v===''||v==null?null:Number(v),
    _parseDate:v=>v,
    _guessCols:()=>({date:-1,conc:-1,amt:-1,deb:-1,cre:-1})
  });
  const rows=[['Fecha','Concepto','Cargo','Abono'],['2026-01-01','Aporte','100',''],['2026-01-02','Retirada','','250']];
  const result=ctx.parseExtractoRows(rows);
  assert.equal(result.length,2);
  assert.deepEqual(Array.from(result,r=>r.direction),['debit','credit']);
  assert.deepEqual(Array.from(result,r=>r.amount),[100,250]);
});

test('el ajuste antiguo se revierte al leer, y doce meses son calendario consecutivo',()=>{
  const training={months:{
    '2025-01':{entries:[{price:2000}],gastos:[{desc:'PRESTEC',cat:'financiero',amount:950},{cat:'dividendos',amount:17500},{cat:'otros',amount:200}],meta:{caja:1000,inversiones:2000,deuda:500}}
  }};
  const FTRecords={allowed:n=>n==='training',values:new Map([['training',{ft_v4:training}]])};
  const fixedDate=class extends Date{constructor(...args){super(...(args.length?args:['2026-11-20T00:00:00Z']));}};
  const src=between(pat,'function originalCompanyBenefit','function defaultSections')+
    between(pat,'function calcEmpParts','// ── Calcular rentabilidad');
  const ctx=context(src,{parseMoneyValue:money,fmt:v=>String(v),window:{FTRecords},FTRecords,Date:fixedDate});
  const entry={year:2025,month:0,key:'2025-0',emp_ben_mes:'1701.51',_loan95151Sep2024:true,emp_caja:'2500'};
  assert.equal(ctx.originalCompanyBenefit(entry),750);
  assert.equal(ctx.originalCompanyBenefit(entry),750);
  const p={entries:[entry,{year:2024,month:11,key:'2024-11',emp_ben_mes:'999'}],empresaSection:{per:4,participacion:49}};
  const info=ctx.calcBen12Info(entry,p);
  assert.equal(info.count,2);
  assert.equal(info.sum,2799);
  assert.equal(info.provisional,true);
  assert.equal(info.manualFallback,true);
  assert.equal(ctx.trainingCompanySnapshot('2025-01').before,1800);
  const valuation=ctx.calcEmpParts(entry,p);
  assert.equal(valuation.cajaTotal,2500);
  assert.equal(valuation.provisional,true);
  assert.equal(valuation.total,(2799*4+2500)*0.49);
  ctx.FTRecords.allowed=()=>false;
  assert.equal(ctx.trainingCompanySnapshot('2025-01'),null);
  const historical={entries:[{year:2023,month:11,emp_ben_mes:'9999'},...Array.from({length:12},(_,month)=>month===5?null:{year:2024,month,emp_ben_mes:'100'}).filter(Boolean)]};
  const december=historical.entries.at(-1);
  const exact=ctx.calcBen12Info(december,historical);
  assert.equal(exact.count,11);
  assert.equal(exact.sum,1100);
  assert.equal(exact.provisional,true);
});

test('la valoración toma 12 beneficios vigentes y la última posición; responde al origen y al PER sin alterar registros',()=>{
  const months=Object.fromEntries(Array.from({length:12},(_,i)=>{
    const key=`${i===0?2025:2026}-${String(i===0?12:i).padStart(2,'0')}`;
    return [key,{entries:[{price:i===11?2100:1100}],gastos:[{cat:'personal',amount:100}],meta:{caja:1000,inversiones:2000,deuda:500}}];
  }));
  months['2026-11'].meta={caja:1200,inversiones:2500,deuda:700};
  const training={months};
  const FTRecords={allowed:n=>n==='training',values:new Map([['training',{ft_v4:training}]])};
  const fixedDate=class extends Date{constructor(...args){super(...(args.length?args:['2026-11-30T12:00:00Z']));}};
  const src=between(pat,'function originalCompanyBenefit','function defaultSections')+
    between(pat,'function calcEmpParts','// ── Calcular rentabilidad');
  const ctx=context(src,{parseMoneyValue:money,window:{FTRecords},FTRecords,Date:fixedDate});
  const entry={year:2026,month:10,key:'2026-10',emp_ben_mes:'99',emp_caja:'95',emp_ben12:'999'};
  const p={entries:[entry],empresaSection:{per:4,participacion:49}};
  const original=structuredClone({entry,training});
  let valuation=ctx.calcEmpParts(entry,p);
  assert.equal(ctx.trainingCompanySnapshot('2026-11').before,2000);
  assert.equal(ctx.latestTrainingCompanyPosition('2026-11').net,3000);
  assert.equal(valuation.months,12);
  assert.equal(valuation.ben12,13000);
  assert.equal(valuation.cajaTotal,3000);
  assert.equal(valuation.total,26950);
  training.months['2026-11'].entries[0].price+=200;
  assert.equal(ctx.calcEmp(entry,p)-valuation.total,200*4*.49);
  training.months['2026-11'].meta.caja+=300;
  assert.equal(ctx.calcEmpParts(entry,p).cajaTotal,3300);
  assert.equal(ctx.calcEmp(entry,p),(13200*4+3300)*.49);
  p.empresaSection.per=5;
  assert.equal(ctx.calcEmp(entry,p),(13200*5+3300)*.49);
  assert.deepEqual(entry,original.entry);
  assert.equal(original.training.months['2026-11'].entries[0].price,2100);
});

test('las alternativas manuales explícitas prevalecen, y sin datos del mes se usa la última posición completa',()=>{
  const training={months:{
    '2026-10':{entries:[{price:1100}],gastos:[{cat:'personal',amount:100}],meta:{caja:2000,inversiones:3000,deuda:500}},
    '2026-11':{entries:[{price:2100}],gastos:[{cat:'personal',amount:100}],meta:{caja:2400,inversiones:3000,deuda:null}}
  }};
  const FTRecords={allowed:()=>true,values:new Map([['training',{ft_v4:training}]])};
  const fixedDate=class extends Date{constructor(...args){super(...(args.length?args:['2026-11-30T12:00:00Z']));}};
  const src=between(pat,'function originalCompanyBenefit','function defaultSections')+
    between(pat,'function calcEmpParts','// ── Calcular rentabilidad');
  const ctx=context(src,{parseMoneyValue:money,window:{FTRecords},FTRecords,Date:fixedDate});
  const entry={year:2026,month:10,emp_ben_mes:'3000',emp_caja:'7000',emp_ben12:'5000'};
  const p={entries:[entry],empresaSection:{per:4,participacion:49}};
  assert.equal(ctx.latestTrainingCompanyPosition('2026-11').net,4500);
  assert.equal(ctx.calcEmpParts(entry,p).cajaTotal,4500);
  assert.equal(ctx.calcEmpParts(entry,p).ben12,3000);
  entry._companyManual={benefitMonth:true,net:true,benefit12:true};
  assert.equal(ctx.calcEmpParts(entry,p).ben12,5000);
  assert.equal(ctx.calcEmpParts(entry,p).cajaTotal,7000);
  assert.equal(ctx.calcEmp(entry,p),(5000*4+7000)*.49);
  entry._companyManual.benefit12=false;
  assert.equal(ctx.calcEmpParts(entry,p).ben12,4000);
  FTRecords.allowed=()=>false;
  assert.equal(ctx.calcEmp(entry,p),(3000*4+7000)*.49);
});

test('editar los campos de Empresa activa la alternativa manual en la vista previa y al guardar',()=>{
  const entry={key:'2026-10',year:2026,month:10,assets:{},emp_ben_mes:'5204.3',emp_caja:'95389.47'};
  const p={entries:[entry],empresaSection:{enabled:true,per:4,participacion:49}};
  const els={
    fMonth:{value:'10'},fYear:{value:'2026'},formFields:{_activeState:{}},
    fi_emp_ben_mes:{value:'5204.3',dataset:{}},fi_emp_ben12:{value:'',dataset:{}},
    fi_emp_caja:{value:'95389.47',dataset:{}},formulaBox:{classList:{remove(){}},innerHTML:''},
    fi_note:{value:''},fi_deuda:{value:''}
  };
  let preview;
  const globals={prof:()=>p,document:{getElementById:id=>els[id]||null},
    calcEmpParts:e=>{preview=structuredClone(e);return {ben12:100,cajaTotal:200};},
    empPer:()=>4,empPart:()=>.49,fmt:v=>String(v),profileAssets:()=>[],activeAssetsOf:()=>[],isNewIncomeAsset:()=>false,
    originalCompanyBenefit:e=>Number(e?.emp_ben_mes),parseMoneyValue:money,save:()=>{},toast:()=>{},showTab:()=>{},MO:['','','','','','','','','','','Nov'],confirm:()=>true,
    editKey:'2026-10'};
  const ctx=context(between(pat,'function updateFP','function openEdit')+
    between(pat,'function submitForm','function delEntry'),globals);
  ctx.updateFP();
  assert.equal(preview._companyManual.benefitMonth,undefined);
  els.fi_emp_ben_mes.value='6000';els.fi_emp_ben_mes.dataset.companyEdited='1';
  els.fi_emp_caja.value='110000';els.fi_emp_caja.dataset.companyEdited='1';
  ctx.updateFP();
  assert.equal(preview._companyManual.benefitMonth,true);
  assert.equal(preview._companyManual.net,true);
  assert.equal(preview.emp_ben_mes,'6000');
  assert.equal(preview.emp_caja,'110000');
  ctx.submitForm();
  assert.equal(p.entries[0].emp_ben_mes,'6000');
  assert.equal(p.entries[0].emp_caja,'110000');
  assert.equal(p.entries[0]._companyManual.benefitMonth,true);
  assert.equal(p.entries[0]._companyManual.net,true);
});

test('editar con Empresa oculta conserva Empresa, aportaciones, activos archivados y campos desconocidos',()=>{
  const old={key:'2026-0',year:2026,month:0,assets:{a:'10',arch:'99'},_activeAssets:['a','arch'],emp_ben_mes:'1701.51',_loan95151Sep2024:true,emp_caja:'700',contributions:{a:500},unknown:{keep:true},note:'antes'};
  const p={entries:[structuredClone(old)],empresaSection:{enabled:false}};
  const els={fMonth:{value:'0'},fYear:{value:'2026'},formFields:{_activeState:{a:true}},fi_a:{value:'20'},fi_deuda:{value:'5'},fi_note:{value:'después'}};
  const ctx=context(between(pat,'function submitForm','function delEntry'),{
    prof:()=>p,document:{getElementById:id=>els[id]||null},editKey:'2026-0',
    profileAssets:()=>[{id:'a'},{id:'arch',archived:true}],activeAssetsOf:()=>[{id:'a'}],isDividendIncomeAsset:()=>false,isNewIncomeAsset:()=>false,
    parseMoneyValue:money,save:()=>{},toast:()=>{},showTab:()=>{},confirm:()=>true,MO:['Ene']
  });
  ctx.submitForm();ctx.editKey='2026-0';ctx.submitForm();
  const e=p.entries[0];
  assert.equal(e.assets.a,'20');assert.equal(e.assets.arch,'99');
  assert.deepEqual(Array.from(e._activeAssets),['a','arch']);
  assert.equal(e.emp_ben_mes,'1701.51');assert.equal(e.emp_caja,'700');
  assert.equal(e._loan95151Sep2024,true);
  assert.equal(e.contributions.a,500);assert.equal(e.unknown.keep,true);
  assert.equal(e.note,'después');
});

test('Dividendos Full Training sigue activo con IB archivada y el dividendo antiguo se trata como distribución',()=>{
  const p={sections:[
    {id:'s_brokers',title:'Carteras',assets:[{id:'ib',name:'IB Dividendos',archived:true}]},
    {id:'s_ing',title:'Ingresos',assets:[
      {id:'ing',name:'Ingresos mensuales'},{id:'div',name:'Dividendos ',archived:true,color:'#ff0'},
      {id:'income_salary_v1',name:'Salarios',color:'#facc15'},
      {id:'income_ft_dividends_v1',name:'Dividendos Full Training',color:'#f472b6'},
      {id:'income_investments_v1',name:'Distribuciones de inversiones',color:'#34d399'}]}
  ],entries:[{key:'2026-9',year:2026,month:9,assets:{div:'90'},_activeAssets:['ing']}],empresaSection:{enabled:false}};
  const container={children:[],innerHTML:'',appendChild(node){this.children.push(node);}};
  const fields={fMonth:{value:'10'},fYear:{value:'2026'},formFields:container,
    fi_income_ft_dividends_v1:{value:'150'},fi_income_salary_v1:{value:''},fi_income_investments_v1:{value:''}};
  const document={getElementById:id=>fields[id]||null,createElement:tag=>({tag,children:[],style:{},innerHTML:'',appendChild(node){this.children.push(node);}})};
  const src=between(pat,'function profileAssets','// ── Patrimonio (excluye ingresos')+
    between(pat,'function calcPat','function parseMoneyValue')+
    between(pat,'function renderFormFields','function updateFP')+
    between(pat,'function submitForm','function delEntry');
  const ctx=context(src,{prof:()=>p,document,getPreviousEntryForForm:()=>p.entries[0],
    parseMoneyValue:money,esc:v=>String(v),MO:['','','','','','','','','','','Nov'],
    editKey:null,save:()=>{},toast:()=>{},showTab:()=>{},confirm:()=>true});
  assert.equal(ctx.isDividendIncomeAsset(p,p.sections[0].assets[0]),false);
  assert.equal(ctx.isDividendIncomeAsset(p,p.sections[1].assets[1]),false);
  assert.equal(ctx.isDividendIncomeAsset(p,p.sections[1].assets[3]),true);
  ctx.renderFormFields();
  const rendered=container.children.flatMap(w=>w.children||[]).flatMap(g=>g.children||[]).map(c=>c.innerHTML).join(' ');
  assert.match(rendered,/id="fi_income_ft_dividends_v1"[^>]*value=""/);
  assert.doesNotMatch(rendered,/id="fi_div"|id="fi_ing"|anterior sin clasificar/i);
  assert.doesNotMatch(rendered,/id="fi_ib"/);
  assert.equal(container._activeState.income_ft_dividends_v1,true);
  ctx.submitForm();
  const saved=p.entries.at(-1);
  assert.equal(saved.assets.income_ft_dividends_v1,'150');
  assert.equal(saved._activeAssets.includes('income_ft_dividends_v1'),true);
  assert.equal(saved._activeAssets.includes('ib'),false);
  assert.equal(ctx.ingValue(saved,p),150);
  assert.equal(ctx.incomeAssetValue(p.entries[0],p,p.sections[1].assets[4]),90);
  assert.equal(ctx.incomeAssetValue(p.entries[0],p,p.sections[1].assets[3]),0);
  assert.equal(ctx.calcPat(saved,p),0);
  ctx.renderFormFields(p.entries[0]);
  const oldMonthFields=container.children.flatMap(w=>w.children||[]).flatMap(g=>g.children||[]).map(c=>c.innerHTML).join(' ');
  assert.match(oldMonthFields,/id="fi_income_investments_v1"[^>]*value="90"/);
  fields.fMonth.value='9';fields.fi_income_ft_dividends_v1.value='';fields.fi_income_investments_v1.value='90';
  ctx.editKey='2026-9';ctx.submitForm();
  assert.equal(p.entries[0].assets.income_investments_v1,'90');
  assert.equal(Object.hasOwn(p.entries[0].assets,'div'),false);
  assert.equal(ctx.ingValue(p.entries[0],p),90);
});

test('la proyección acepta 0 % y parte del último cierre, no del año actual',()=>{
  const kpis={innerHTML:''},table={innerHTML:''};
  const els={projKpis:kpis,projTable:table,proj_rate:{value:'0'},proj_extra:{value:'0'},proj_horizon:{value:'1'}};
  const entry={year:2025,month:9};
  const ctx=context(between(pat,'function renderProjections','function renderAjustes'),{
    prof:()=>({objectives:[]}),completeEntries:()=>[entry],calcPat:()=>100000,
    document:{getElementById:id=>els[id]||null},fmt:v=>`${v} €`,fPct:v=>`${v}%`,
    MO:['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'],
    dChart:()=>{},charts:{},Date:class extends Date{constructor(...args){super(...(args.length?args:['2026-11-20T00:00:00Z']));}}
  });
  ctx.renderProjections();
  assert.match(kpis.innerHTML,/0%\/año/);
  assert.match(table.innerHTML,/Oct 2026/);
  assert.match(table.innerHTML,/100000 €/);
  assert.doesNotMatch(table.innerHTML,/2027/);
});

test('un traspaso a una cartera nueva no crea una caída ficticia en el total de carteras',()=>{
  const assets=[{id:'vieja',archived:true},{id:'nueva'}];
  const ctx=context(between(pat,'function portfolioTotalAt','function ingValue'),{
    entryActiveAssets:e=>assets.filter(a=>e._activeAssets.includes(a.id)),
    isPortfolioAsset:()=>true,parseMoneyValue:money
  });
  const before={_activeAssets:['vieja'],assets:{vieja:'100'}};
  const after={_activeAssets:['nueva'],assets:{nueva:'100'}};
  assert.equal(ctx.portfolioTotalAt(before,{}),100);
  assert.equal(ctx.portfolioTotalAt(after,{}),100);
});

test('la variación principal usa patrimonio completo y conserva la vista de carteras',()=>{
  const source=between(pat,'function profileAssets','function parseMoneyValue')+
    between(pat,'let portfolioChartPrimary','function investmentAssetsForDashboard');
  const ctx=context(source,{parseMoneyValue:money,calcEmp:()=>1000});
  const p={sections:[
    {id:'s_carteras',title:'Carteras',assets:[{id:'ib',name:'IB Dividendos'},{id:'crypto',name:'Cripto'}]},
    {id:'s_banco',title:'Cuentas',assets:[{id:'bank',name:'Cuenta Bancaria'}]},
    {id:'s_ing',title:'Ingresos',assets:[{id:'income',name:'Ingresos mensuales'}]}
  ],empresaSection:{enabled:false}};
  const oct={assets:{ib:'',crypto:'11664',bank:'59600',income:'2254'},_activeAssets:['crypto','bank','income']};
  const nov={assets:{ib:'40126.44',crypto:'13102',bank:'28403',income:'2854'},
    contributions:{ib:40000},_activeAssets:['ib','crypto','bank','income']};
  const jan={assets:{ib:'57258.02',crypto:'18056',bank:'60108.87'},deuda:12763.2,
    _activeAssets:['ib','crypto','bank']};
  const feb={assets:{ib:'104587.87',crypto:'16196',bank:'9090.47'},deuda:11965.5,
    contributions:{ib:47440.5},_activeAssets:['ib','crypto','bank']};
  const original=JSON.stringify([oct,nov,jan,feb]);
  assert.equal(ctx.calcPat(oct,p),71264);
  assert.equal(ctx.calcPat(nov,p),81631.44);
  assert.equal(ctx.observedMonthlyChange(ctx.calcPat(nov,p),ctx.calcPat(oct,p)),14.55);
  assert.equal(ctx.observedMonthlyChange(ctx.portfolioTotalAt(nov,p),ctx.portfolioTotalAt(oct,p)),356.35);
  assert.equal(ctx.observedMonthlyChange(ctx.calcPat(feb,p),ctx.calcPat(jan,p)),-3.87);
  assert.equal(ctx.observedMonthlyChange(ctx.portfolioTotalAt(feb,p),ctx.portfolioTotalAt(jan,p)),60.37);
  assert.equal(ctx.observedMonthlyChange(NaN,71264),null);
  assert.equal(ctx.observedMonthlyChange(81631.44,0),null);
  assert.equal(JSON.stringify([oct,nov,jan,feb]),original);
  assert.equal(vm.runInContext('portfolioChartPrimary',ctx),'__patrimonio');
  const financial={label:'Patrimonio total'},portfolios={label:'Total carteras'};
  assert.equal(ctx.selectPortfolioChartDatasets(portfolios,[],financial)[0],financial);
  vm.runInContext("portfolioChartPrimary='__total'",ctx);
  assert.equal(ctx.selectPortfolioChartDatasets(portfolios,[],financial)[0],portfolios);
  p.empresaSection.enabled=true;
  assert.equal(ctx.calcPat(nov,p),82631.44);
});

test('ingresos nuevos separan sueldo, dividendo de Full Training y distribución sin duplicar el banco',()=>{
  const source=between(pat,'function profileAssets','// ── Patrimonio (excluye ingresos')+
    between(pat,'function validCompanyCapitalEvent','function investmentAssetsForDashboard');
  const ctx=context(source,{parseMoneyValue:money,Date:class extends Date{constructor(...args){super(...(args.length?args:['2026-12-12T00:00:00Z']));}}});
  const p={sections:[{id:'s_ing',title:'Ingresos',assets:[
    {id:'old_income',name:'Ingresos mensuales',color:'#facc15'},
    {id:'old_dividend',name:'Dividendos',color:'#fbbf24',archived:true}
  ]}],entries:[
    {year:2026,month:9,assets:{old_income:'100',old_dividend:'25'}},
    {year:2026,month:10,assets:{income_ft_dividends_v1:'750'}}
  ],gastos:{meses:{
    '2026-10':{archivos:[{id:'a',tipo:'individual'}],transacciones:[
      {archivoId:'a',importe:2000,categoriaId:'cat_income_salary_v1',excluido:false},
      {archivoId:'a',importe:500,categoriaId:'cat_income_ft_dividends_v1',excluido:false},
      {archivoId:'a',importe:20,categoriaId:'cat_income_investments_v1',excluido:false},
      {archivoId:'a',importe:999,categoriaId:'cat_income_ft_dividends_v1',excluido:true}
    ]},
    '2026-11':{archivos:[{id:'b',tipo:'comun'}],transacciones:[
      {archivoId:'b',importe:1400,categoriaId:'cat_income_ft_dividends_v1',excluido:false}
    ]},
    '2026-12':{archivos:[{id:'c',tipo:'individual'}],transacciones:[
      {archivoId:'c',importe:3000,categoriaId:'cat_income_salary_v1',excluido:false}
    ]}
  }},companyCapital:{acquisition:{date:'2026-01-15',amount:10000},contributions:[
    {id:'c1',date:'2026-11-02',amount:2000}
  ]}};
  const originalEntries=JSON.stringify(p.entries),originalBank=JSON.stringify(p.gastos);
  ctx.ensureIncomeCategories(p);
  assert.deepEqual(p.sections[0].assets.slice(0,2).map(a=>a.id),['old_income','old_dividend']);
  assert.equal(ctx.incomeBankAmount(p,'2026-10','income_salary_v1'),2000);
  assert.equal(ctx.incomeBankAmount(p,'2026-10','income_ft_dividends_v1'),500);
  assert.equal(ctx.incomeBankAmount(p,'2026-10','income_investments_v1'),20);
  assert.equal(ctx.incomeBankAmount(p,'2026-11','income_ft_dividends_v1'),1400);
  assert.equal(ctx.ingValue(p.entries[0],p),625); // Salario 100 + distribución 25 + dividendo FT 500; banco no duplica los importes antiguos
  assert.equal(ctx.ingValue(p.entries[1],p),750); // manual sustituye banco 700
  assert.equal(ctx.companyDividendsThrough(p,'2026-11'),1250);
  const earlier={...p,gastos:{meses:{...p.gastos.meses,'2025-12':{transacciones:[
    {importe:100,categoriaId:'cat_income_ft_dividends_v1',excluido:false}
  ]}}}};
  assert.equal(ctx.companyDividendsThrough(earlier,'2026-11'),1250);
  assert.equal(ctx.companyDividendsThrough(earlier,'2025-12'),0);
  const incomeMonths=ctx.incomeMonthRecords(p,[]);
  assert.deepEqual(Array.from(incomeMonths,e=>`${e.year}-${String(e.month+1).padStart(2,'0')}`),['2026-10','2026-11','2026-12']);
  assert.equal(ctx.ingValue(incomeMonths[2],p),3000);
  assert.equal(ctx.companyCapitalAt(p,'2026-10'),10000);
  assert.equal(ctx.companyCapitalAt(p,'2026-11'),12000);
  const result=ctx.companyInvestmentResult(p,'2026-11',30000);
  assert.equal(result.result,19250);
  assert.equal(result.invested,12000);
  assert.equal(result.dividends,1250);
  assert.ok(Math.abs(result.pct-160.4166666667)<1e-8);
  assert.equal(ctx.validCompanyCapitalEvent({date:'2026-02-30',amount:100}),false);
  assert.equal(JSON.stringify(p.entries),originalEntries);
  assert.equal(JSON.stringify(p.gastos),originalBank);
});

test('la media móvil de 12 meses usa las categorías visibles y conserva meses anteriores al filtro',()=>{
  const src=between(pat,'const incomeChartHiddenIds','let portfolioChartCompare');
  const ctx=context(src,{incomeAssetValue:(entry,_profile,asset)=>entry.values[asset.id]||0,fmt:v=>`${v.toFixed(0)} €`});
  const salary={id:'salary'},dividends={id:'dividends'},assets=[salary,dividends];
  const entries=Array.from({length:13},(_,index)=>({year:2025+Math.floor(index/12),month:index%12,
    values:{salary:1000,dividends:index===11?1200:0}}));
  const chart={data:{datasets:[{},{},{}]},visible:[true,true,true],isDatasetVisible(index){return this.visible[index]}};
  ctx.refreshIncomeChartAverage(chart,entries,[entries[12]],assets,{});
  assert.equal(chart.data.datasets[2].data[0],1100);
  assert.match(chart.data.datasets[2].label,/1100 €/);
  chart.visible[0]=false;
  ctx.refreshIncomeChartAverage(chart,entries,[entries[12]],assets,{});
  assert.equal(chart.data.datasets[2].data[0],100);
  chart.visible[1]=false;
  ctx.refreshIncomeChartAverage(chart,entries,[entries[12]],assets,{});
  assert.equal(chart.data.datasets[2].data[0],null);
});

test('reimportar el mismo extracto no puede duplicar los abonos clasificados',()=>{
  const source=between(pat,'function bankImportFingerprint','// Parsea las filas');
  const ctx=context(source);
  const original=[{archivoId:'old',fecha:'2026-11-02',conceptoOrig:'DIV FULL TRAINING',importe:500},
    {archivoId:'old',fecha:'2026-11-03',conceptoOrig:'SUELDO',importe:2000}];
  const p={gastos:{meses:{'2026-11':{archivos:[{id:'old',nombre:'noviembre.xls'}],transacciones:original}}}};
  const repeated=original.map(tx=>({...tx,archivoId:'new'}));
  assert.equal(ctx.hasDuplicateBankImport(p,repeated,'noviembre.xls'),true);
  assert.equal(ctx.hasDuplicateBankImport(p,repeated,'otra-cuenta.xls'),false);
  assert.equal(ctx.hasDuplicateBankImport(p,[...repeated,{archivoId:'new',fecha:'2026-11-04',conceptoOrig:'ETF',importe:20}],'noviembre.xls'),false);
  assert.equal(p.gastos.meses['2026-11'].transacciones.length,2);
});

test('clasificar un abono bancario activa solo ese ingreso y conserva los demás movimientos',()=>{
  const source=between(pat,'const INCOME_CATEGORIES','function ingSection')+
    between(pat,'function incomeBankAmount','function ingValue')+
    between(pat,'function gastosInit','function gastoCuentaFactor')+
    between(pat,'function isTransferCategoria','function isInternalTransferConcept')+
    between(pat,'function updateGastoField','// ── Subida y parsing');
  const p={gastos:{categorias:[{id:'cat_otros',name:'Otros'}],reglas:{},presupuestos:{},meses:{
    '2026-11':{archivos:[{id:'a',tipo:'individual'}],transacciones:[
      {id:'income',archivoId:'a',fecha:'2026-11-01',conceptoOrig:'DIV FT',importe:500,categoriaId:'',excluido:true},
      {id:'expense',archivoId:'a',fecha:'2026-11-02',conceptoOrig:'COMPRA',importe:-30,categoriaId:'cat_otros',excluido:false}
    ]}
  }}};
  const ctx=context(source,{parseMoneyValue:money,prof:()=>p,
    document:{getElementById:()=>({value:'2026-11'})},save:()=>{},gastoRuleNorm:s=>s.toLowerCase()});
  ctx.gastosInit(p);
  assert.equal(p.gastos.categorias.filter(c=>c.kind==='income').length,3);
  ctx.updateGastoField('income','categoriaId','cat_income_ft_dividends_v1');
  assert.equal(p.gastos.meses['2026-11'].transacciones[0].excluido,false);
  assert.equal(ctx.incomeBankAmount(p,'2026-11','income_ft_dividends_v1'),500);
  assert.equal(p.gastos.meses['2026-11'].transacciones[1].importe,-30);
  assert.equal(p.gastos.meses['2026-11'].transacciones[1].categoriaId,'cat_otros');
});

test('el dashboard conserva las compras históricas sin mostrar el editor ni duplicar un mes sustituido',()=>{
  const source=between(pat,'const INCOME_CATEGORIES','// ── Patrimonio (excluye ingresos')+
    between(pat,'function validCompanyCapitalEvent','function investmentAssetsForDashboard');
  const panel={innerHTML:''};
  const p={sections:[{id:'s_ing',title:'Ingresos',assets:[]}],entries:[],empresaSection:{enabled:true},
    companyCapital:{acquisition:{date:'2024-05-01',amount:39087.30},contributions:[{id:'old',date:'2025-03-05',amount:2000}]}};
  const original=JSON.stringify(p.companyCapital);
  const ctx=context(source,{parseMoneyValue:money,companyMonthKey:e=>`${e.year}-${String(e.month+1).padStart(2,'0')}`,
    document:{getElementById:id=>id==='companyInvestmentPanel'?panel:null},
    calcEmp:()=>30000,exactEuro:v=>String(v),fPct:v=>String(v),
    MO:['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']});
  ctx.renderCompanyInvestmentPanel(p,[]);
  assert.doesNotMatch(panel.innerHTML,/Editar adquisición|Guardar compra|Aportaciones posteriores|Fecha de compra/);
  assert.equal(ctx.companyCapitalAt(p,'2025-03'),41087.30);
  p.entries.push({year:2025,month:2,emp_compra:2500});
  assert.equal(ctx.companyCapitalAt(p,'2025-03'),41587.30);
  p.entries.push({year:2024,month:4,emp_compra:39087.30});
  assert.equal(ctx.companyCapitalAt(p,'2025-03'),41587.30);
  assert.equal(JSON.stringify(p.companyCapital),original);
});

test('Compra mensual sustituye el dato anterior del mes sin alterar beneficio, caja ni deuda',()=>{
  const entry={key:'2024-4',year:2024,month:4,assets:{},emp_ben_mes:'5400',emp_caja:'18000',deuda:2500};
  const p={sections:[],entries:[structuredClone(entry)],empresaSection:{enabled:true,title:'Full Training',per:4,participacion:49},
    companyCapital:{acquisition:{date:'2024-05-01',amount:39087.30},contributions:[]}};
  const container={children:[],innerHTML:'',appendChild(node){this.children.push(node);}};
  const fields={fMonth:{value:'4'},fYear:{value:'2024'},formFields:container,fi_emp_compra:{value:'39087.30'}};
  const document={getElementById:id=>fields[id]||null,createElement:tag=>({tag,children:[],style:{},innerHTML:'',appendChild(node){this.children.push(node);}})};
  const src=between(pat,'function validCompanyCapitalEvent','function renderCompanyInvestmentPanel')+
    between(pat,'function renderFormFields','function updateFP')+between(pat,'function submitForm','function delEntry');
  let saves=0;
  const ctx=context(src,{prof:()=>p,document,profileAssets:()=>[],ingSection:()=>null,
    getPreviousEntryForForm:()=>null,isNewIncomeAsset:()=>false,isDividendIncomeAsset:()=>false,
    empPer:()=>4,empPart:()=>.49,originalCompanyBenefit:e=>Number(e?.emp_ben_mes),
    parseMoneyValue:money,companyMonthKey:e=>`${e.year}-${String(e.month+1).padStart(2,'0')}`,
    MO:['Ene','Feb','Mar','Abr','May','Jun'],editKey:'2024-4',
    setTimeout:()=>{},updateFP:()=>{},save:()=>{saves++},toast:()=>{},showTab:()=>{}});
  ctx.renderFormFields(p.entries[0]);
  assert.match(container.children.map(node=>node.innerHTML).join(' '),/Compra \(€\).*id="fi_emp_compra"[^>]*value="39087.3"/);
  ctx.submitForm();
  assert.equal(saves,1);
  assert.equal(Object.hasOwn(p.entries[0],'emp_compra'),false);
  fields.fi_emp_compra.value='40000';ctx.editKey='2024-4';ctx.submitForm();
  assert.equal(p.entries[0].emp_compra,40000);
  assert.equal(ctx.companyCapitalAt(p,'2024-05'),40000);
  assert.equal(p.companyCapital.acquisition.amount,39087.30);
  assert.equal(p.entries[0].emp_ben_mes,entry.emp_ben_mes);
  assert.equal(p.entries[0].emp_caja,entry.emp_caja);
  assert.equal(p.entries[0].deuda,entry.deuda);
  fields.fMonth.value='5';fields.fi_emp_compra.value='1000';ctx.editKey=null;ctx.submitForm();
  assert.equal(ctx.companyCapitalAt(p,'2024-06'),41000);
  ctx.editKey='2024-5';fields.fi_emp_compra.value='1000';ctx.submitForm();
  assert.equal(ctx.companyCapitalAt(p,'2024-06'),41000);
});

test('Patrimonio muestra el cambio anual observado aunque cambie la cartera activa',()=>{
  const entries=[
    {year:2024,month:11,assets:{anterior:100}},
    {year:2025,month:0,assets:{nueva:150}},
    {year:2025,month:11,assets:{nueva:200}}
  ];
  const p={entries,empresaSection:{enabled:false}};
  const selector={value:'__total',innerHTML:''},table={innerHTML:''};
  const ctx=context(between(pat,'function renderAssetYearComparison','function resetForm'),{
    prof:()=>p,completeEntries:()=>entries,showArchivedHistory:()=>false,
    dashboardAssetsOf:()=>[{id:'nueva',name:'Nueva',color:'#60a5fa'}],isPortfolioAsset:()=>true,
    assetLabel:a=>a.name,esc:v=>v,document:{getElementById:id=>({assetYearSelector:selector,assetYearTable:table})[id]},
    parseMoneyValue:money,calcPat:e=>Object.values(e.assets).reduce((sum,v)=>sum+v,0),
    fmt:v=>`${v} €`,fPct:v=>`${v}%`,Date:class extends Date{constructor(...args){super(...(args.length?args:['2026-11-22T00:00:00Z']));}}
  });
  ctx.renderAssetYearComparison();
  assert.match(table.innerHTML,/2025/);
  assert.match(table.innerHTML,/100 €/);
  assert.match(table.innerHTML,/100%/);
});

test('se recupera el análisis de gastos sin reintroducir aportaciones ni textos de provisional',()=>{
  for(const id of ['dashGastosKpis','dashGastosRange','cGastosLines','cGastosCats'])assert.match(pat,new RegExp(`id="${id}"`));
  assert.match(between(pat,'function renderCharts(p)','function renderInteranual'),/renderDashGastosCharts\(\)/);
  assert.doesNotMatch(pat,/Aportaciones \/ Retiros \(opcional\)|Alcance distinto \/ pendiente|Valoración mi parte\$\{parts\?\.provisional/);
});

test('el mes abierto y el mes sin carteras personales no simulan un cierre patrimonial',()=>{
  const DateAtNovember=class extends Date{constructor(...args){super(...(args.length?args:['2026-11-20T00:00:00Z']));}};
  const ctx=context(between(pat,'function isEntryComplete','function showScreen'),{
    Date:DateAtNovember,entryActiveAssets:()=>[{id:'cartera'}],isIncomeAsset:()=>false,
    parseMoneyValue:money,calcEmp:()=>121280
  });
  const profile={empresaSection:{enabled:true},entries:[
    {year:2026,month:9,assets:{cartera:150000}},
    {year:2026,month:10,assets:{},emp_caja:95000}
  ]};
  assert.equal(ctx.isEntryComplete(profile.entries[1],profile),false);
  assert.deepEqual(Array.from(ctx.completeEntries(profile),e=>e.month),[9]);
  profile.entries[1].assets.cartera=151000;
  assert.equal(ctx.isEntryComplete(profile.entries[1],profile),true);
  assert.deepEqual(Array.from(ctx.completeEntries(profile),e=>e.month),[9]);
});
