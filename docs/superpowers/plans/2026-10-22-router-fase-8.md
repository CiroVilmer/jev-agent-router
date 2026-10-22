# Router de subagentes · fase 8 (rondas de arreglo y talla de review por Jev) · plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que las rondas de arreglo lanzadas como "Implement Task N" se traten como `fix-large`/`fix-small` según el primer build de la tarea, y que Jev (o local) decida la talla de las reviews con el contexto que hoy usan los pasos fijos, con el orden de hoy como respaldo y sombra.

**Architecture:** `fix` pasa a ser una familia con dos tallas, como `review`. `decidir` recibe el historial de la tarea (primer build con su resumen, y si ya fue revisada) en vez de la talla del último build. Los clasificadores aceptan un `contexto` opcional (líneas de texto) que System One manda en el `state` y OpenAI y Haiku en el texto. `tallaDeReview` calcula siempre el orden sin clasificador y, con jev o local, consulta con contexto. El banco suma un set de reviews etiquetado sin mirar el build.

**Tech Stack:** TypeScript/TSX de la API de mods de Claude Code (`claude-code`, `claude-code/testing`), Node 24 para `bench/`.

**Spec:** `docs/superpowers/specs/2026-10-22-router-fase-8-design.md`

## Global Constraints

- Trabajar **solo** en el worktree `.claude/worktrees/fase-8` (rama `feat/fase-8`). Nunca en el checkout principal: lo usa la sesión en vivo del usuario.
- **Un commit por tarea**, en inglés (conventional commits), **sin ninguna línea `Co-Authored-By`**. Código, docs y README en commits separados.
- Repo público: nada de nombres de proyectos privados, nombres de clientes ni rutas personales en código, tests, docs o archivos de `bench/`.
- Reglas del cargador de mods: atoms solo en `router/hooks/register.tsx`; `$` solo en funciones de nivel superior de ese archivo; `agent.spawn` lleva `.catch`. El núcleo (`router/src/`) no toca `$`.
- **Nunca bloquea:** si algo falla, decide el respaldo o el subagente sale con lo que pidió Claude.
- `router/src/clasificadores/preguntas.ts` y `protocolos.ts` **sin imports de valor** (solo `import type`).
- El kit de tests no puede importar JSON.
- Tests: `claude plugin test router < /dev/null` y `claude plugin validate --strict router < /dev/null` (timeouts falsos con la máquina cargada: volver a correr). `claude -p` desde Bash necesita `< /dev/null`; en Git Bash, un argumento que empieza con `/` necesita `MSYS_NO_PATHCONV=1`.
- **Nunca llamar a la API real de Jev** (`api.typesafe.ai`) salvo en la tarea 7, que lo dice explícitamente. `JEV_API_KEY` está en el entorno: para cualquier otro comando de `bench/`, `env -u JEV_API_KEY`.
- Identificadores, motivos y descripciones de `/config` en castellano; `docs/*.md` y `README.md` en inglés; `README.es.md` y `bench/README.md` en castellano.
- Valores: `fix-large` base **opus·medium** (índice 6 de `ESCALERA`), `fix-small` base **sonnet·high** (índice 5). Umbral de talla de review: `jevUmbral` (0.7) o `localUmbral` (0.7).

---

## Mapa de archivos

| Archivo | Qué cambia | Tarea |
| --- | --- | --- |
| `router/types/index.d.ts`, `router/src/taxonomia.ts`, `router/src/overrides.ts`, `router/.claude-plugin/plugin.json` | Tipos `fix-large`/`fix-small`, base, `/config`, `/router set fix` | 1 |
| `router/types/index.d.ts`, `router/src/registro.ts`, `router/hooks/register.tsx` | `Subagente.resumen`, `historialTareaDe`, primer build | 2 |
| `router/src/decidir.ts`, `router/src/tallaFix.ts` (nuevo) | Ronda de arreglo y talla del fix | 3 |
| `router/src/clasificadores/*` | `contexto` en el pedido; textos de talla de review | 4 |
| `router/src/tallaReview.ts`, `router/src/decidir.ts` | Jev decide la talla con contexto; se va la confirmación de familia | 5 |
| `bench/extraer-reviews-v2.mjs` (nuevo), `bench/casos-review-v2.json` (generado) | Casos de reviews recientes con contexto | 6 |
| `bench/review-talla.mjs`, `bench/lib/politica.mjs` | Medición con contexto y set nuevo | 7 |
| Docs | CHANGELOG, how-it-works, configuration, benchmark, bench/README | 8 |
| README | `router/README.md`, `README.md`, `README.es.md` | 9 |

