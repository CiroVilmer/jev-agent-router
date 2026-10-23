# Router de subagentes · fase 8: rondas de arreglo y talla de review por Jev

Extiende el [diseño de la fase 7](2026-10-14-router-fase-7-design.md) y el
[clasificador local](2026-10-15-selectores-self-hosted-design.md). Lo que no se nombra acá no cambia.

## Por qué

Relevamiento del 2026-10-22 sobre el historial del router (419 subagentes, 2026-10-09 al 2026-10-22)
y los transcripts de 515 subagentes:

- **Las rondas de arreglo se lanzan como builds.** De 87 rondas de arreglo, 55 (63%) se lanzaron como
  "Implement Task N" después de una review de esa tarea: Claude relanza al implementador con la misma
  description. El router las trata como un build nuevo:
  - 28 arreglos de builds grandes corrieron en sonnet·medium, ni siquiera en el escalón de `fix`;
  - 29 cambiaron la talla registrada de la tarea, y la talla de review se hereda del **último** build;
  - las métricas de rondas por tarea no las cuentan.
- **La confirmación de familia de Jev no aporta.** De 130 reviews por description, Jev se consultó en
  122 y nunca cambió el tipo: dijo lo mismo que la regla o dudó.
- **La talla de las reviews casi nunca la decide Jev.** De 52 reviews con talla, 42 la heredaron del
  build, 2 salieron por rango de tareas y Jev decidió 8. El usuario quiere que esa decisión sea de Jev.

## 1. Las rondas de arreglo

### Tipos

`fix` pasa a ser una familia, como `review`, y se resuelve en dos tallas:

| Tipo final | Base | Opción de `/config` |
| --- | --- | --- |
| `fix-large` | opus·medium | `modeloFixLarge` |
| `fix-small` | sonnet·high (el `fix` de hoy) | `modeloFixSmall` |

- `fix` sigue siendo un tipo de **clasificación** (reglas, Jev con 9 etiquetas, banco): no cambia.
- `modeloFix` queda como legado y aplica a las dos tallas si no se eligieron por separado, igual que
  `modeloReview`.
- `/router set fix X` fija las dos tallas. `fix-large` y `fix-small` se pueden fijar por separado. Un
  `fijados.fix` viejo se sigue respetando para las dos.
- El modo hot sube desde la base elegida, como en los demás tipos.

### Detección de una ronda de arreglo

Un subagente es una **ronda de arreglo** si las reglas dicen `build` y su tarea (`tareaDe`) ya tuvo
en la sesión una review (`review-large`, `review-small`, `review`) o una `re-review`. En ese caso:

- el tipo de clasificación pasa a `fix`, sin consultar al clasificador;
- motivo: `ronda de arreglo de Tarea 3 (ya revisada)`.

Una description que las reglas ya reconocen como `fix` ("Fix Task 3: …") sigue siendo `fix`.

### Talla del arreglo

Para todo `fix`, detectado o por regla:

1. Si la tarea tuvo un build en la sesión, la talla sale del **primer** build: `build-large` da
   `fix-large`, `build-small` da `fix-small`. Motivo: `talla del build de Tarea 3 (build-large)`.
2. Si no hay tarea o build: `fix-small`, sin motivo extra.

No consulta a ningún clasificador.

### El primer build

`tallaBuildDe` pasa a devolver la talla del **primer** build de la tarea, no del último. Así un build
registrado antes de esta fase (una ronda vieja) no cambia la talla de lo que viene después. Se usa
para la talla de las reviews (§2) y de los arreglos.

### Lo que necesita `decidir`

`EntradaDecision` cambia `tallaBuildDeTarea` por el **historial de la tarea**:

```ts
historialTarea?: {
  primerBuild: { tipo: 'build-large' | 'build-small'; chars: number; archivos: number } | null
  revisada: boolean   // hubo review-large, review-small, review o re-review de la tarea
} | null
```

`register.tsx` lo arma desde `subagentesAtom` (los subagentes de la sesión, en orden de spawn). Para
`chars` y `archivos` el `Subagente` guarda el resumen numérico del prompt de cada build. Un
`Subagente` viejo sin ese resumen vale como `chars: 0, archivos: 0`.

