# Options Pro · cambios y auditoría · 28/11/2026

Base: `ba74dda`. Punto de restauración: rama `backup/options-before-open-ops-20261128`. Los cambios de este informe afectan a Opciones Pro y al servicio privado de precios SPY; no se cambian las reglas operativas PCS.

## Cambios visibles

- **Operaciones abiertas:** una sola lista rápida, grupos por activo o estrategia plegables de forma independiente, expandir/contraer todos, P&L de grupo neto y marcado como parcial cuando falta un precio, avisos de grupo y detalle de selección persistente al plegar. El panel SPX PCS se pliega sin perder los avisos de su cabecera.
- **Configuración:** cuatro pestañas: General (fecha DTE y vista), Cuenta (último snapshot y cash de asignación), Estrategias (TP, tipo, nombre y patas en una tabla) y SPX PCS (reglas v1.7 en consulta). La fecha DTE es fija, se guarda y muestra aviso cuando difiere del día de Nueva York.
- **Riesgo:** los ratios muestran la última lectura válida con su fecha y la evolución mensual mantiene los huecos. Delta/Theta puede usar un cierre histórico SPY identificado como estimación. Theta/BP solo usa dólares de BP utilizado reales.
- **Dashboard, Historial, Estrategias y Calendario:** solo reciben estilos compartidos; los resultados y registros se mantienen.

## Cash disponible

`CFG.cashAvail` se guarda en `ot_cfg`. Se lee en `_configuredAccountCash()` y `_assignmentPortfolioStats()` para comparar asignación real y potencial de puts con liquidez y producir avisos de exposición. También se usa en el análisis de cartera en `renderPortfolioAnalysis()` y en el ajuste de cuenta de `saveActCfg()`. El NAV de los snapshots mide patrimonio y no sustituye al cash. Se mantiene como parámetro manual en Cuenta.

## BP utilizado y Theta/BP

En la base central activa, una consulta de solo lectura el 28/11/2026 encontró **35 lecturas**, entre el 30/10/2025 y el 23/11/2026. Todas contienen `bp`, que es **BP Usage en porcentaje**. Ninguna contiene `bpUsed`, `bpAvailable`, `spy` ni `nav` como campo de lectura. Los campos exactos presentes en todas son `ts`, `bp`, `delta`, `theta`, `vega` y `gamma`. No hay un campo con BP utilizado en dólares oculto bajo otro nombre en esas lecturas. La entrada opcional `sm_bpUsed` ya existía en la versión base y, cuando se use, guarda el importe en el objeto de lectura. `Theta/BP usado = Theta diario / bpUsed × 100`; las lecturas anteriores sin importe quedan vacías. BP Usage, NAV y Maintenance Margin no se convierten en BP utilizado.

## Delta/Theta y precios SPY

La delta de entrada es Beta Weighted SPY de Tastytrade: exposición teórica en dólares ante un movimiento de $1 de SPY. El cálculo es `abs(delta) × SPY × 0,01 / theta` para theta positivo. No se pondera beta otra vez. Un theta cero o negativo deja la métrica no aplicable. Véanse [Delta de Tastytrade](https://tastytrade.com/learn/trading-products/options/delta/) y [glosario de posiciones](https://support.tastytrade.com/support/s/solutions/articles/43000435395).

El servicio privado obtiene cierres diarios del histórico SPY de [Nasdaq](https://www.nasdaq.com/market-activity/etf/spy/historical). Usa solo una cotización de la fecha de lectura o una anterior con un máximo de cuatro días naturales, para cubrir fines de semana y festivos cercanos. Nunca usa una cotización posterior ni el precio actual para un histórico. Cada lectura derivada muestra fecha y origen y se etiqueta **cierre diario estimado**; no pretende ser el precio intradía del snapshot. Si Nasdaq no responde o no hay cierre cercano, el hueco permanece. Los registros originales no se reescriben con los precios derivados.

## PCS SPX: diferencias v1.7 → v2.0 pendientes de aprobación

| Tema | Implementado v1.7 | Revisión necesaria para v2.0 |
|---|---|---|
| CP75 | `pcsDecision()` cierra con beneficio, propone FIX con pérdida y deja cero pendiente de decisión. La hoja interactiva y el roadmap repiten esa lógica. | Cerrar con P/L de ciclo **≥0**. Con pérdida comparar FIX, reducción y cierre con pérdida; evitar que el FIX parezca obligatorio. |
| Nuevas entradas | `renderRoadmapGuide()`, `DEFAULT_ROADMAP_RULES`, `renderRoadmap()` y `_spxDecision()` hacen referencia a 0–4 PCS en NORMAL. | Pasar a 0–1 cohorte nueva por ventana, entradas escalonadas y aprobación de más contratos bajo presupuesto de riesgo. |
| FIX | La guía v1.7 favorece cerrar/rolar y añadir un contrato; se indican algunos comparadores pero la recomendación sigue siendo abreviada. | Evaluar roll sin/con más contratos, reducción, cierre con pérdida, strike, tiempo, breakeven, crédito neto, pérdida máxima, margen y riesgo agregado. No tratar crédito como beneficio de ciclo. |
| VIX | No hay módulo táctico ni restricciones integradas de call VIX en `pcsDecision()` o el estado SPX. | Modelo excepcional separado, con prueba de estrés y margen; prohibido en Recovery. No presentarlo como cobertura de PCS. |
| Estados | NORMAL/DEFENSA/RECOVERY ya distinguen el máximo orientativo 50% NAV, defensa y cero nuevas entradas en Recovery. | Afinar permisos de cohorte y VIX, y los disparadores de defensa sin cambiar CP25/CP50, delta, 45 DTE, width o crédito mínimo. |

Funciones y salidas a revisar en la futura migración: `pcsCycleMetrics()`, `pcsDecision()`, `pcsRecommendation()`, `renderRoadmapGuide()` (`pcs-guide.js`); `DEFAULT_ROADMAP_RULES`, `renderRoadmap()`, `_spxDecision()`, `renderSpxAccountPanel()` y la pestaña SPX PCS (`options.html`). Esta entrega identifica las diferencias y conserva las reglas v1.7.

## Validación y propuestas

La suite automatizada pasó **127/127** pruebas. La prueba visual recorrió las seis páginas en cinco anchos, verificó ausencia de errores de consola y desbordamientos, 30 posiciones aisladas, grupos, selección, SPX plegado, persistencia de fecha y vista, edición de estrategia personalizada, cierre y roll, y comparación de cálculos e historial con la versión anterior. No se modificaron registros reales durante esas pruebas. Queda como mejora opcional mostrar el número de lecturas válidas por ratio en una exportación de riesgo y, si se dispone de datos intradía fiables, sustituir el cierre estimado por la cotización correspondiente a la hora exacta de cada lectura. No se implementan métricas nuevas por posición.
