import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../../full_training.html',import.meta.url),'utf8');
function slice(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,`Falta ${start}`);return html.slice(a,b);}
function scope(source,globals={}){const ctx=vm.createContext({console,structuredClone,...globals});vm.runInContext(source,ctx);return ctx;}
const getters=slice('function isLegacyExtraCondition','// ── Punto Muerto');
const calculator=slice('function _ftCalcCondicion','// Resum compacte');
const monthKey=(year,month)=>`${year}-${String(month).padStart(2,'0')}`;
const famis={id:'famis',name:'Famis',color:'#fff',active:true,conditions:[
  {date:'2026-02-21',fijo:0,pct:40},
  {date:'2026-03-03',fijo:0,pct:40,extras:0},
  {date:'2026-03-03',fijo:0,pct:40,extras:-1000},
  {date:'2026-03-03',fijo:0,pct:40,extras:0},
  {date:'2026-12-01',fijo:0,pct:40,extras:100,extraNote:'bonus'},
  {date:'2027-01-01',effectiveMonth:'2027-01',fijo:0,pct:45},
  {date:'2027-01-15',effectiveMonth:'2027-02',fijo:0,pct:50}
]};
const gerard={id:'gerard',name:'Gerard',color:'#fff',active:true,conditions:[
  {date:'2026-02-23',fijo:0,pct:40},
  {date:'2026-11-01',fijo:0,pct:40,extras:-20,extraNote:'ajuste'},
  {date:'2027-01-01',effectiveMonth:'2027-01',fijo:100,pct:20,modo:'fijoMasPct'}
]};

test('Famis y Gerard heredan el cambio desde su mensualidad y los extras antiguos no lo tapan',()=>{
  const db={months:{}};
  const ctx=scope(getters+calculator,{db,monthKey});
  assert.equal(ctx.conditionEffectiveMonth('2027-01-01'),'2027-01');
  assert.equal(ctx.conditionEffectiveMonth('2027-01-15'),'2027-02');
  assert.equal(ctx.getCondForMonth(famis,'2026-12').pct,40);
  assert.equal(ctx.getCondForMonth(famis,'2026-12').extras,100);
  assert.equal(ctx.displayConditionForMonth(famis,'2026-12').date,'2026-02-21');
  assert.equal(ctx.getCondForMonth(famis,'2027-01').pct,45);
  assert.equal(ctx.getCondForMonth(famis,'2027-02').pct,50);
  assert.equal(ctx.getCondForMonth(famis,'2027-03').pct,50);
  assert.equal(ctx.getCondAt(gerard,'2026-12').pct,40);
  assert.equal(ctx.getCondAt(gerard,'2027-01').pct,20);
  assert.equal(ctx._ftCalcCondicion(ctx.getCondAt(gerard,'2027-01'),1000).total,300);
  assert.equal(famis.conditions.length,7);
  assert.equal(gerard.conditions.length,3);
});

test('dos condiciones del mismo mes eligen la última aplicable y la futura no se adelanta',()=>{
  const member={id:'x',conditions:[
    {date:'2027-01-01',effectiveMonth:'2027-01',pct:45},
    {date:'2027-01-20',effectiveMonth:'2027-02',pct:50},
    {date:'2027-01-25',effectiveMonth:'2027-02',pct:55}
  ]};
  const ctx=scope(getters,{db:{months:{}},monthKey});
  assert.equal(ctx.getCondForMonth(member,'2026-12').pct,0);
  assert.equal(ctx.getCondForMonth(member,'2027-01').pct,45);
  assert.equal(ctx.getCondForMonth(member,'2027-02').pct,55);
});

test('las mensualidades antiguas conservan su cálculo y los extras no se arrastran al futuro',()=>{
  const member={id:'marc',conditions:[
    {date:'2026-06-15',fijo:1000,pct:27},
    {date:'2026-06-16',fijo:0,pct:27,modo:'tramos',tramos:[{hasta:1000,pct:100},{hasta:null,pct:27}]},
    {date:'2026-07-01',fijo:0,pct:27,modo:'tramos',tramos:[{hasta:1000,pct:100},{hasta:null,pct:27}],extras:-39.65},
    {date:'2026-11-01',fijo:0,pct:27,modo:'tramos',tramos:[{hasta:1000,pct:100},{hasta:null,pct:27}],extras:100}
  ]};
  const db={months:{'2026-06':{entries:[]},'2026-07':{entries:[]},'2026-08':{entries:[]},'2026-11':{entries:[]}}};
  const ctx=scope(getters+calculator,{db,monthKey});
  assert.equal(ctx._ftCalcCondicion(ctx.getCondForMonth(member,'2026-06'),4050.25).total,2093.5675);
  assert.equal(ctx.getCondForMonth(member,'2026-07').extras,-39.65);
  assert.equal(ctx.getCondForMonth(member,'2026-08').extras,-39.65);
  assert.equal(ctx.getCondForMonth(member,'2026-11').extras,100);
  assert.equal(ctx.getCondForMonth(member,'2026-12').extras,0);
});

