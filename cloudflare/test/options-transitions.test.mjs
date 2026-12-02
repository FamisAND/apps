import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../../options.html',import.meta.url),'utf8');
function section(from,to){
  const start=html.indexOf(from),end=html.indexOf(to,start);
  assert.ok(start>=0&&end>start,from+' exists');
  return html.slice(start,end);
}

test('a stale roll percentage cannot inflate the displayed ROI',()=>{
  const source=section('function computeEntry(e){','// ── HELPER: Profit Factor');
  const computeEntry=new Function('optionDTE','calendarDaysBetween','_entryIsLong',source+';return computeEntry;')(
    ()=>30,()=>10,()=>false);
  const entry={contracts:1,maxRisk:1000,totalNetoOvr:1,profitOpOvr:1000,
    apertura:'2026-11-01',exp:'2026-12-01',cierre:'2026-11-11'};
  assert.equal(computeEntry(entry).profitOp*100,10);
  assert.equal(entry.profitOpOvr,1000,'the stored history is untouched');
});

test('partial rolls count as one completed Jade Lizard idea in strategy statistics',()=>{
  const source=section('function completedStrategyCycles(){','// ── HELPER: Profit Factor');
  const history=[
    {idOp:'187',activo:'NG',strat:'NP',originalStrat:'JL',cierre:'2026-12-01',totalNeto:1.9368,isPartialClose:true},
    {idOp:'187',activo:'NG',strat:'NP',originalStrat:'JL',cierre:'2026-12-05',totalNeto:2.7384,isPartialClose:true},
    {idOp:'187',activo:'NG',strat:'JL',cierre:'2026-12-10',totalNeto:8.5136,maxRisk:1500}
  ];
  const env={HIST:history,ACTIVAS:[{idOp:'187',activo:'NG'}],computeEntry:e=>e};
  const cycles=new Function('env',`with(env){${source};return completedStrategyCycles;}`)(env);
  assert.equal(cycles().length,0,'an open cycle is not a completed trade idea');
  env.ACTIVAS=[];
  const [row]=cycles();
  assert.equal(row.strat,'JL');assert.equal(row._legs,3);
  assert.ok(Math.abs(row.totalNeto-13.1888)<1e-8);
  assert.ok(Math.abs(row.profitOp*100-87.9253333333)<1e-8);
  assert.deepEqual(history.map(e=>e.totalNeto),[1.9368,2.7384,8.5136]);
});

function closeFixture(rejectDraft=false,customPosition={},previous=[],customFields={}){
  const position={activo:'NG',idOp:'187',strat:'JL',contracts:1,
    apertura:'2026-11-27',exp:'2026-12-28',maxRisk:1500,pCredito:0.067,comi:15.8,entryDirection:'credit',...customPosition};
  const fields={acm_pcierre:'0.05',acm_comi_close:'3',acm_cierre:'2026-12-01',
    acm_pneto:'',acm_totalneto:'',acm_tp:'',acm_nota:'',...customFields};
  const drafts=[],values=new Map([['options',{ot_hist:previous,ot_activas:[position],ot_cfg:{theme:'dark'}}]]);
  const records={values,async setDraft(namespace,value){
    if(rejectDraft)throw new Error('guardado pendiente');
    drafts.push(structuredClone(value));values.set(namespace,structuredClone(value));
  }};
  const notices=[];
  const env={HIST:previous,ACTIVAS:[position],_actCloseIdx:0,
    console:{error(){},warn(){}},
    window:{FTRecords:records,FTSession:{dataMode:'records'}},FTRecords:records,
    GitHubSync:{async flush(){}},
    document:{getElementById:id=>({value:fields[id]??''})},
    _entryIsLong:()=>false,premiumStoredToPoints:n=>Number(n||0)*100,
    premiumActiveToHistStorage:n=>n,premiumPointsToHistStorage:n=>n/100,
    profitPctToOverrideStorage:n=>n,optionDTE:()=>31,calendarDaysBetween:()=>4,
    localISODate:()=> '2026-12-01',_invalidateHistCache:()=>{},
    histSave:()=>{throw new Error('separate history save');},
    activasSave:()=>{throw new Error('separate position save');},
    closeActCloseModal:()=>{},renderActivas:()=>{},renderDash:()=>{},
    toast:(message,tone)=>notices.push({message,tone})};
  const source=section('async function savePositionTransition(', 'function histLoad(){')
    +section('let _closeSubmitting=false;', 'function deleteActPosition(');
  const confirmClosePosition=new Function('env',`with(env){${source};return confirmClosePosition;}`)(env);
  return {env,confirmClosePosition,drafts,notices,position};
}

