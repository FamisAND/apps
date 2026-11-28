const SPY_HISTORY_URL='https://api.nasdaq.com/api/quote/SPY/historical';

export function parseNasdaqSpyHistory(payload,year,today){
  const rows=payload?.data?.tradesTable?.rows;
  if(!Array.isArray(rows)||payload?.data?.symbol!=='SPY')throw new Error('Respuesta histórica de SPY no válida');
  const result=[];
  for(const row of rows){
    const match=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(row.date||''));
    if(!match)continue;
    const date=`${match[3]}-${match[1]}-${match[2]}`;
    const close=Number(String(row.close||'').replace(/[$,]/g,''));
    if(Number(match[3])!==year||date>today||!Number.isFinite(close)||close<=0)continue;
    result.push({date,close});
  }
  return result.sort((a,b)=>a.date.localeCompare(b.date));
}

export async function loadNasdaqSpyCloses(year,fetcher=fetch,today=new Date().toISOString().slice(0,10)){
  if(!Number.isInteger(year)||year<2000||year>Number(today.slice(0,4)))throw new RangeError('Año no válido');
  const from=`${year}-01-01`,to=`${year}-12-31`<today?`${year}-12-31`:today;
  const url=new URL(SPY_HISTORY_URL);
  url.search=new URLSearchParams({assetclass:'etf',fromdate:from,todate:to,limit:'366'}).toString();
  const response=await fetcher(url.toString(),{headers:{Accept:'application/json',Origin:'https://www.nasdaq.com','User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw new Error('Nasdaq no disponible');
  const payload=await response.json();
  const rows=parseNasdaqSpyHistory(payload,year,today);
  if(!rows.length)throw new Error('Nasdaq no devolvió cierres de SPY');
  return {symbol:'SPY',source:'Nasdaq Historical Quotes',kind:'daily-close-estimate',rows};
}