## 2. Jev decide la talla de las reviews

### Cuándo

Cuando el tipo de clasificación es `review` y el clasificador principal es `jev` (con key) o `local`
(configurado). Con `haiku` o `reglas`, la talla sigue el orden de hoy (rango → build → alcance →
clasificador o `review-small`).

### Se va la confirmación de familia

Si la regla dice `review`, `re-review` o `review-final`, queda eso: no se consulta al clasificador por
la familia. `decideReviews` cambia de significado: ahora dice si el principal decide la **talla** de
las reviews (jev o local). Los casos sin regla no cambian (9 etiquetas).

### La pregunta con contexto

`PedidoClasificacion` suma un campo opcional `contexto?: readonly string[]`: líneas de texto que el
clasificador recibe además de la tarea.

- **System One** (`jev`, `local` con `systemone`): `state: { tarea, contexto }`.
- **OpenAI** (`local` con `openai`) y **Haiku**: las líneas van en el texto, bajo `Contexto:`.

Para la talla de una review, `decidir` arma el contexto así (siempre las cuatro líneas):

- `Build de la misma tarea en esta sesión: build-large (prompt 6.8k chars · 12 archivos)` o
  `Build de la misma tarea en esta sesión: ninguno`;
- `Rango de tareas en la description: Tasks 3-5` o `… : ninguno`;
- `Nombra una tarea numerada: sí` o `no`;
- `Palabra de alcance en la description: feature` o `… : ninguna`.

Los textos de la pregunta de talla de review (`preguntas.ts`) se reescriben para usar el contexto:

- `review-large`: revisar un bloque, una feature, una fase, una integración, una rama o varias tareas;
  o la review de un build grande.
- `review-small`: revisar una tarea de un plan, un fix o un cambio acotado; o la review de un build
  chico.
- Cómo decidir: el build de la misma tarea es la mejor pista de la talla; un rango de tareas o un
  alcance amplio sin tarea numerada indican review-large; sin build ni alcance, decidir por la
  description y el largo del prompt.

`preguntas.ts` y `protocolos.ts` siguen sin imports de valor.

### Decisión

1. Se calcula siempre el **orden de hoy sin clasificador** (rango → build → alcance → `review-small`),
   con su motivo. Es gratis: no llama a nadie.
2. Se consulta al principal con 2 etiquetas y el contexto.
3. Con confianza ≥ su umbral (`jevUmbral` o `localUmbral`), decide el clasificador. Motivo:
   `jev → review-large (0.91)`.
4. Si duda, falla o pasa el tope, decide el orden. Motivo: el del orden, más el del clasificador
   (`jev dudó (0.55)`, `respaldo (tardó más de 1000 ms)`).

### Sombra en el historial

Cuando el clasificador decide y el orden decía otra talla, se agrega el motivo
`el orden decía review-small (talla del build de Tarea 3 (build-small))`. Así se ven en vivo los
desacuerdos sin otro mecanismo.

### Latencia

Una llamada por `review` con jev o local, la misma que hoy hace la confirmación de familia. Las
`re-review` y `review-final` por description dejan de llamar al clasificador.

## 3. Validación

### Etiquetas nuevas de talla de review

`bench/etiquetas-review-v2.json` y casos nuevos en `bench/casos-review-v2.json`:

- **Casos:** reviews (`review-large` y `review-small` en el historial) de sesiones desde el
  2026-10-15, tomadas de los transcripts. Objetivo: unas 60.
- **Por caso:** id, description anonimizada, resumen numérico del prompt, y el contexto que vio el
  router (build de la tarea con su talla y resumen, rango, tarea numerada, alcance), calculado desde
  los subagentes anteriores de la misma sesión.
- **Etiqueta independiente del build:** se juzga lo que la review efectivamente revisó, por su
  prompt: cuántas tareas cubre, cuántos archivos y líneas dice el diff, si es un bloque, una feature
  o una integración. `review-large` si cubre varias tareas, una feature o un bloque, o un diff de 10
  archivos o más o de más de ~400 líneas; si no, `review-small`.