test('los intentos de Famis al 50 % prevalecen sobre los extras antiguos del 40 %',()=>{
  const member={id:'famis',conditions:[
    {date:'2026-02-21',fijo:0,pct:40},
    {date:'2026-03-03',fijo:0,pct:40,extras:0},
    {date:'2026-12-01',fijo:0,pct:40,extras:92.14},
    {date:'2026-12-13',fijo:0,pct:50,modo:'fijoMasPct'},
    {date:'2026-12-13',fijo:0,pct:50,modo:'fijoMasPct'},
    {date:'2027-01-01',fijo:0,pct:40,extras:50.35},
    {date:'2027-01-01',fijo:0,pct:50,modo:'fijoMasPct'}
  ]};
  const db={months:{'2026-11':{entries:[]},'2026-12':{entries:[]},'2027-01':{entries:[]}}};
  const ctx=scope(getters+calculator,{db,monthKey});
  assert.equal(ctx.getCondForMonth(member,'2026-11').pct,40);
  assert.equal(ctx.getCondForMonth(member,'2026-12').pct,50);
  assert.equal(ctx.getCondForMonth(member,'2027-01').pct,50);
  assert.equal(ctx.getCondForMonth(member,'2027-02').pct,50);
  assert.equal(Math.round(ctx._ftCalcCondicion(ctx.getCondForMonth(member,'2026-12'),6053.5).total*100),311889);
  assert.equal(Math.round(ctx._ftCalcCondicion(ctx.getCondForMonth(member,'2027-01'),5145).total*100),262285);
  assert.equal(ctx.conditionTimeline(member).length,3);
  assert.equal(member.conditions.length,7);
});

test('un extra nuevo no añade condiciones y conserva los apuntes antiguos',()=>{
  const db={team:[structuredClone(famis)],months:{'2027-01':{entries:[],gastos:[]}}};
  const original=JSON.stringify(db.team[0].conditions);
  let saves=0,refreshes=0;
  const ctx=scope(getters+slice('function saveMonthlyExtra','function markAllRemesaAsPaid'),{
    db,monthKey,ensureMonth:key=>{db.months[key]??={entries:[],gastos:[]}},save:()=>{saves++},toast:()=>{},
    curKey:()=> '2027-01',document:{getElementById:()=>({})},renderPayTableGeneric:()=>{refreshes++}
  });
  ctx.saveMonthlyExtra('2027-01','famis','100','bonus puntual');
  assert.equal(db.months['2027-01'].teamExtras.famis.amount,100);
  assert.equal(ctx.getCondForMonth(db.team[0],'2027-01').pct,45);
  assert.equal(ctx.getCondForMonth(db.team[0],'2027-01').extras,100);
  assert.equal(JSON.stringify(db.team[0].conditions),original);
  assert.equal(saves,1);
  assert.equal(refreshes,1);
});

test('guardar en la misma fecha corrige sin duplicar y advierte sobre remesas anteriores',()=>{
  const member={id:'famis',conditions:[{date:'2026-12-01',pct:40,fijo:0}]};
  const entries=[{id:'linea',trainerId:'famis',price:1000,paid:'pagado'}];
  const db={team:[member],months:{'2026-12':{entries,gastos:[{id:'pago',amount:400,cat:'personal'}]}}};
  const before=JSON.stringify(db.months);
  const fields={cond_modo:{value:'fijoMasPct'},cond_fijo:{value:'0'},cond_pct:{value:'45'},
    cond_month:{value:'2027-01'},condErr:{textContent:''}};
  let saves=0,confirmations=0,allow=false;
  const ctx=scope(getters+slice('function upsertPermanentCondition','// ─── Helper centralitzat'),{
    db,monthKey,nowD:new Date('2026-12-13T12:00:00Z'),condMemberId:'famis',condEditIndex:null,
    document:{getElementById:id=>fields[id]||null},_condCollectTramos:()=>[],
    confirm:()=>{confirmations++;return allow},save:()=>{saves++},closeModal:()=>{},openFicha:()=>{},toast:()=>{}
  });
  ctx.saveCondition();
  assert.equal(confirmations,0);
  assert.equal(member.conditions.length,2);
  assert.equal(ctx.getCondForMonth(member,'2026-12').pct,40);
  assert.equal(ctx.getCondForMonth(member,'2027-01').pct,45);
  fields.cond_pct.value='50';ctx.saveCondition();
  assert.equal(member.conditions.length,2);
  assert.equal(ctx.getCondForMonth(member,'2027-01').pct,50);
  fields.cond_month.value='2026-12';fields.cond_pct.value='42';
  ctx.saveCondition();
  assert.equal(confirmations,1);
  assert.equal(ctx.getCondForMonth(member,'2026-12').pct,40);
  allow=true;ctx.saveCondition();
  assert.equal(ctx.getCondForMonth(member,'2026-12').pct,42);
  assert.equal(JSON.stringify(db.months),before);
  assert.equal(saves,3);
});

