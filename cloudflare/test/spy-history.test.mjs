import test from 'node:test';
import assert from 'node:assert/strict';
import {parseNasdaqSpyHistory,loadNasdaqSpyCloses} from '../src/spy-history.mjs';

const data={data:{symbol:'SPY',tradesTable:{rows:[
  {date:'11/25/2026',close:'$716.70'},
  {date:'11/20/2026',close:'700.12'},
  {date:'11/27/2026',close:'720.00'},
  {date:'11/18/2026',close:'—'},
  {date:'11/25/2025',close:'600.00'}
]}}};

test('Nasdaq SPY parser accepts dated daily closes without future or malformed values',()=>{
  assert.deepEqual(parseNasdaqSpyHistory(data,2026,'2026-11-25'),[
    {date:'2026-11-20',close:700.12},
    {date:'2026-11-25',close:716.7}
  ]);
  assert.throws(()=>parseNasdaqSpyHistory({data:{symbol:'QQQ',tradesTable:{rows:[]}}},2026,'2026-11-25'));
});

test('SPY loader requests only the selected year and labels close as estimate',async()=>{
  let requested;
  const fetcher=async(url)=>{requested=new URL(url);return {ok:true,json:async()=>data};};
  const result=await loadNasdaqSpyCloses(2026,fetcher,'2026-11-25');
  assert.equal(requested.searchParams.get('fromdate'),'2026-01-01');
  assert.equal(requested.searchParams.get('todate'),'2026-11-25');
  assert.equal(result.kind,'daily-close-estimate');
  assert.equal(result.source,'Nasdaq Historical Quotes');
  assert.equal(result.rows.length,2);
});