El etiquetado de `bench/etiquetas-review-v2.json` (Opus) y la validación del usuario los hace el controller entre las tareas 6 y 7; no son tareas de implementación.

---

### Task 1: Tipos `fix-large` y `fix-small` en la taxonomía, `/config` y `/router set`

**Files:**
- Modify: `router/types/index.d.ts` (union `Tipo`), `router/src/taxonomia.ts` (`TIPOS_FINALES`, `BASE`, `OPCION_DE_TIPO`, `tablaDe`), `router/src/overrides.ts` (`fijar`, `describirComando`), `router/.claude-plugin/plugin.json`
- Test: `router/tests/taxonomia.test.ts`, `router/tests/overrides.test.ts`

**Interfaces:**
- Produces: `Tipo` incluye `'fix-large' | 'fix-small'`; `TIPOS_FINALES` incluye las dos (en el lugar de `fix`, que deja de ser tipo final); `BASE['fix-large'] = 6`, `BASE['fix-small'] = 5` (`BASE.fix` queda en 5, legado); `OPCION_DE_TIPO['fix-large'] = 'modeloFixLarge'`, `OPCION_DE_TIPO['fix-small'] = 'modeloFixSmall'`; `tablaDe` aplica `modeloFix` a las dos tallas si no se eligieron por separado; `aplicarComando` con `fijar fix` fija `fix-large` y `fix-small`; `describirComando` para `fix` dice `Router: fix-large y fix-small quedan fijados en <escalón> para esta sesión.`

- [ ] **Step 1: Tests que fallan**

```ts
// router/tests/taxonomia.test.ts (sumar)
test('fix-large y fix-small: base, opciones y legado modeloFix', () => {
  expect(BASE['fix-large']).toBe(6)
  expect(BASE['fix-small']).toBe(5)
  expect(TIPOS_FINALES.includes('fix-large')).toBe(true)
  expect(TIPOS_FINALES.includes('fix-small')).toBe(true)
  expect(TIPOS_FINALES.includes('fix')).toBe(false)
  expect(OPCION_DE_TIPO['fix-large']).toBe('modeloFixLarge')
  const legado = tablaDe({ modeloFix: 'opus·high' })
  expect(legado.base['fix-large']).toBe(7)
  expect(legado.base['fix-small']).toBe(7)
  const separado = tablaDe({ modeloFix: 'opus·high', modeloFixSmall: 'sonnet·medium' })
  expect(separado.base['fix-small']).toBe(4)
  expect(separado.base['fix-large']).toBe(7)
})
```

```ts
// router/tests/overrides.test.ts (sumar)
test('set fix fija las dos tallas; se pueden fijar por separado', () => {
  const c = parsearComando('set fix opus·medium')
  const o = aplicarComando(OVERRIDES_INICIAL, c)
  expect(o.fijados['fix-large']).toEqual({ modelo: 'opus', esfuerzo: 'medium' })
  expect(o.fijados['fix-small']).toEqual({ modelo: 'opus', esfuerzo: 'medium' })
  expect(describirComando(c)).toBe('Router: fix-large y fix-small quedan fijados en opus·medium para esta sesión.')
  const s = aplicarComando(OVERRIDES_INICIAL, parsearComando('set fix-small sonnet·high'))
  expect(s.fijados['fix-small']).toEqual({ modelo: 'sonnet', esfuerzo: 'high' })
  expect(s.fijados['fix-large']).toBe(undefined)
})
```

- [ ] **Step 2: Correr y ver que fallan** — `claude plugin test router < /dev/null`.

