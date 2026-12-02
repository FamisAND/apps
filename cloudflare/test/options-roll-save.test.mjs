import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../../options.html',import.meta.url),'utf8');
const start=html.indexOf('const ROLL_PATA_TO_KINDS =');
const end=html.indexOf('\n(function init()',start);
assert.ok(start>0&&end>start,'roll accounting and handler exist');
const source=html.slice(start,end);

function fixture({rejectDraft=false,rejectFlush=false,pata='todo',fields:overrides={},position:custom={}}={}){
  const position={activo:'NG',idOp:'187',strat:'JL',contracts:1,apertura:'2026-11-27',exp:'2026-12-28',maxRisk:1500,pCredito:0.067,comi:15.8,nota:'JL ratio 1:2',...custom};
  const values={roll_pcl:'0.05',roll_comi_close:'3',roll_comi_open:'3',roll_newexp:'2027-01-15',roll_newstrike:'3.0',roll_nota:'',roll_strat:'JL',roll_delta:'',roll_iv:'',roll_ivr:'',roll_cierre:'2026-12-01',roll_add_contracts:'0',roll_newcred:'0.08',roll_original_premium:'',roll_comi_original:'',...overrides};
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{value:values[id]??'',textContent:'',hidden:false});return nodes.get(id);};
  const notices=[],events=[],central=new Map([['options',{ot_hist:[],ot_activas:[position],ot_snaps:[],ot_cfg:{view:'existing'}}]]);
  const records={values:central,async setDraft(namespace,value){events.push(['draft',namespace,structuredClone(value)]);if(rejectDraft)throw new Error('Guardado pendiente');central.set(namespace,structuredClone(value));}};
  const env={HIST:[],ACTIVAS:[position],_rollIdx:0,_rollSubmitting:false,
    window:{FTRecords:records,FTSession:{dataMode:'records'}},FTRecords:records,
    GitHubSync:{async flush(){events.push(['flush']);if(rejectFlush)throw new Error('Red no disponible');}},
    document:{getElementById:get},_getRollPata:()=>pata,_entryIsLong:()=>false,_stratDirectionOf:()=> 'credit',
    premiumStoredToPoints:n=>Number(n||0)*100,premiumTotalPointsToShare:n=>+n,premiumPointsToHistStorage:n=>n/100,premiumTotalToStorage:n=>n/100,
    profitPctToOverrideStorage:n=>n,optionDTE:()=>31,calendarDaysBetween:()=>4,localISODate:()=> '2026-12-01',
    rollBuildReplacementLegs:()=>[],legsSumCredit:()=>0,computeEntry:e=>e,
    toast:(message,tone)=>notices.push({message,tone}),histSave:()=>events.push(['histSave']),activasSave:()=>events.push(['activasSave']),
    closeRollModal:()=>events.push(['close']),renderActivas:()=>{},renderDash:()=>{},_invalidateHistCache:()=>{}
  };
  const handlers=new Function('env',`with(env){${source};return {confirmRoll,rollCalc,rollSelectedCredit};}`)(env);
  return {env,...handlers,events,notices,position,get};
}

test('full roll without leg premiums checkpoints history and replacement together',async()=>{
  const f=fixture();await f.confirmRoll();
  const draft=f.events.find(e=>e[0]==='draft')[2];
  assert.equal(draft.ot_hist.length,1);assert.equal(draft.ot_hist[0].idOp,'187');
  assert.equal(draft.ot_hist[0].totalNetoOvr,6.462);
  assert.equal(draft.ot_hist[0].comiOpen,15.8);
  assert.equal(draft.ot_activas[0].idOp,'187');assert.equal(draft.ot_activas[0].comi,3);
  assert.equal(draft.ot_activas[0].exp,'2027-01-15');
  assert.deepEqual(draft.ot_cfg,{view:'existing'});
  assert.deepEqual(f.events.map(e=>e[0]),['draft','flush','close']);
});

test('partial roll with missing original credit shows no invented result and cannot save',async()=>{
  const f=fixture({pata:'put'});f.rollCalc();
  assert.equal(f.get('roll_prev_close').textContent,'—');
  assert.match(f.get('roll_prev_status').textContent,/Pendiente de prima original/);
  await f.confirmRoll();
  assert.equal(f.env.HIST.length,0);assert.deepEqual(f.env.ACTIVAS,[f.position]);
  assert.equal(f.events.length,0);assert.match(f.notices.at(-1).message,/prima original/);
});

