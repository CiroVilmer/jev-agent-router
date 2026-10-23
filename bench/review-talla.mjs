// Mide la talla de las reviews (review-large / review-small) contra bench/etiquetas-review.json:
// cuánto cubren el alcance y el build de la misma tarea y con qué acierto, Jev con las 2 etiquetas
// (sin umbral y con umbral 0.7) y la política completa de tallaDeReview simulada.
//   [JEV_API_KEY=…] node bench/review-talla.mjs
//   JEV_API_KEY=… node bench/review-talla.mjs --v2   (reviews recientes y viejas con el contexto del router; llama a Jev, concurrencia 1)
// Sin JEV_API_KEY no llama a Jev: la política simula el clasificador `reglas` (siempre review-small).
// Imprime la tabla y la guarda en bench/corridas/<AAAA-MM-DD>-review-talla.md.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { preguntaJev } from '../router/src/clasificadores/preguntas.ts'
import { pedidoSystemOne, leerSystemOne } from '../router/src/clasificadores/protocolos.ts'
import { textoResumen } from '../router/src/resumen.ts'
import { TALLAS_REVIEW as TALLAS, pasosDeReview, politicaTallaReview as politica, avisarSiDiverge, ordenDeTallaSinClasificador, contextoDeReviewVieja } from './lib/politica.mjs'

avisarSiDiverge()

const JEV_URL = 'https://api.typesafe.ai/v1/systemone'
const JEV_MODELO = 'jev-1.13.0'
const RESPALDO = 'review-small'
const UMBRAL = 0.7
const CONCURRENCIA = 3
const LIMITE_MS = 60_000

const aqui = path.dirname(fileURLToPath(import.meta.url))
const { casos } = JSON.parse(fs.readFileSync(path.join(aqui, 'casos.json'), 'utf8'))
const etiquetas = JSON.parse(fs.readFileSync(path.join(aqui, 'etiquetas.json'), 'utf8'))
const ref = JSON.parse(fs.readFileSync(path.join(aqui, 'etiquetas-review.json'), 'utf8'))

const reviews = pasosDeReview(casos, etiquetas, ref)
const sinRef = casos.filter(c => etiquetas[c.id]?.tipo === 'review' && !ref[c.id]).length

// --- Jev ---
const key = process.env.JEV_API_KEY