- [ ] **Step 3: Implementar**
  - `Tipo`: sumar `'fix-large' | 'fix-small'`.
  - `TIPOS_FINALES`: `['review-final','review-large','review-small','re-review','build-large','build-small','fix-large','fix-small','explore','research','write']`.
  - `BASE`: `'fix-large': 6, 'fix-small': 5` (dejar `fix: 5`).
  - `OPCION_DE_TIPO`: las dos opciones nuevas.
  - `tablaDe`: el loop recorre `[...TIPOS, 'review-large', 'review-small', 'fix-large', 'fix-small']`; si `i === -1` y el tipo es `fix-large`/`fix-small`, usar `options[OPCION_DE_TIPO.fix]` (legado), igual que `review`.
  - `overrides.ts`: `validos` = `[...TIPOS_FINALES, 'review', 'fix']`; en `aplicarComando`, `fijar fix` fija las dos tallas (como `review`); en `describirComando`, el mensaje de arriba.
  - `plugin.json`: `modeloFix` pasa a "Modelo: fix (legado)" con descripción `Legado: aplica a fix-large y fix-small si no se eligieron por separado. "por defecto" usa el del router. Con el modo hot, la política sube desde acá`; sumar `modeloFixLarge` ("Modelo: fix-large", `Modelo·esfuerzo base para arreglar un build grande (fix-large). "por defecto" usa el del router (opus·medium). Con el modo hot, la política sube desde acá`) y `modeloFixSmall` (igual, "un build chico o sin build", sonnet·high), con las mismas `options` que `modeloFix`, a continuación de `modeloFix`.
  - Si algún test existente usa `TIPOS_FINALES` con `fix` o espera `fix` como tipo final, actualizarlo: el comportamiento de `decidir` todavía no cambia (eso es la tarea 3), así que `decidir` sigue devolviendo `fix` hasta entonces; `BASE.fix` sigue existiendo para que eso funcione.

- [ ] **Step 4: Tests y validación** — `claude plugin test router < /dev/null` y `claude plugin validate --strict router < /dev/null`: todo pasa.

- [ ] **Step 5: Commit** — `feat(router): fix-large and fix-small types, /config options and /router set fix`

---

### Task 2: El historial de la tarea y el primer build

**Files:**
- Modify: `router/types/index.d.ts` (`Subagente`), `router/src/registro.ts`, `router/hooks/register.tsx` (`agent.spawn`)
- Test: `router/tests/registro.test.ts`, `router/tests/register.test.ts`

**Interfaces:**
- Consumes: `Resumen` de `router/src/resumen.ts` (`{ chars, archivos, pasos, mencionaSpec }`).
- Produces:
  - `Subagente.resumen?: { chars: number; archivos: number }` — el resumen del prompt, guardado en todo spawn (`resumir(e.prompt)`).
  - `export type HistorialTarea = { primerBuild: { tipo: 'build-large' | 'build-small'; chars: number; archivos: number } | null; revisada: boolean }`
  - `historialTareaDe(subs: readonly Subagente[], tarea: string | null): HistorialTarea | null` — `null` si `tarea` es null. `primerBuild` es el **primer** subagente de la tarea con tipo `build-large`/`build-small` (sin `resumen` → `chars: 0, archivos: 0`); `revisada` es true si alguno tiene tipo `review`, `review-large`, `review-small` o `re-review`.
  - `tallaBuildDe` devuelve la talla del **primer** build (cambia de último a primero).
  - En `agent.spawn`, `register.tsx` pasa `historialTarea: historialTareaDe(subs, tareaDe(e.description))` **además** de `tallaBuildDeTarea` (que la tarea 3 saca); guarda `resumen` en el `Subagente`.

- [ ] **Step 1: Tests que fallan** (`registro.test.ts`): `historialTareaDe` con una secuencia build-large (resumen 6800/12) → review-large → build-small da `{ primerBuild: { tipo: 'build-large', chars: 6800, archivos: 12 }, revisada: true }`; sin review da `revisada: false`; sin build da `primerBuild: null`; tarea null da null; un subagente sin `resumen` da `chars: 0, archivos: 0`; `tallaBuildDe` devuelve el primer build (build-large) aunque después haya un build-small. En `register.test.ts`, que un spawn guarda `resumen` en el subagente (leer el atom o el historial como hacen los tests existentes).
- [ ] **Step 2: Correr y ver que fallan.**
- [ ] **Step 3: Implementar** en `registro.ts` (sin `$`) y `register.tsx` (`import { resumir } from '../src/resumen'` si no está; `resumen: { chars, archivos }` en el objeto `sub`).
- [ ] **Step 4: Suite completa y validate.**
- [ ] **Step 5: Commit** — `feat(router): task history with the first build and whether it was reviewed`