test('NG #187 put roll separates closed, roll, remaining and cycle amounts',async()=>{
  const f=fixture({pata:'put',fields:{roll_original_premium:'5',roll_pcl:'3',roll_newcred:'6.8',roll_comi_close:'3.16',roll_comi_open:'3.16',roll_newexp:'2026-12-28'}});
  f.rollCalc();
  assert.equal(f.get('roll_prev_gross').textContent,'+$200,00');
  assert.equal(f.get('roll_prev_roll_gross').textContent,'+$380,00');
  assert.equal(f.get('roll_prev_net').textContent,'+$373,68');
  assert.equal(f.get('roll_prev_remaining').textContent,'+$170,00');
  assert.equal(f.get('roll_prev_open').textContent,'+$850,00');
  assert.match(f.get('roll_prev_cycle').textContent,/^\+\$1\.?050,00$/);
  await f.confirmRoll();
  const draft=f.events.find(e=>e[0]==='draft')[2],h=draft.ot_hist[0],a=draft.ot_activas[0];
  assert.equal(h.strat,'NP');assert.equal(h.originalStrat,'JL');assert.equal(h.isPartialClose,true);
  assert.equal(h.rollAccounting.grossClosed,200);assert.equal(h.rollAccounting.grossRoll,380);
  assert.equal(h.rollAccounting.netRoll,373.68);
  assert.equal(h.comiOpen,3.16);assert.equal(h.comiClose,3.16);assert.equal(h.totalNetoOvr,1.9368);
  assert.equal(a.strat,'JL');assert.equal(a.idOp,'187');assert.equal(a.pCredito,0.085);
  assert.equal(a.comi,15.8);assert.equal(a.rollCredits.ccs.premium,1.7);
  assert.equal(a.rollCredits.ccs.apertura,'2026-11-27');
  assert.equal(a.rollCredits.put.premium,6.8);assert.equal(a.rollCredits.put.apertura,'2026-12-01');
});

test('selected-leg premiums and commissions take precedence over manual input',async()=>{
  const f=fixture({pata:'put',fields:{roll_original_premium:'9'},position:{legs:[{kind:'short_put',prima:5,comi:3.16},{kind:'short_call',prima:1.7,comi:6.32},{kind:'long_call',prima:0,comi:6.32}]}});
  await f.confirmRoll();
  const draft=f.events.find(e=>e[0]==='draft')[2];
  assert.equal(draft.ot_hist[0].comiOpen,3.16);assert.equal(draft.ot_hist[0].pCredito,0.05);
  assert.equal(draft.ot_activas[0].strat,'JL');assert.equal(draft.ot_activas[0].pCredito,0.0178);
  assert.equal(draft.ot_activas[0].comi,15.64);
});

test('Call Credit Spread accepts one net original credit',async()=>{
  const f=fixture({pata:'ccs',fields:{roll_original_premium:'1.7',roll_pcl:'0.5',roll_newcred:'2.1'}});
  await f.confirmRoll();
  const draft=f.events.find(e=>e[0]==='draft')[2];
  assert.equal(draft.ot_hist[0].strat,'CCS');assert.equal(draft.ot_hist[0].pCredito,0.017);
  assert.equal(draft.ot_activas[0].pCredito,0.071);
  assert.equal(draft.ot_activas[0].rollCredits.put.premium,5);
});

test('1:2 and 1:3 ratios estimate only the selected commission share',async()=>{
  for(const [ratio,expected] of [['1:2',3.16],['1:3',2.26]]){
    const f=fixture({pata:'put',fields:{roll_original_premium:'5'},position:{nota:`JL ratio ${ratio}`}});
    await f.confirmRoll();
    const h=f.events.find(e=>e[0]==='draft')[2].ot_hist[0];
    assert.equal(h.comiOpen,expected);assert.equal(h.rollAccounting.originalCommissionEstimated,true);
  }
});

test('second partial roll reuses saved credit and conserves open commission',async()=>{
  const f=fixture({pata:'put',fields:{roll_original_premium:'5',roll_pcl:'3',roll_newcred:'6.8',roll_comi_close:'3.16',roll_comi_open:'3.16'}});
  await f.confirmRoll();
  const second=fixture({pata:'put',position:f.env.ACTIVAS[0],fields:{roll_pcl:'4',roll_newcred:'7'}});
  second.env.HIST=structuredClone(f.env.HIST);await second.confirmRoll();
  const draft=second.events.find(e=>e[0]==='draft')[2];
  assert.equal(draft.ot_hist[0].pCredito,0.068);assert.equal(draft.ot_activas[0].pCredito,0.087);
  assert.equal(draft.ot_activas[0].rollCredits.ccs.premium,1.7);
  assert.equal(draft.ot_activas[0].strat,'JL');assert.equal(draft.ot_activas[0].comi,15.64);
});

test('failed draft leaves history and open position unchanged',async()=>{
  const f=fixture({rejectDraft:true});await f.confirmRoll();
  assert.equal(f.env.HIST.length,0);assert.deepEqual(f.env.ACTIVAS,[f.position]);
  assert.equal(f.events.some(e=>e[0]==='flush'),false);
  assert.equal(f.notices.at(-1).tone,'red');assert.equal(f.env._rollSubmitting,false);
});

test('failed confirmation retains both parts in recoverable draft',async()=>{
  const f=fixture({rejectFlush:true});await f.confirmRoll();
  assert.equal(f.env.FTRecords.values.get('options').ot_hist.length,1);
  assert.equal(f.env.FTRecords.values.get('options').ot_activas[0].exp,'2027-01-15');
  assert.equal(f.env.HIST.length,1);assert.match(f.notices.at(-1).message,/pendiente de confirmar/);
  assert.equal(f.env._rollSubmitting,false);
});
