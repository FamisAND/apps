import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../../options.html',import.meta.url),'utf8');
const start=html.indexOf('async function confirmRoll(){');
const end=html.indexOf('\n(function init()',start);
assert.ok(start>0&&end>start,'roll handler exists');
const helperStart=html.indexOf('function rollOpeningCommission(');
const helperEnd=html.indexOf('function rollCalc(){',helperStart);
assert.ok(helperStart>0&&helperEnd>helperStart,'roll accounting exists');
const source=html.slice(helperStart,helperEnd)+html.slice(start,end);

function fixture({rejectDraft=false,rejectFlush=false,pata='todo'}={}){
  const position={activo:'NG',idOp:'187',strat:'JL',contracts:1,apertura:'2026-11-27',exp:'2026-12-28',maxRisk:1500,pCredito:0.067,comi:15.8};
  const fields={roll_pcl:'0.05',roll_comi_close:'3',roll_comi_open:'3',roll_newexp:'2027-01-15',roll_newstrike:'3.0-2.8',roll_nota:'Roll probado',roll_strat:'JL',roll_delta:'',roll_iv:'',roll_ivr:'',roll_cierre:'2026-12-01',roll_add_contracts:'0',roll_newcred:'0.08'};
  const notices=[],events=[],values=new Map([['options',{ot_hist:[],ot_activas:[position],ot_snaps:[],ot_cfg:{view:'existing'}}]]);
  const records={values,async setDraft(namespace,value){events.push(['draft',namespace,structuredClone(value)]);if(rejectDraft)throw new Error('Guardado pendiente');values.set(namespace,structuredClone(value));}};
  const env={HIST:[],ACTIVAS:[position],_rollIdx:0,_rollSubmitting:false,
    window:{FTRecords:records,FTSession:{dataMode:'records'}},FTRecords:records,
    GitHubSync:{async flush(){events.push(['flush']);if(rejectFlush)throw new Error('Red no disponible');}},
    document:{getElementById:id=>({value:fields[id]??''})},
    _getRollPata:()=>pata,rollLegOriginalCred:()=>null,_entryIsLong:()=>false,
    premiumStoredToPoints:n=>Number(n||0)*100,premiumTotalPointsToShare:n=>+n,premiumPointsToHistStorage:n=>n/100,premiumTotalToStorage:n=>n/100,
    profitPctToOverrideStorage:n=>n,optionDTE:()=>31,calendarDaysBetween:()=>4,localISODate:()=> '2026-12-01',
    rollBuildReplacementLegs:()=>[],legsSumCredit:()=>0,
    toast:(message,tone)=>notices.push({message,tone}),histSave:()=>events.push(['histSave']),activasSave:()=>events.push(['activasSave']),
    closeRollModal:()=>events.push(['close']),renderActivas:()=>{},renderDash:()=>{},_invalidateHistCache:()=>{}
  };
  const confirmRoll=new Function('env',`with(env){${source};return confirmRoll;}`)(env);
  return {env,confirmRoll,events,notices,position};
}

test('a blocked roll changes neither history nor the active position',async()=>{
  const f=fixture({rejectDraft:true});
  await f.confirmRoll();
  assert.equal(f.env.HIST.length,0);
  assert.deepEqual(f.env.ACTIVAS,[f.position]);
  assert.equal(f.events.some(event=>event[0]==='flush'),false);
  assert.equal(f.notices.at(-1).tone,'red');
  assert.equal(f.env._rollSubmitting,false);
});

test('a roll checkpoints the closed trade and replacement position together',async()=>{
  const f=fixture();
  await f.confirmRoll();
  const draft=f.events.find(event=>event[0]==='draft')[2];
  assert.equal(draft.ot_hist.length,1);
  assert.equal(draft.ot_hist[0].idOp,'187');
  assert.equal(draft.ot_hist[0].totalNetoOvr,6.462);
  assert.equal(draft.ot_hist[0].comiOpen,15.8);
  assert.equal(draft.ot_hist[0].comiClose,3);
  assert.equal(draft.ot_activas[0].idOp,'187');
  assert.equal(draft.ot_activas[0].comi,3);
  assert.equal(draft.ot_activas[0].exp,'2027-01-15');
  assert.deepEqual(draft.ot_cfg,{view:'existing'});
  assert.deepEqual(f.events.map(event=>event[0]),['draft','flush','close']);
  assert.equal(f.env._rollSubmitting,false);
});

test('a partial roll without the selected leg prices cannot reuse the whole position credit',async()=>{
  const f=fixture({pata:'put'});
  await f.confirmRoll();
  assert.equal(f.env.HIST.length,0);
  assert.deepEqual(f.env.ACTIVAS,[f.position]);
  assert.equal(f.events.length,0);
  assert.match(f.notices.at(-1).message,/primas de todas las patas/);
});

test('a partial roll keeps the untouched leg and its earlier expiry open',async()=>{
  const f=fixture({pata:'put'});
  f.position.legs=[{kind:'short_put',prima:5,comi:8},{kind:'short_call',prima:1.7,comi:7.8}];
  f.env.rollLegOriginalCred=()=>({pcShare:5,kinds:['short_put']});
  f.env.rollBuildReplacementLegs=(_old,_leg,_credit,_strike,commission,newExp)=>
    [{kind:'short_put',prima:0.08,comi:commission,exp:newExp}];
  f.env.legsSumCredit=legs=>legs.reduce((s,l)=>s+l.prima,0);
  await f.confirmRoll();
  const draft=f.events.find(event=>event[0]==='draft')[2];
  assert.equal(draft.ot_hist[0].totalNetoOvr,4.84);
  assert.equal(draft.ot_hist[0].comiOpen,8);
  assert.equal(draft.ot_hist[0].legs[0].kind,'short_put');
  assert.equal(draft.ot_activas[0].apertura,'2026-11-27');
  assert.equal(draft.ot_activas[0].exp,'2026-12-28');
  assert.equal(draft.ot_activas[0].legs[0].exp,'2026-12-28');
  assert.equal(draft.ot_activas[0].legs[1].exp,'2027-01-15');
  assert.equal(draft.ot_activas[0].comi,10.8);
});

test('a failed central confirmation retains both parts of the roll in the local draft',async()=>{
  const f=fixture({rejectFlush:true});
  await f.confirmRoll();
  assert.equal(f.env.FTRecords.values.get('options').ot_hist.length,1);
  assert.equal(f.env.FTRecords.values.get('options').ot_activas[0].exp,'2027-01-15');
  assert.equal(f.env.HIST.length,1);
  assert.equal(f.notices.at(-1).tone,'red');
  assert.match(f.notices.at(-1).message,/pendiente de confirmar/);
  assert.equal(f.env._rollSubmitting,false);
});