---

### Task 3: Rondas de arreglo y talla del fix en `decidir`

**Files:**
- Create: `router/src/tallaFix.ts`
- Modify: `router/src/decidir.ts`, `router/src/tallaReview.ts` (lee `historialTarea.primerBuild` en vez de `tallaBuildDeTarea`), `router/hooks/register.tsx` (deja de pasar `tallaBuildDeTarea`)
- Test: `router/tests/tallaFix.test.ts` (nuevo), `router/tests/decidir.test.ts`, `router/tests/tallaReview.test.ts`

**Interfaces:**
- Consumes (Task 2): `HistorialTarea`, `historialTareaDe`.
- Produces:
  - `EntradaDecision.historialTarea?: HistorialTarea | null` (reemplaza a `tallaBuildDeTarea`; `tallaDeReview` recibe lo mismo).
  - `esRondaDeArreglo(regla: { tipo: Tipo } | null, h: HistorialTarea | null | undefined): boolean` — `regla?.tipo === 'build' && h?.revisada === true`.
  - `tallaDeFix(descripcion: string, h: HistorialTarea | null | undefined): { tipo: 'fix-large' | 'fix-small'; motivo: string | null }` — con `h.primerBuild`: `fix-large`/`fix-small` según su tipo y motivo `talla del build de <tareaDe(descripcion)> (<tipo del build>)`; sin build: `{ tipo: 'fix-small', motivo: null }`.
  - En `decidir`: si `esRondaDeArreglo`, el tipo de clasificación es `fix` con motivos `regla build` y `ronda de arreglo de <tarea> (ya revisada)`, sin llamar al clasificador. Después de resolver el tipo, si es `fix` (por regla, por ronda o por el clasificador sin regla), pasa por `tallaDeFix` antes de fijados, base y política (igual que `review` con `tallaDeReview`). `fijados.fix` viejo vale para las dos tallas (como `fijados.review`).

- [ ] **Step 1: Tests que fallan**
  - `tallaFix.test.ts`: las cuatro combinaciones de `esRondaDeArreglo`; `tallaDeFix` con primer build grande, chico y sin build.
  - `decidir.test.ts`, la secuencia real anonimizada: con `historialTarea = { primerBuild: build-large, revisada: true }` y description `Implement Task 2: design system`, el tipo final es `fix-large` en opus·medium y los motivos incluyen `ronda de arreglo de Tarea 2 (ya revisada)` y `talla del build de Tarea 2 (build-large)`, y el clasificador **no** se llamó. Con `Fix Task 5: review findings` y primer build chico: `fix-small` en sonnet·high. Sin historial: `fix-small`. Con `revisada: false` y regla build: sigue siendo build (consulta la talla). `fijados.fix` viejo aplica a `fix-large`.
  - `tallaReview.test.ts`: los tests de "build de la misma tarea" pasan a armar `historialTarea`.
- [ ] **Step 2: Correr y ver que fallan.**
- [ ] **Step 3: Implementar.** `tallaFix.ts` sin `$`. En `register.tsx`, `decidir` recibe solo `historialTarea`.
- [ ] **Step 4: Suite completa y validate.**
- [ ] **Step 5: Commit** — `feat(router): fix rounds launched as builds become fix-large or fix-small by the task's first build`

---

### Task 4: Contexto en el pedido al clasificador y textos de talla de review

**Files:**
- Modify: `router/src/clasificadores/index.ts` (`PedidoClasificacion`), `protocolos.ts` (`pedidoSystemOne`), `systemone.ts`, `openai.ts`, `haiku.ts`, `preguntas.ts` (`textoParaHaiku`, `DESCRIPCION_TALLA_REVIEW`, `COMO_DECIDIR_TALLA_REVIEW`)
- Test: `router/tests/protocolos.test.ts`, `systemone.test.ts`, `openai.test.ts`, `haiku.test.ts`, `preguntas.test.ts`