// --v2: Jev con y sin el contexto del router contra el orden, sobre las reviews recientes (etiquetas seguras)
// y sobre las viejas (con el contexto calculado desde casos.json). Concurrencia 1; el respaldo es el orden.
async function jevV2(tarea, contexto) {
  const inicio = Date.now()
  try {
    const cuerpo = pedidoSystemOne(JEV_MODELO, tarea, preguntaJev(TALLAS, !!contexto && contexto.length > 0), contexto)
    const r = await fetch(JEV_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(LIMITE_MS),
    })
    const texto = await r.text()
    if (!r.ok) return { tipo: null, confianza: 0, error: `HTTP ${r.status}` }
    return { ...leerSystemOne(texto, TALLAS, 'jev'), error: null }
  } catch (e) {
    return { tipo: null, confianza: 0, error: String(e?.message ?? e).split(key).join('***') }
  }
}
const pctV2 = (a, n) => (n ? `${((100 * a) / n).toFixed(1)}%` : '—')
const conUmbral = (j, orden) => (j.tipo && j.confianza >= UMBRAL ? j.tipo : orden)
function matriz(lista, f) {
  const m = {}
  for (const t of TALLAS) for (const p of TALLAS) m[`${t}|${p}`] = 0
  for (const x of lista) m[`${x.talla}|${f(x)}`]++
  const ok = lista.filter(x => f(x) === x.talla).length
  return [
    '| real \\ predicho | review-large | review-small |', '|---|---|---|',
    ...TALLAS.map(t => `| ${t} | ${m[`${t}|review-large`]} | ${m[`${t}|review-small`]} |`),
    '', `Acierto ${ok}/${lista.length} (${pctV2(ok, lista.length)}).`,
  ]
}
async function correrV2() {
  if (!key) { console.error('--v2 necesita JEV_API_KEY (llama a Jev).'); process.exit(1) }
  const v2 = JSON.parse(fs.readFileSync(path.join(aqui, 'casos-review-v2.json'), 'utf8')).casos
  const et2 = JSON.parse(fs.readFileSync(path.join(aqui, 'etiquetas-review-v2.json'), 'utf8'))
  const nuevos = v2.filter(c => et2[c.id] && !et2[c.id].excluir && et2[c.id].seguro === true).map(c => ({
    id: c.id, talla: et2[c.id].talla, tarea: textoResumen(c.descripcion, c.resumen), contexto: c.contexto, orden: ordenDeTallaSinClasificador(c),
  }))
  const viejos = casos
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => ref[c.id])
    .map(({ c, i }) => {
      const contexto = contextoDeReviewVieja(casos, etiquetas, i)
      return { id: c.id, talla: ref[c.id].talla, tarea: c.tarea, contexto, orden: ordenDeTallaSinClasificador({ contexto }) }
    })
  let n = 0
  const total2 = nuevos.length * 2 + viejos.length
  for (const x of nuevos) {
    x.sin = await jevV2(x.tarea, undefined)
    x.con = await jevV2(x.tarea, x.contexto)
    n += 2
    if (n % 20 === 0) console.log(`jev ${n}/${total2}`)
  }
  for (const x of viejos) {
    x.con = await jevV2(x.tarea, x.contexto)
    if (++n % 50 === 0) console.log(`jev ${n}/${total2}`)
  }
  const f = { orden: x => x.orden, sin: x => conUmbral(x.sin, x.orden), con: x => conUmbral(x.con, x.orden) }
  const acierto = (l, g) => l.filter(x => g(x) === x.talla).length
  const fila2 = (nombre, l, g) => `| ${nombre} | ${acierto(l, g)}/${l.length} (${pctV2(acierto(l, g), l.length)}) |`
  const errores = (l, k) => l.filter(x => x[k].error).length
  const bajo = (l, k) => l.filter(x => x[k].tipo && x[k].confianza < UMBRAL).length
  const nL = l => `${l.filter(x => x.talla === 'review-large').length} review-large, ${l.filter(x => x.talla === 'review-small').length} review-small`
  const lineas = [
    `# Talla de reviews con el contexto del router · ${new Date().toISOString()}`,
    '',
    `Jev ${JEV_MODELO}, umbral ${UMBRAL}; por debajo del umbral, con error o con tiempo agotado (${LIMITE_MS / 1000} s) decide el orden de hoy ` +
      '(rango → build → alcance sin tarea numerada → review-small). Concurrencia 1.',
    'Referencia: la talla del diff revisado. Recientes: bench/etiquetas-review-v2.json, solo las seguras. Viejas: bench/etiquetas-review.json.',
    '',
    `## Reviews recientes seguras (${nuevos.length}: ${nL(nuevos)})`,
    '',
    '| Medida | acierta |', '|---|---|',
    fila2('El orden de hoy', nuevos, f.orden),
    fila2(`Jev sin contexto (umbral ${UMBRAL}, respaldo el orden)`, nuevos, f.sin),
    fila2(`Jev con contexto (umbral ${UMBRAL}, respaldo el orden)`, nuevos, f.con),
    '',
    `Errores de Jev: sin contexto ${errores(nuevos, 'sin')}, con contexto ${errores(nuevos, 'con')}. Bajo el umbral: sin contexto ${bajo(nuevos, 'sin')}, con contexto ${bajo(nuevos, 'con')}.`,
    `Jev sin umbral (los errores caen al orden): sin contexto ${acierto(nuevos, x => x.sin.tipo ?? x.orden)}/${nuevos.length}, con contexto ${acierto(nuevos, x => x.con.tipo ?? x.orden)}/${nuevos.length}.`,
  ]
  for (const [nombre, g] of [['El orden de hoy', f.orden], ['Jev sin contexto', f.sin], ['Jev con contexto', f.con]]) lineas.push('', `### Matriz: ${nombre} (recientes)`, '', ...matriz(nuevos, g))
  const celdaJ = j => (j.tipo ? `${j.tipo} ${j.confianza.toFixed(2)}` : j.error)
  const dis = nuevos.filter(x => f.con(x) !== f.orden(x))
  lineas.push('', `Recientes donde Jev con contexto y el orden difieren (${dis.length}):`, '', '| id | real | orden | Jev con contexto | Jev sin contexto |', '|---|---|---|---|---|')
  for (const x of dis) lineas.push(`| ${x.id} | ${x.talla} | ${x.orden} | ${celdaJ(x.con)} | ${celdaJ(x.sin)} |`)
  lineas.push('', `## Reviews viejas (${viejos.length}: ${nL(viejos)})`, '',
    'El contexto sale de casos.json con las mismas cuatro líneas (el build: el más cercano anterior de la misma tarea). Las etiquetas manuales no están validadas.', '',
    '| Medida | acierta |', '|---|---|',
    fila2('El orden de hoy', viejos, f.orden),
    fila2(`Jev con contexto (umbral ${UMBRAL}, respaldo el orden)`, viejos, f.con),
    '', `Errores de Jev: ${errores(viejos, 'con')}. Bajo el umbral: ${bajo(viejos, 'con')}.`)
  for (const [nombre, g] of [['El orden de hoy', f.orden], ['Jev con contexto', f.con]]) lineas.push('', `### Matriz: ${nombre} (viejas)`, '', ...matriz(viejos, g))
  const texto = lineas.join('\n') + '\n'
  console.log(texto)
  const hoy = new Date()
  const dos = k => String(k).padStart(2, '0')
  const salida = path.join(aqui, 'corridas', `${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}-review-talla-v2.md`)
  fs.mkdirSync(path.dirname(salida), { recursive: true })
  fs.writeFileSync(salida, texto)
  console.log(`guardado: ${path.relative(process.cwd(), salida)}`)
}
if (process.argv.includes('--v2')) {
  await correrV2()
  process.exit(0)
}
const jev = new Map()
if (key) {
  const pregunta = preguntaJev(TALLAS)
  async function clasificar(c) {
    const inicio = Date.now()
    try {
      const r = await fetch(JEV_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: JEV_MODELO, state: { tarea: c.tarea }, questions: { tipo: pregunta } }),
        signal: AbortSignal.timeout(LIMITE_MS),
      })
      const ms = Date.now() - inicio
      if (!r.ok) return { tipo: null, confianza: null, ms, error: `HTTP ${r.status}` }
      const a = (await r.json()).answers?.tipo
      if (!a || typeof a.choice !== 'string' || !TALLAS.includes(a.choice)) return { tipo: null, confianza: null, ms, error: 'respuesta sin answers.tipo válido' }
      const confianza = typeof a.confidence === 'number' ? a.confidence : (a.probabilities?.[a.choice] ?? 0)
      return { tipo: a.choice, confianza, ms, error: null }
    } catch (e) {
      // Nunca se imprime la key.
      return { tipo: null, confianza: null, ms: Date.now() - inicio, error: String(e?.message ?? e).split(key).join('***') }
    }
  }
  let siguiente = 0
  async function trabajador() {
    while (siguiente < reviews.length) {
      const { c } = reviews[siguiente++]
      jev.set(c.id, await clasificar(c))
      if (jev.size % 50 === 0) console.log(`jev ${jev.size}/${reviews.length}`)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCIA }, trabajador))
}
const jevSin = id => jev.get(id)?.tipo ?? RESPALDO
const jevCon = id => {
  const j = jev.get(id)
  return j?.tipo && j.confianza >= UMBRAL ? j.tipo : RESPALDO
}