- **Quién etiqueta:** un subagente Opus con ese criterio, que deja `seguro: false` cuando duda. El
  usuario valida las dudosas.
- **Anonimización:** como el banco actual (`proyecto-a`…), sin nombres privados ni rutas. El
  script de extracción imprime solo conteos.

### Medición

`bench/review-talla.mjs` mide, sobre las etiquetas nuevas (todas y solo seguras) y sobre las 225
viejas:

- el orden de hoy sin clasificador;
- Jev con contexto (umbral 0.7, respaldo el orden), con la pregunta armada como producción;
- Jev sin contexto, para ver cuánto aporta el contexto.

### Compuerta

La parte 2 se mergea solo si **Jev con contexto acierta al menos lo mismo que el orden de hoy** en
las etiquetas nuevas seguras. Si no llega, se mergea la parte 1 sola, y la parte 2 queda medida y
documentada como descartada.

### Tests

- Parte 1: secuencias reales anonimizadas. Por ejemplo, Implement Task 2 (build-large) → Review Task 2
  → Implement Task 2 → Re-review Task 2 da build-large → review-large → **fix-large** → re-review.
  Un "Fix Task 5" con build chico da `fix-small`; sin build, `fix-small`.
- Parte 1: `tallaBuildDe` usa el primer build.
- Parte 1: `/config` (`modeloFixLarge`, `modeloFixSmall`, `modeloFix` legado), `/router set fix`,
  `fijados.fix` viejo.
- Parte 2: el contexto que arma `decidir`; Jev decide con confianza; con duda o error decide el orden
  con ambos motivos; el motivo de desacuerdo; `re-review` y `review-final` no llaman al
  clasificador; con `haiku` y `reglas` el orden de hoy.
- Parte 2: `pedidoSystemOne` con `contexto` en el `state`; OpenAI y Haiku con `Contexto:` en el
  texto.

## Fuera de alcance

- Que Jev decida la talla de los arreglos (el primer build ya la da).
- Cambiar las reglas de la familia o los casos sin regla.
- Volver a etiquetar las 225 reviews viejas.

## Docs

CHANGELOG (*Unreleased*), `docs/how-it-works.md`, `docs/configuration.md`, `docs/benchmark.md`,
`router/README.md`, los README de la raíz (castellano e inglés) y, al cerrar, la vault (ADR 0024,
`como-decide-el-router`, bitácora).

## Enmienda (revisión final)

La detección de rondas por número de tarea chocaba con las sesiones que corren varios planes: cada
plan reinicia en "Task 1", y un "Implement Task 1" del plan B contaba como arreglo del plan A. Sobre
el historial real del router, de 67 rondas detectables 40 repetían la description exacta del primer
build de la tarea (rondas reales: el implementador relanzado) y 27 tenían otra description (un plan
nuevo que reusa el número). Por eso la premisa de las 55 rondas lanzadas como build mezclaba las dos.

Regla de **ciclos de tarea**, que reemplaza a "la tarea ya tuvo una review":

- `historialTareaDe` parte los subagentes de una tarea en ciclos, en orden de spawn. Un build
  (`build-large` o `build-small`) cuya description (sin espacios en los bordes) difiere de la del
  primer build del ciclo abre un ciclo nuevo. Los fix y las reviews pertenecen al ciclo en que caen.
- El historial devuelto es el del ciclo actual: `primerBuild`, `primeraDescripcion` (nuevo) y
  `revisada` (hay una review en ese ciclo).
- Una ronda de arreglo es: la regla dice `build`, el ciclo actual está revisado y la description del
  spawn es igual a `primeraDescripcion`. Con otra description es un build normal (lo dimensiona el
  clasificador) y abre un ciclo nuevo: no hereda la review del anterior.
- La talla de reviews y fixes sale del `primerBuild` del ciclo actual.
- `esRondaDeArreglo` es un predicado de tipo sobre `ResultadoRegla`, así `decidir` no necesita `regla!`.