**Interfaces:**
- Produces:
  - `PedidoClasificacion.contexto?: readonly string[]`.
  - `pedidoSystemOne(modelo, tarea, pregunta, contexto?: readonly string[])` → `state: { tarea }` o, con contexto no vacío, `state: { tarea, contexto: [...contexto] }`.
  - `textoParaHaiku(tarea, etiquetas, contexto?: readonly string[])` → con contexto no vacío agrega `\n\nContexto:\n- línea\n- línea` después de la línea `Tarea: …`.
  - `crearSystemOne`, `crearOpenAI` y `crearHaiku` pasan `p.contexto` a esas funciones.
  - Textos nuevos (verbatim):
    - `DESCRIPCION_TALLA_REVIEW['review-large']`: `Revisar un bloque, una feature, una fase, una integración, una rama o varias tareas; o la review de un build grande.`
    - `DESCRIPCION_TALLA_REVIEW['review-small']`: `Revisar una tarea de un plan, un fix o un cambio acotado; o la review de un build chico.`
    - `COMO_DECIDIR_TALLA_REVIEW`: `['El contexto dice qué build de la misma tarea corrió antes en la sesión: es la mejor pista de la talla.', 'Un rango de tareas, o una palabra de alcance (bloque, feature, fase, integración, rama) sin una tarea numerada, indican review-large.', 'Sin build ni alcance, decidí por la description y el largo del prompt.']`
  - `protocolos.ts` y `preguntas.ts` siguen sin imports de valor; `pedidoJev` (en `jev.ts`) no cambia de firma.

- [ ] **Step 1: Tests que fallan** — forma exacta del `state` con y sin contexto (sin contexto, el pedido es idéntico al de hoy: los tests de `jev.test.ts` no se tocan); el texto de Haiku con `Contexto:`; que System One, OpenAI y Haiku propagan el contexto (capturando el body o el texto en el fake); los textos nuevos de talla de review en `preguntas.test.ts`.
- [ ] **Step 2: Correr y ver que fallan.**
- [ ] **Step 3: Implementar.** Verificar desde Node: `node -e "import('./router/src/clasificadores/protocolos.ts').then(m=>console.log(JSON.stringify(m.pedidoSystemOne('m','t',{},['a']))))"` imprime el `state` con `contexto`.
- [ ] **Step 4: Suite completa y validate.**
- [ ] **Step 5: Commit** — `feat(router): classifiers accept a context, review-size question rewritten to use it`

---

### Task 5: Jev decide la talla de las reviews; se va la confirmación de familia

**Files:**
- Modify: `router/src/tallaReview.ts`, `router/src/decidir.ts`
- Test: `router/tests/tallaReview.test.ts`, `router/tests/decidir.test.ts`, `router/tests/register.test.ts` (los tests de "jev decide reviews por description" cambian)

**Interfaces:**
- Consumes (Task 3): `historialTarea`; (Task 4): `contexto`.
- Produces:
  - `contextoDeReview(descripcion: string, h: HistorialTarea | null | undefined): string[]` — las cuatro líneas del spec §2, verbatim:
    - `Build de la misma tarea en esta sesión: build-large (prompt 6.8k chars · 12 archivos)` (formato del largo igual que `textoResumen`) o `Build de la misma tarea en esta sesión: ninguno`;
    - `Rango de tareas en la description: <rango>` o `Rango de tareas en la description: ninguno`;
    - `Nombra una tarea numerada: sí` o `Nombra una tarea numerada: no`;
    - `Palabra de alcance en la description: <palabra>` o `Palabra de alcance en la description: ninguna`.
  - `ordenDeTalla(e)` — el orden de hoy **sin clasificador**: rango → primer build → alcance (sin tarea numerada) → `review-small` con motivo `sin build ni alcance → review-small`.
  - `tallaDeReview(e, clasificar, consultar: boolean)`:
    - `consultar` false (haiku o reglas como principal): el orden de hoy completo, como ahora (paso 4: el clasificador sin contexto, respaldo `review-small`).
    - `consultar` true (jev o local): calcula `ordenDeTalla`; llama al clasificador con `TALLAS_REVIEW` y `contexto: contextoDeReview(...)`. Si la respuesta es de `jev`/`local` sin `detalle` (no dudó), decide el clasificador con motivo `<fuente> → <talla> (<conf>)`, y si el orden decía otra talla agrega `el orden decía <talla> (<motivo del orden>)`. Si es del `respaldo` (dudó, falló o pasó el tope), decide el orden, con su motivo más `respaldo (<detalle>)`.
  - En `decidir`: el bloque `if (c.decideReviews && REVIEWS.includes(regla.tipo) …)` que consulta las 9 etiquetas **se elimina**; `revisarConClasificador` queda sin uso en producción (borrarlo con sus tests, o dejarlo si otro módulo lo usa: verificar con grep). `tallaDeReview` se llama con `consultar = c.decideReviews`. Actualizar el comentario de `Contexto.decideReviews`: "el principal (jev o local) decide la talla de las reviews".