test('elegir diciembre aplica el porcentaje en diciembre y enero sin alterar extras ni pagos',()=>{
  const member={id:'famis',conditions:[
    {date:'2026-02-21',fijo:0,pct:40},
    {date:'2026-12-01',fijo:0,pct:40,extras:92.14},
    {date:'2027-01-01',fijo:0,pct:40,extras:50.35}
  ]};
  const db={team:[member],months:{
    '2026-12':{entries:[{id:'dic',trainerId:'famis',price:1000,paid:'pagado'}]},
    '2027-01':{entries:[{id:'ene',trainerId:'famis',price:1000,paid:'pendiente'}]}
  }};
  const originalMonths=JSON.stringify(db.months),originalLegacy=JSON.stringify(member.conditions);
  const fields={cond_modo:{value:'fijoMasPct'},cond_fijo:{value:'0'},cond_pct:{value:'50'},
    cond_month:{value:'2026-12'},condErr:{textContent:''}};
  let saves=0,warnings=0;
  const ctx=scope(getters+slice('function upsertPermanentCondition','// ─── Helper centralitzat'),{
    db,monthKey,condMemberId:'famis',condEditIndex:null,
    document:{getElementById:id=>fields[id]||null},_condCollectTramos:()=>[],
    confirm:()=>{warnings++;return true},save:()=>{saves++},closeModal:()=>{},openFicha:()=>{},toast:()=>{}
  });
  ctx.saveCondition();
  assert.equal(ctx.getCondForMonth(member,'2026-12').pct,50);
  assert.equal(ctx.getCondForMonth(member,'2027-01').pct,50);
  assert.equal(ctx.getCondForMonth(member,'2026-12').extras,92.14);
  assert.equal(ctx.getCondForMonth(member,'2027-01').extras,50.35);
  assert.equal(member.conditions.length,4);
  fields.cond_pct.value='55';ctx.saveCondition();
  assert.equal(member.conditions.length,4);
  assert.equal(ctx.getCondForMonth(member,'2027-01').pct,55);
  assert.equal(JSON.stringify(member.conditions.slice(0,3)),originalLegacy);
  assert.equal(JSON.stringify(db.months),originalMonths);
  assert.equal(warnings,2);
  assert.equal(saves,2);
});

test('Remesas, ficha y Mi Panel muestran el mismo total con el extra del mes',()=>{
  const member={id:'famis',name:'Famis',color:'#fff',active:true,roles:['entrenador'],conditions:[
    {date:'2027-01-01',effectiveMonth:'2027-01',fijo:0,pct:45}
  ]};
  const entries=[{id:'e',trainerId:'famis',clientId:'c',serviceId:'s',price:1000,paid:'pendiente'}];
  const db={team:[member],clients:[{id:'c',name:'Cliente'}],services:[{id:'s',name:'Servicio'}],months:{
    '2027-01':{entries,teamExtras:{famis:{amount:100,note:'bonus'}},gastos:[]}
  }};
  const elements={remPayTable:{innerHTML:''},fichaModalTitle:{textContent:''},fichaContent:{innerHTML:''},
    fichaModal:{classList:{remove(){}}},adminPanel:{style:{}},miPanelContent:{innerHTML:''}};
  const src=getters+calculator+slice('function renderPayTableGeneric','function renderServiceBreak')+
    slice('function openFicha','// RECONCILE — smart bank matching')+
    slice('function renderMiPanel','function uploadWorkerFile');
  const ctx=scope(src,{db,monthKey,nowD:new Date('2027-01-15T12:00:00Z'),currentUser:{memberId:'famis'},
    document:{getElementById:id=>elements[id]||null},fmt:v=>`${v} €`,esc:v=>String(v),
    roleLabels:()=>'',getRoles:()=>['entrenador'],ALL_ROLES:[{v:'entrenador',l:'Entrenador'}],
    MES:['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'],
    _ftCondValStr:()=>'',_ftTramosShort:()=>'',setTimeout:()=>{}});
  ctx.renderPayTableGeneric('remPayTable',entries,'2027-01',[member]);
  ctx.openFicha('famis');
  ctx.renderMiPanel();
  assert.match(elements.remPayTable.innerHTML,/550 €/);
  assert.match(elements.fichaContent.innerHTML,/550 €/);
  assert.match(elements.miPanelContent.innerHTML,/550 €/);
  assert.equal(entries[0].price,1000);
  assert.equal(entries[0].paid,'pendiente');
});