// --- Tabla ---
const pct = (a, n) => (n ? `${((100 * a) / n).toFixed(1)}%` : '—')
const celda = lista => {
  const ok = lista.filter(x => x.ok).length
  return lista.length ? `${ok}/${lista.length} (${pct(ok, lista.length)})` : '—'
}
const fila = (nombre, lista) => {
  const build = lista.filter(x => x.r.ref.fuente === 'build')
  const manual = lista.filter(x => x.r.ref.fuente === 'manual')
  return `| ${nombre} | ${lista.length} | ${celda(lista)} | ${celda(build)} | ${celda(manual)} |`
}
const medir = (lista, f) => lista.map(r => ({ r, ok: f(r) === r.ref.talla }))

const total = reviews.length
const nBuild = reviews.filter(r => r.ref.fuente === 'build').length
const nLarge = reviews.filter(r => r.ref.talla === 'review-large').length
const lineas = [
  `# Talla de reviews · ${new Date().toISOString()}`,
  '',
  `Referencia: bench/etiquetas-review.json, ${total} reviews (${nBuild} con fuente build y seguras, ${total - nBuild} manuales sin validar). ` +
    `${nLarge} review-large y ${total - nLarge} review-small.${sinRef ? ` ${sinRef} reviews de etiquetas.json sin etiqueta de talla.` : ''}`,
  '',
  'Columnas: casos que cubre la fila, acierto en esos casos, y el acierto partido por fuente de la etiqueta. ' +
    'La fila del build acierta por construcción en la fuente build (la etiqueta sale del mismo build): mide cobertura, no acierto.',
  '',
  '| Medida | cubre | acierta | fuente build | fuente manual |',
  '|---|---|---|---|---|',
]
const alcance = reviews.filter(r => r.rango || r.palabra)
lineas.push(fila('Alcance (rango, o palabra sin tarea numerada)', medir(alcance, () => 'review-large')))
lineas.push(fila('  solo rango de tareas', medir(reviews.filter(r => r.rango), () => 'review-large')))
lineas.push(fila('  solo palabra sin tarea numerada', medir(reviews.filter(r => !r.rango && r.palabra), () => 'review-large')))
lineas.push(fila('Build de la misma tarea', medir(reviews.filter(r => r.build), r => r.build)))
lineas.push(fila('Respaldo solo (siempre review-small)', medir(reviews, () => RESPALDO)))
if (key) {
  const errores = [...jev.values()].filter(j => j.error).length
  lineas.push(fila(`Jev 2 etiquetas, sin umbral (${errores} errores → ${RESPALDO})`, medir(reviews, r => jevSin(r.c.id))))
  lineas.push(fila(`Jev 2 etiquetas, umbral ${UMBRAL}`, medir(reviews, r => jevCon(r.c.id))))
}
lineas.push(fila('Política con clasificador reglas (respaldo)', medir(reviews, r => politica(r, () => RESPALDO).tipo)))
if (key) {
  lineas.push(fila('Política con Jev sin umbral', medir(reviews, r => politica(r, jevSin).tipo)))
  lineas.push(fila(`Política con Jev umbral ${UMBRAL}`, medir(reviews, r => politica(r, jevCon).tipo)))
  const llegan = reviews.filter(r => politica(r, jevCon).paso === 'clasificador')
  lineas.push(fila('  solo los que llegan al clasificador, Jev sin umbral', medir(llegan, r => jevSin(r.c.id))))
  lineas.push(fila(`  solo los que llegan al clasificador, Jev umbral ${UMBRAL}`, medir(llegan, r => jevCon(r.c.id))))
} else {
  lineas.push('', 'Sin JEV_API_KEY: no se llamó a Jev.')
}