- [ ] **Step 1: Tests que fallan**
  - `contextoDeReview` con y sin build, rango, tarea numerada y alcance (texto exacto).
  - Con `consultar` true y Jev seguro: decide Jev; con desacuerdo, aparece el motivo `el orden decía …`; con acuerdo, no.
  - Con Jev que duda (el clasificador del test devuelve `fuente: 'respaldo', detalle: 'jev dudó (0.55)'`): decide el orden con ambos motivos.
  - El clasificador recibe `contexto` con las cuatro líneas.
  - Con `consultar` false: comportamiento de hoy (los tests existentes de talla siguen pasando).
  - `decidir`: una `re-review` y una `review-final` por description **no** llaman al clasificador con `clasificador: jev`; una `review` lo llama **una sola vez** (para la talla).
  - `register.test.ts`: el test que esperaba `jev → review-final (0.95)` por la confirmación de familia pasa a esperar que la regla quede; ajustar a la nueva semántica.
- [ ] **Step 2: Correr y ver que fallan.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Suite completa y validate.**
- [ ] **Step 5: Commit** — `feat(router): the principal classifier decides review size with context; family re-check removed`

---

### Task 6: Casos de reviews recientes con contexto (`bench/extraer-reviews-v2.mjs`)

**Files:**
- Create: `bench/extraer-reviews-v2.mjs`, `bench/casos-review-v2.json` (generado)

**Interfaces:**
- Produces: `bench/casos-review-v2.json` = `{ generado, casos: [{ id, descripcion, resumen: { chars, archivos, pasos, mencionaSpec }, tarea, proyecto, contexto: [4 líneas], prompt_revisado: { tareas, archivos, lineas, alcance } }] }`, donde:
  - los casos son los subagentes de `~/.claude/projects/*/<sesión>/subagents/*.jsonl` cuyo `meta.description` es una review (regla `review` de `router/src/reglas.ts`, sin re-review ni review-final) en sesiones desde el 2026-10-15;
  - `resumen` sale de `resumir(prompt)` del primer mensaje de usuario del subagente (`router/src/resumen.ts`; Node lo importa si no tiene imports de valor sin extensión: si no puede, copiar la función con un aviso de divergencia como `bench/lib/politica.mjs`);
  - `contexto` se calcula con los subagentes **anteriores** de la misma sesión (sus `meta.description` y prompts), con la misma lógica y el mismo texto que `contextoDeReview` del router (la tarea con `tareaDe`, el primer build por las reglas y el resumen de su prompt);
  - `prompt_revisado` son números extraídos del prompt de la review para el etiquetador: cuántas tareas nombra, cuántos archivos y líneas menciona el diff (por ejemplo `N files changed, X insertions`), y si nombra bloque/feature/fase/integración/rama. Si no se encuentra un número, `null`;
  - **anonimización:** `proyecto` como `proyecto-a`, `proyecto-b`… por orden de aparición; en `descripcion`, reemplazar los nombres de proyecto y de cliente por la misma etiqueta usando la lista de nombres sensibles que ya usa `bench/extraer.mjs` (si existe esa lista; si no, el script recibe `--privados nombre1,nombre2` y el controller se los pasa). **Nunca** se guarda el prompt.
  - El script imprime solo conteos (casos por proyecto anonimizado, con y sin build previo) y escribe el JSON.

