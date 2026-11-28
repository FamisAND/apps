/* Date-only arithmetic. A date is never parsed as a local/UTC instant. */
const DAY_MS = 86400000;
function localISODate(date=new Date()){
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
function marketISODate(date=new Date(),zone='America/New_York'){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');
}
function calendarDayIndex(value){
  if(value instanceof Date) value=marketISODate(value);
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||''));
  if(!m)return null;
  const [y,mo,d]=m.slice(1).map(Number),date=new Date(0);
  date.setUTCFullYear(y,mo-1,d);date.setUTCHours(0,0,0,0);
  if(date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d)return null;
  return date.getTime()/DAY_MS;
}
function calendarDaysBetween(start,end){
  const a=calendarDayIndex(start),b=calendarDayIndex(end);
  return a===null||b===null?null:b-a;
}
// This is an explicit calendar convention, not an undocumented broker session rule.
let optionsValuationDate=marketISODate();
try{
  const saved=JSON.parse(localStorage.getItem('ot_cfg')||'{}').optionsValuationDate;
  if(calendarDayIndex(saved)!==null)optionsValuationDate=saved;
}catch(_e){}
function optionDTE(expiration,valuation=optionsValuationDate){return calendarDaysBetween(valuation,expiration);}
function optionsValuationIsStale(){return optionsValuationDate!==marketISODate();}
function updateOptionsValuationNotice(){
  const notice=document.getElementById('optionsValuationNotice');
  if(notice)notice.textContent=optionsValuationIsStale()?'La fecha de mercado ha cambiado. Actualiza la valoración si corresponde.':'Fecha fija hasta actualizarla; vencimiento = 0 días.';
  const stale=document.getElementById('actValuationStale');
  if(stale){stale.hidden=!optionsValuationIsStale();stale.textContent=optionsValuationIsStale()?`DTE con fecha ${optionsValuationDate} · actualizar en Configuración`:'';}
  const today=document.getElementById('optionsValuationMarketToday');
  if(today)today.textContent=marketISODate();
}
function setOptionsValuationDate(value){
  if(calendarDayIndex(value)===null)throw new Error('Fecha de valoración no válida');
  optionsValuationDate=value;
  try{
    const saved=JSON.parse(localStorage.getItem('ot_cfg')||'{}');
    saved.optionsValuationDate=value;
    localStorage.setItem('ot_cfg',JSON.stringify(saved));
    if(typeof CFG!=='undefined')CFG.optionsValuationDate=value;
  }catch(_e){}
  if(typeof renderActivas==='function')renderActivas();
  const input=document.getElementById('optionsValuationDate');if(input)input.value=value;
  updateOptionsValuationNotice();
}
document.addEventListener('DOMContentLoaded',()=>{
  const nav=document.querySelector('.nav');
  for(const id of ['ghChangePinBtn','ghHomeBtn']){
    const button=document.getElementById(id);
    if(nav&&button){button.style.position='static';button.style.flexShrink='0';nav.prepend(button);}
  }
  const input=document.getElementById('optionsValuationDate');input.value=optionsValuationDate;
  input.addEventListener('change',()=>{try{setOptionsValuationDate(input.value);}catch(e){input.value=optionsValuationDate;}});
  document.getElementById('optionsValuationToday').addEventListener('click',()=>setOptionsValuationDate(marketISODate()));
  updateOptionsValuationNotice();
  setInterval(updateOptionsValuationNotice,30000);
  document.addEventListener('visibilitychange',updateOptionsValuationNotice);
});