// Por qué paso decide la política, y los casos donde falla (con el mejor clasificador disponible).
const clasif = key ? jevCon : () => RESPALDO
const pasos = {}
for (const r of reviews) pasos[politica(r, clasif).paso] = (pasos[politica(r, clasif).paso] ?? 0) + 1
lineas.push('', `Paso que decide en la política: ${Object.entries(pasos).map(([p, n]) => `${p} ${n}`).join(' · ')}.`)
const fallos = reviews.filter(r => politica(r, clasif).tipo !== r.ref.talla)
lineas.push('', `Fallos de la política${key ? ` con Jev umbral ${UMBRAL}` : ''} (${fallos.length}):`, '')
lineas.push('| id | description | referencia (fuente) | política | paso | Jev |', '|---|---|---|---|---|---|')
for (const r of fallos) {
  const p = politica(r, clasif)
  const j = jev.get(r.c.id)
  const jt = j ? (j.tipo ? `${j.tipo} ${j.confianza.toFixed(2)}` : j.error) : '—'
  lineas.push(`| ${r.c.id} | ${r.c.descripcion.replace(/\|/g, '/')} | ${r.ref.talla} (${r.ref.fuente}) | ${p.tipo} | ${p.paso} | ${jt} |`)
}

const texto = lineas.join('\n') + '\n'
console.log(texto)
const hoy = new Date()
const dos = n => String(n).padStart(2, '0')
const salida = path.join(aqui, 'corridas', `${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}-review-talla.md`)
fs.mkdirSync(path.dirname(salida), { recursive: true })
fs.writeFileSync(salida, texto)
console.log(`guardado: ${path.relative(process.cwd(), salida)}`)