- [ ] **Step 1:** Escribir el script. Correrlo. Verificar a mano 5 casos (contexto y anonimización) y que `grep -i` de los nombres privados conocidos sobre el JSON no encuentra nada (el controller da la lista en el dispatch).
- [ ] **Step 2: Commit** — `feat(bench): recent review cases with the router context for review-size labeling` (el script y el JSON).

---

### Task 7: Medir Jev con contexto contra el orden (`bench/review-talla.mjs`)

Requiere `bench/etiquetas-review-v2.json` (lo produce el controller con un etiquetador Opus y lo valida el usuario antes de esta tarea).

**Files:**
- Modify: `bench/review-talla.mjs`, `bench/lib/politica.mjs`
- Output: `bench/corridas/<AAAA-MM-DD>-review-talla-v2.md`

**Interfaces:**
- Consumes (Task 4): `pedidoSystemOne(modelo, tarea, pregunta, contexto)`, `preguntaJev`; (Task 6): `casos-review-v2.json`.
- Produces:
  - `politica.mjs`: `ordenDeTallaSinClasificador(caso)` (rango → build del contexto → alcance sin tarea numerada → review-small) para los casos v2, que traen el contexto ya calculado.
  - `review-talla.mjs --v2`: sobre los casos v2 y sus etiquetas (todas y solo `seguro: true`) imprime y guarda: el orden de hoy; Jev sin contexto (umbral 0.7, respaldo el orden); Jev con contexto (ídem); y la matriz de confusión de cada uno. Además, Jev con contexto sobre las 225 viejas (calculando su contexto desde `casos.json` como hoy `pasosDeReview`).
  - **Esta tarea sí llama a la API real de Jev** (unas 60×2 + 225 llamadas, menos de un centavo). Concurrencia 1.
- [ ] **Step 1:** Implementar y correr. Pegar la tabla en el reporte.
- [ ] **Step 2: Commit** — `feat(bench): review size with Jev and the router context, on recent reviews` (scripts y la corrida `.md`; no las respuestas crudas si traen descriptions sin anonimizar).

**Compuerta (la decide el controller con la tabla):** si Jev con contexto acierta menos que el orden en las etiquetas v2 seguras, se revierte la tarea 5 (`git revert`), se documenta el resultado y se sigue con las docs de la parte 1 sola.

---

### Task 8: Docs

**Files:** `CHANGELOG.md` (*Unreleased*), `docs/how-it-works.md`, `docs/configuration.md`, `docs/benchmark.md`, `bench/README.md`

- Lo que hay que contar: `fix-large`/`fix-small` y sus opciones; la detección de rondas de arreglo y su motivo; el primer build; que el principal (jev o local) decide la talla de las reviews con contexto y el orden queda como respaldo y sombra (`el orden decía …`); que ya no re-chequea la familia; los resultados de la tarea 7 (o, si no pasó la compuerta, que se descartó y por qué); `extraer-reviews-v2.mjs` y `review-talla.mjs --v2`.
- Verificar cada afirmación contra el código. Sin rutas personales ni nombres privados.
- **Commit** — `docs: phase 8, fix rounds and review size by the classifier`

### Task 9: README

**Files:** `router/README.md`, `README.md`, `README.es.md`

- Tabla de task routing con `fix-large` (Opus · medium) y `fix-small` (Sonnet · high) en vez de `fix`; el bullet de reviews y el de "An optional classifier" para la nueva semántica; las opciones de `/config`.
- **Commit** — `docs(readme): fix sizes and review size by the classifier`

---

## Después del plan

1. Review final de rama con `revisor-final-opus-xhigh`.
2. Verificación en vivo headless: una secuencia build → review → "Implement" de la misma tarea, con el historial mostrando `fix-large` y el motivo de ronda.
3. Mergear a `main` con el OK del usuario; vault (ADR 0024, `como-decide-el-router`, bitácora).
