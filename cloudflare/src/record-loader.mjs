import {RecordBridge} from './record-bridge.mjs';
import {FILE_NAMESPACE} from './record-layout.mjs';
import {showStorageDialog} from './storage-dialog.mjs';
import {RecordMedia} from './media-client.mjs';
import {PrivateSettingsClient} from './settings-client.mjs';
import {readResponse} from './request.mjs';
const file=location.pathname.split('/').at(-1)||'index.html';
let bridge;
let loading=true,stage='Comprobando la sesion',lastProgress=Date.now();
const labels={training:'Full Training',training_online:'Consulta',tob_menus_catalog:'Catalogo de recetas',options:'Opciones',patrimonio:'Patrimonio',facturas:'Facturas',funding:'Tracker de Fondeo',__dashboard_config:'Dashboard'};
function loadMessage(text){stage=text;lastProgress=Date.now();const node=document.getElementById('ftLoadMessage');if(node)node.textContent=text;}
function loadProgress(event){
  const name=labels[event.namespace]||'Datos';
  const detail={local:'comprobando copias locales',cache:'copia al dia, verificando integridad',recover:'recuperando la copia conservada',reconstruct:'reconstruyendo datos verificados',copy:'verificando la copia local'}[event.phase];
  loadMessage(name+': '+(detail||('pagina '+event.page+', '+event.records+' registros verificados'))+'...');
}
const watchdog=setInterval(()=>{
  if(!loading||Date.now()-lastProgress<30000)return;
  const message=document.getElementById('ftLoadMessage');if(message)message.textContent=stage+'. Esta tardando mas de lo habitual. No borres datos ni copias locales.';
},5000);
function unsavedEditor(){try{return !!window.ghHasUnsavedChanges?.();}catch(_error){return true;}}
function download(value){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='full-training-copia-'+new Date().toISOString().replaceAll(':','-')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const recoveryLabels={ot_hist:'Operaciones cerradas',ot_snaps:'Evolucion de cuenta',ot_activas:'Posiciones abiertas',ot_cfg:'Configuracion',actGroupCollapsed:'Grupos plegados'};
function recoveryDifferences(local,remote){
  const changed=[];
  for(const key of new Set([...Object.keys(local||{}),...Object.keys(remote||{})])){
    const a=local?.[key],b=remote?.[key];
    if(JSON.stringify(a)===JSON.stringify(b))continue;
    let detail='';
    if(Array.isArray(a)||Array.isArray(b))detail=` (${Array.isArray(a)?a.length:0} local / ${Array.isArray(b)?b.length:0} central)`;
    else if(a&&b&&typeof a==='object'&&typeof b==='object'){
      const fields=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(field=>JSON.stringify(a[field])!==JSON.stringify(b[field]));
      if(fields.length)detail=': '+fields.slice(0,4).map(field=>recoveryLabels[field]||field).join(', ')+(fields.length>4?` y ${fields.length-4} mas`:'');
    }
    changed.push((recoveryLabels[key]||key)+detail);
  }
  return changed;
}
function mount(){
  window.addEventListener('beforeunload',event=>{if(bridge.pending()||bridge.settings?.pending||unsavedEditor()){event.preventDefault();event.returnValue='Hay cambios pendientes de confirmar';}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)window.FTSession.refresh().catch(()=>{});});
  window.FTSession.decorate();const bar=document.getElementById('ftSessionBar');if(!bar||bar.querySelector('#ftRecordStatus'))return;
  const group=document.createElement('div');group.className='ft-record-group';
  const status=document.createElement('span');status.id='ftRecordStatus';status.setAttribute('role','status');status.setAttribute('aria-live','polite');group.appendChild(status);
  function button(label,name,action,menu=false){const node=window.FTSession.control('button',label,name);node.onclick=()=>{if(menu)node.closest('details').open=false;action().catch(error=>alert(error.message));};if(menu){node.className='ft-menu-command';node.append(document.createTextNode(label));document.getElementById('ftSessionMenuItems').prepend(node);}else group.appendChild(node);return node;}
  button('Exportar copia','download',()=>bridge.exportDownload(),true);
  const currentNamespace=FILE_NAMESPACE[file];
  async function retryNamespace(namespace){
    if(namespace===currentNamespace&&window.GitHubSync?.flush){
      await window.GitHubSync.flush();
      if(bridge.states.get(namespace)?.state!=='confirmed')throw new Error('El cambio sigue pendiente; revisa las versiones.');
    }else await bridge.recover(namespace);
  }
  const retry=button('Reintentar','retry',async()=>{
    const pending=[...bridge.states].filter(([,state])=>state.state!=='confirmed').map(([namespace])=>namespace);
    for(const namespace of pending)await retryNamespace(namespace);
    if(bridge.settings?.pending)await bridge.settings.save(bridge.settings.pending.cfg);
  });
  button('Copias y espacio','storage',()=>showStorageDialog(bridge,download),true);
  async function reviewPending(){
    const dialog=document.createElement('dialog');dialog.className='ft-dialog ft-recovery-dialog';
    const title=document.createElement('h2');title.textContent='Guardados pendientes';dialog.appendChild(title);
    const text=document.createElement('p');text.textContent='Revisa los modulos pendientes. Puedes reintentar el guardado o conservar una copia y cargar la version central.';dialog.appendChild(text);
    const list=document.createElement('div');list.className='ft-recovery-list';dialog.appendChild(list);
    const actions=document.createElement('div');actions.className='ft-actions';
    const exportButton=document.createElement('button');exportButton.className='ft-button';exportButton.textContent='Exportar copia completa';exportButton.onclick=()=>bridge.exportDownload().catch(error=>alert(error.message));actions.appendChild(exportButton);
    const close=document.createElement('button');close.className='ft-button';close.textContent='Cerrar';close.onclick=()=>dialog.close();actions.appendChild(close);dialog.appendChild(actions);
    dialog.addEventListener('close',()=>dialog.remove());document.body.appendChild(dialog);dialog.showModal();
    async function paint(){
      list.replaceChildren();
      const pending=[...bridge.states].filter(([,state])=>state.state!=='confirmed');
      if(bridge.settings?.pending)pending.push(['__settings',{state:'draft'}]);
      if(!pending.length){const empty=document.createElement('p');empty.textContent='Todo confirmado. Ya puedes seguir editando.';list.appendChild(empty);return;}
      for(const [namespace,state] of pending){
        const row=document.createElement('section');row.className='ft-recovery-row';list.appendChild(row);
        const heading=document.createElement('h3');heading.textContent=namespace==='__settings'?'Configuracion privada':labels[namespace]||namespace;row.appendChild(heading);
        const stateText=document.createElement('p');stateText.className='ft-muted';stateText.textContent=state.error?'Error: '+state.error:state.state==='draft'?'Copia local pendiente de subir':state.state==='pending'?'Esperando confirmacion central':'Requiere revision';row.appendChild(stateText);
        const detail=document.createElement('p');detail.textContent='Comprobando version central...';row.appendChild(detail);
        let remote=null,local=bridge.values.get(namespace);
        if(namespace==='__settings')detail.textContent='Cambio de configuracion pendiente.';
        else try{
          remote=await bridge.peek(namespace);
          const differences=recoveryDifferences(local,remote);
          detail.textContent=differences.length?'Diferencias: '+differences.join(' · '):'La copia central ya contiene los mismos datos.';
        }catch(error){detail.textContent='No se pudo consultar la copia central: '+error.message;}
        const rowActions=document.createElement('div');rowActions.className='ft-actions';row.appendChild(rowActions);
        const again=document.createElement('button');again.className='ft-button ft-primary';again.textContent='Reintentar guardado';again.disabled=!window.FTSession.writesEnabled;
        again.onclick=async()=>{again.disabled=true;try{if(namespace==='__settings')await bridge.settings.save(bridge.settings.pending.cfg);else await retryNamespace(namespace);await paint();}catch(error){stateText.textContent='No se ha confirmado: '+error.message;again.disabled=false;}};rowActions.appendChild(again);
        if(namespace==='__settings'||remote===null)continue;
        const exportBoth=document.createElement('button');exportBoth.className='ft-button';exportBoth.textContent='Exportar ambas versiones';exportBoth.onclick=()=>download({namespace,local,remote,editor:window.ghEditorSnapshot?.()||null});rowActions.appendChild(exportBoth);
        const central=document.createElement('button');central.className='ft-button';central.textContent='Usar version central';central.onclick=async()=>{
          if(!confirm('Se conservara tu copia local en el historial y en un archivo descargado. Se cargara la version central. ¿Continuar?'))return;
          central.disabled=true;
          try{await bridge.exportDownload();await bridge.keepCopyAndLoadRemote(namespace);if(namespace===currentNamespace)location.reload();else await paint();}
          catch(error){stateText.textContent='No se ha cambiado nada: '+error.message;central.disabled=false;}
        };rowActions.appendChild(central);
      }
    }
    await paint();
  }
  const compare=button('Revisar pendientes','compare',reviewPending);
  button('Revisar guardados','compare',reviewPending,true);
  bar.insertBefore(group,document.getElementById('ftSessionTools'));window.FTIcons?.refresh();
  const spacer=document.createElement('div');spacer.setAttribute('aria-hidden','true');document.body.appendChild(spacer);
  function render(){
    const states=[...bridge.states.values()],error=states.find(state=>state.error),pending=states.some(state=>state.state!=='confirmed')||!!bridge.settings?.pending,editor=unsavedEditor();
    status.textContent=error?'No confirmado: '+error.error:pending?'Cambios pendientes de confirmar':editor?'Formulario sin guardar':window.FTSession.writesEnabled?'Guardado central confirmado':'Copia central de solo lectura';
    status.style.color=error?'#ff9090':pending||editor?'#ffca64':'#74dfa1';retry.hidden=!pending||!window.FTSession.writesEnabled;compare.hidden=!pending;
    spacer.style.height=(bar.getBoundingClientRect().height+24)+'px';
  }
  bridge.onStatus=render;render();if(globalThis.ResizeObserver)new ResizeObserver(render).observe(bar);
  bridge.store.health().then(health=>{if(health.lowSpace){const warning=document.createElement('span');warning.textContent='Poco espacio local';warning.style.color='#ffca64';warning.setAttribute('role','status');group.appendChild(warning);}}).catch(()=>{});
  setInterval(render,1000);
}
async function loadHomeIndicators(){
  // El menú ya es navegable. Los indicadores se obtienen de copias verificadas
  // en segundo plano; nunca se muestran datos locales antiguos como actuales.
  const indicators={options:'computeOptKpi',training:'computeFtKpi',facturas:'computeFacKpi',training_online:'computeToKpi',patrimonio:'computePatKpi'};
  const results=await Promise.allSettled(Object.entries(indicators).filter(([namespace])=>bridge.allowed(namespace)).map(async([namespace,renderer])=>{
    await bridge.open(namespace);
    if(typeof window[renderer]==='function')window[renderer]();
  }));
  const status=document.getElementById('lastUpd');
  if(status)status.textContent=results.some(result=>result.status==='rejected')
    ?'▸ ALGUNOS INDICADORES NO DISPONIBLES ◂'
    :[...bridge.states.values()].some(state=>state.state!=='confirmed')
      ?'▸ CAMBIOS PENDIENTES DE CONFIRMAR ◂':'▸ INDICADORES VERIFICADOS ◂';
}
try{
  await window.FTSession.ready;
  bridge=new RecordBridge({session:()=>window.FTSession,onProgress:loadProgress});bridge.media=new RecordMedia(bridge);bridge.settings=new PrivateSettingsClient(bridge);window.FTRecords=bridge;
  bridge.exportDownload=async()=>download(await bridge.exportCopies(window.ghEditorSnapshot?.()||null));
  // La portada solo espera su configuración. Cada indicador se verifica
  // después de mostrar el menú; los módulos mantienen su carga completa.
  const needed=file==='index.html'?['__dashboard_config']
    :file==='patrimonio.html'?['patrimonio','training']
    :file==='consulta.html'?['training_online','tob_menus_catalog']
    :FILE_NAMESPACE[file]?[FILE_NAMESPACE[file]]:null;
  if(needed){for(const namespace of needed)if(bridge.allowed(namespace))await bridge.open(namespace);}
  else await bridge.openAll({includeCatalog:false});
  if(file==='consulta.html'&&bridge.allowed('training_online')){loadMessage('Comprobando configuracion de Consulta...');await bridge.settings.load();}
  bridge.installStorage(localStorage,Storage.prototype);
  window.addEventListener('beforeunload',event=>{if(bridge.pending()){event.preventDefault();event.returnValue='Hay cambios pendientes de confirmar';}});
  loadMessage('Abriendo el modulo...');
  const html=await readResponse('/'+file,{credentials:'same-origin',cache:'no-store',headers:{'X-FT-Prepared':'records-v1'}},response=>{
    if(!response.ok)throw new Error('No se pudo cargar el modulo ('+response.status+')');return response.text();
  });
  loading=false;clearInterval(watchdog);document.open();document.write(html);document.close();
  const ready=()=>{mount();if(file==='index.html')requestAnimationFrame(()=>requestAnimationFrame(loadHomeIndicators));};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
}catch(error){
  loading=false;clearInterval(watchdog);
  const message=document.getElementById('ftLoadMessage');if(message)message.textContent='No se ha cargado una copia verificada: '+error.message;
  const retry=document.getElementById('ftLoadRetry');if(retry)retry.hidden=false;
  const copy=document.getElementById('ftLoadExport');if(copy){copy.hidden=!bridge;copy.onclick=()=>bridge.exportDownload().catch(error=>alert(error.message));}
  if(bridge){const space=document.createElement('button');space.textContent='Copias y espacio';space.onclick=()=>showStorageDialog(bridge,download);document.querySelector('main')?.appendChild(space);}
}