test('closing a position checkpoints history and open positions together with exact fees',async()=>{
  const f=closeFixture();
  await f.confirmClosePosition();
  assert.equal(f.drafts.length,1);
  assert.equal(f.drafts[0].ot_hist[0].totalNetoOvr,6.462);
  assert.equal(f.drafts[0].ot_hist[0].comiOpen,15.8);
  assert.equal(f.drafts[0].ot_hist[0].comiClose,3);
  assert.equal(f.drafts[0].ot_hist[0].pCredito,0.067);
  assert.equal(f.drafts[0].ot_activas.length,0);
  assert.deepEqual(f.drafts[0].ot_cfg,{theme:'dark'});
});

test('full close after two partial rolls preserves the ID and all realized rows',async()=>{
  const previous=[
    {id:2,idOp:'187',activo:'NG',strat:'NP',originalStrat:'JL',isPartialClose:true,totalNetoOvr:2.7384,cierre:'2026-12-05'},
    {id:1,idOp:'187',activo:'NG',strat:'NP',originalStrat:'JL',isPartialClose:true,totalNetoOvr:1.9368,cierre:'2026-12-01'}
  ];
  const f=closeFixture(false,{pCredito:0.087,comi:15.64,originalStrat:'JL'},previous,
    {acm_pcierre:'0',acm_comi_close:'3',acm_cierre:'2026-12-10'});
  await f.confirmClosePosition();
  const draft=f.drafts[0];
  assert.equal(draft.ot_hist.length,3);assert.equal(draft.ot_activas.length,0);
  assert.equal(draft.ot_hist[0].idOp,'187');assert.equal(draft.ot_hist[0].strat,'JL');
  assert.equal(draft.ot_hist[0].originalStrat,'JL');assert.equal(draft.ot_hist[0].totalNetoOvr,8.5136);
  assert.deepEqual(draft.ot_hist.slice(1),previous);
});

test('a rejected close leaves the position and history unchanged',async()=>{
  const f=closeFixture(true);
  await f.confirmClosePosition();
  assert.equal(f.drafts.length,0);
  assert.equal(f.env.HIST.length,0);
  assert.deepEqual(f.env.ACTIVAS,[f.position]);
  assert.equal(f.notices.at(-1).tone,'red');
});

test('closing every leg removes the open position in the same checkpoint',async()=>{
  const position={activo:'SPX',idOp:'182',strat:'PCS',contracts:1,
    apertura:'2026-11-01',exp:'2026-12-15',maxRisk:2500,pCredito:0.03,comi:2,
    legs:[{kind:'short_put',prima:4,comi:1},{kind:'long_put',prima:1,comi:1}]};
  const closed=[
    {idx:0,kind:'short_put',prima_open:4,prima_close:0.2,comi_open:1,isShort:true},
    {idx:1,kind:'long_put',prima_open:1,prima_close:0.1,comi_open:1,isShort:false}
  ];
  const fields={alcm_fecha_leg:'2026-12-01',alcm_comi_leg:'1',alcm_nota:'',alcm_newstrat:'PCS'};
  const drafts=[],values=new Map([['options',{ot_hist:[],ot_activas:[position]}]]);
  const records={values,async setDraft(_namespace,value){drafts.push(structuredClone(value));values.set('options',value);}};
  const env={HIST:[],ACTIVAS:[position],_actLegCloseIdx:0,_alcmHasLegs:true,
    window:{FTRecords:records,FTSession:{dataMode:'records'}},FTRecords:records,
    GitHubSync:{async flush(){}},document:{getElementById:id=>({value:fields[id]??''})},
    _alcmReadSelectedLegs:()=>closed,_detectStratFromLegs:()=> 'PCS',_stratPretty:s=>s,
    LEG_KIND_LABEL:{},LEG_KIND_TO_CODE:{},optionDTE:()=>44,calendarDaysBetween:()=>30,
    localISODate:()=> '2026-12-01',legCloseOpeningCommission:()=>2,
    _invalidateHistCache:()=>{},histSave:()=>{},activasSave:()=>{},
    closeActLegCloseModal:()=>{},renderActivas:()=>{},renderDash:()=>{},toast:()=>{},alert:()=>{}};
  const source=section('async function savePositionTransition(', 'function histLoad(){')
    +section('let _legCloseSubmitting=false;', '// Compat: el legacy llama a confirmCloseLeg');
  const confirmCloseLegs=new Function('env',`with(env){${source};return confirmCloseLegs;}`)(env);
  await confirmCloseLegs();
  assert.equal(drafts.length,1);
  assert.equal(drafts[0].ot_hist[0].totalNetoOvr,2.87);
  assert.equal(drafts[0].ot_hist[0].comiOpen,2);
  assert.equal(drafts[0].ot_hist[0].isPartialClose,false);
  assert.equal(drafts[0].ot_activas.length,0);
  assert.equal(position.legs.length,2,'the original object is not mutated');
});
