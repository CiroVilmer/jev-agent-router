// Casos de reviews recientes con el contexto que vería el router, para etiquetar a mano la talla.
// Lee los subagentes de ~/.claude/projects/*/<sesión>/subagents/agent-*.jsonl (+ .meta.json), desde 2026-10-15.
// Guarda la description anonimizada y números del prompt, nunca el prompt.
//   node bench/extraer-reviews-v2.mjs [--proyectos RUTA] [--desde 2026-10-15] [--indice RUTA] (--privados a,b,c | --privados-archivo RUTA)
// --indice escribe { id: ruta absoluta del transcript } fuera del repo, para leer cada review al etiquetar.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { clasificarPorReglas } from '../router/src/reglas.ts'
import { tareaDe } from '../router/src/registro.ts'
import { resumir, largoCorto, tamanoPorRespaldo } from '../router/src/resumen.ts'

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d }
const base = arg('--proyectos', path.join(os.homedir(), '.claude', 'projects'))
const desde = Date.parse(arg('--desde', '2026-10-15'))
const repo = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const fueraDelRepo = (flag, ruta) => {
  const rel = path.relative(repo, path.resolve(ruta))
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    console.error(`ERROR: ${flag} no puede apuntar dentro del repositorio.`)
    process.exit(1)
  }
}
const indice = arg('--indice', null)
if (indice !== null) fueraDelRepo('--indice', indice)
// Los nombres privados nunca van en el código: se pasan por flag o por un archivo fuera del repo.
const lineaPrivados = arg('--privados', null)
const archivoPrivados = arg('--privados-archivo', null)
if (archivoPrivados !== null) fueraDelRepo('--privados-archivo', archivoPrivados)
const PRIVADOS = [
  ...(lineaPrivados ? lineaPrivados.split(',') : []),
  ...(archivoPrivados ? fs.readFileSync(archivoPrivados, 'utf8').split(/\r?\n/) : []),
].map(n => n.trim()).filter(Boolean)
if (!PRIVADOS.length) {
  console.error('Uso: node bench/extraer-reviews-v2.mjs (--privados a,b,c | --privados-archivo RUTA) [--proyectos RUTA] [--desde AAAA-MM-DD] [--indice RUTA]')
  console.error('Los nombres de proyectos y clientes privados son obligatorios para anonimizar; --privados-archivo va fuera del repo, un nombre por línea.')
  process.exit(1)
}
// Usuario y rutas personales: se leen del sistema, no del código.
const PERSONALES = [os.userInfo().username, os.homedir(), os.homedir().replaceAll('\\', '/'), 'C:/Users', 'C:\\Users']

// Copiado de router/src/tallaReview.ts (Node no lo puede importar: sus imports no llevan extensión).
const ALCANCE_AMPLIO = /\b(bloque|block|feature|fase|phase|integraci[oó]n|integration|rama|branch|merge)\b/i
const FIN = '(?!\\d|[a-z]|\\.\\d)'
const TAREA_NUMERADA = /\b(?:task|tarea)s?\s+\d+[a-z]?|\bT\d+[a-z]?\b/i
const RANGOS_TXT = [
  String.raw`\b(?:tasks?|tareas?)\s+(\d+)[a-z]?\s*(?:-|–|a|to|y|and|,)\s*(\d+)`,
  String.raw`\bT(\d+)\s*-\s*T?(\d+)`,
]
const RANGOS = RANGOS_TXT.map(t => new RegExp(t + FIN, 'i'))
const rangoDeTareas = d => { for (const re of RANGOS) { const m = re.exec(d); if (m && Number(m[2]) > Number(m[1])) return m[0] } return null }
const palabraDeAlcance = d => ALCANCE_AMPLIO.exec(d)?.[0] ?? null
const PLANTILLAS = [
  '`Build de la misma tarea en esta sesión: ${build}`',
  "`Rango de tareas en la description: ${rangoDeTareas(descripcion) ?? 'ninguno'}`",
  "`Nombra una tarea numerada: ${TAREA_NUMERADA.test(descripcion) ? 'sí' : 'no'}`",
  "`Palabra de alcance en la description: ${palabraDeAlcance(descripcion) ?? 'ninguna'}`",
  '`${b.tipo} (prompt ${largoCorto(b.chars)} chars · ${b.archivos} archivos)` : \'ninguno\'',
]
function avisarSiDiverge() {
  const fuente = fs.readFileSync(fileURLToPath(new URL('../router/src/tallaReview.ts', import.meta.url)), 'utf8')
  const doble = t => t.replace(/\\/g, '\\\\')
  const esperados = {
    ALCANCE_AMPLIO: `/${ALCANCE_AMPLIO.source}/i`,
    TAREA_NUMERADA: `/${TAREA_NUMERADA.source}/i`,
    FIN: `'${doble(FIN)}'`,
    'RANGOS[0]': '`' + doble(RANGOS_TXT[0]) + '${FIN}`',
    'RANGOS[1]': '`' + doble(RANGOS_TXT[1]) + '${FIN}`',
  }
  PLANTILLAS.forEach((p, i) => { esperados[`línea ${i}`] = p })
  for (const [nombre, texto] of Object.entries(esperados))
    if (!fuente.includes(texto)) console.warn(`AVISO: ${nombre} cambió en router/src/tallaReview.ts; actualizá la copia en bench/extraer-reviews-v2.mjs.`)
}
avisarSiDiverge()

// Igual que contextoDeReview del router, con el primer build como { tipo, chars, archivos } o null.
function contextoDeReview(descripcion, b) {
  const build = b ? `${b.tipo} (prompt ${largoCorto(b.chars)} chars · ${b.archivos} archivos)` : 'ninguno'
  return [
    `Build de la misma tarea en esta sesión: ${build}`,
    `Rango de tareas en la description: ${rangoDeTareas(descripcion) ?? 'ninguno'}`,
    `Nombra una tarea numerada: ${TAREA_NUMERADA.test(descripcion) ? 'sí' : 'no'}`,
    `Palabra de alcance en la description: ${palabraDeAlcance(descripcion) ?? 'ninguna'}`,
  ]
}
// Las primeras líneas alcanzan (el timestamp y el primer mensaje de usuario); no se lee el transcript entero.
function cabeza(jsonl) {
  const fd = fs.openSync(jsonl, 'r')
  try {
    const buf = Buffer.alloc(2 * 1024 * 1024)
    return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0))
  } finally { fs.closeSync(fd) }
}

function leerSub(jsonl) {
  const meta = JSON.parse(fs.readFileSync(jsonl.replace(/\.jsonl$/, '.meta.json'), 'utf8'))
  let ts = null, prompt = null
  for (const linea of cabeza(jsonl).split('\n')) {
    if (!linea) continue
    let o; try { o = JSON.parse(linea) } catch { continue }
    if (ts === null && o.timestamp) ts = Date.parse(o.timestamp)
    if (prompt === null && o.type === 'user') {
      const c = o.message?.content
      prompt = typeof c === 'string' ? c : (c ?? []).filter(x => x?.type === 'text').map(x => x.text).join('\n')
    }
    if (ts !== null && prompt !== null) break
  }
  if (ts === null || prompt === null || !meta.description) return null
  return { jsonl, descripcion: meta.description, agentType: meta.agentType ?? 'general-purpose', ts, prompt }
}

// Solo números y una palabra corta: nunca texto del prompt.
function numerosDelPrompt(p) {
  const tareas = new Set()
  for (const m of p.matchAll(/\b(?:tasks?|tareas?)\s+(\d+)[a-z]?(?:\s*(?:-|–|to|a|and|y|,)\s*(\d+))?|\bT(\d+)\b/gi)) {
    const a = Number(m[1] ?? m[3])
    tareas.add(a)
    if (m[2] && Number(m[2]) > a) tareas.add(Number(m[2]))
  }
  const f = /(\d+)\s+files?\s+changed/i.exec(p)
  const ins = /(\d+)\s+insertions?\(\+\)/i.exec(p)
  const del = /(\d+)\s+deletions?\(-\)/i.exec(p)
  return {
    tareas: tareas.size || null,
    archivos: f ? Number(f[1]) : null,
    lineas: ins || del ? Number(ins?.[1] ?? 0) + Number(del?.[1] ?? 0) : null,
    alcance: palabraDeAlcance(p)?.toLowerCase() ?? null,
  }
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const proyectos = new Map() // carpeta -> etiqueta
const nombreCorto = dir => dir.replace(/^C--Users-[^-]+-Documents-GitHub-/, '')

let saltados = 0 // subagentes cuyo meta o primer mensaje no se pudo leer
const crudos = []
for (const dir of fs.readdirSync(base).sort()) {
  if (dir.includes('scratch-workspaces')) continue
  const carpeta = path.join(base, dir)
  if (!fs.statSync(carpeta).isDirectory()) continue
  for (const sesion of fs.readdirSync(carpeta)) {
    const subdir = path.join(carpeta, sesion, 'subagents')
    if (!fs.existsSync(subdir)) continue
    const subs = []
    for (const f of fs.readdirSync(subdir).filter(f => /^agent-.*\.jsonl$/.test(f)))
      try { const s = leerSub(path.join(subdir, f)); if (s) subs.push(s); else saltados++ } catch { saltados++ }
    subs.sort((a, b) => a.ts - b.ts)
    if (!subs.length || subs[0].ts < desde) continue
    subs.forEach((s, i) => {
      if (clasificarPorReglas(s.descripcion, s.agentType)?.tipo !== 'review') return
      const tarea = tareaDe(s.descripcion)
      let build = null
      if (tarea)
        for (const p of subs.slice(0, i)) {
          if (clasificarPorReglas(p.descripcion, p.agentType)?.tipo === 'build' && tareaDe(p.descripcion) === tarea) {
            const rb = resumir(p.prompt)
            build = { tipo: tamanoPorRespaldo(rb), chars: rb.chars, archivos: rb.archivos }
            break
          }
        }
      if (!proyectos.has(dir)) proyectos.set(dir, `proyecto-${String.fromCharCode(97 + proyectos.size)}`)
      crudos.push({ dir, jsonl: s.jsonl, descripcion: s.descripcion, tarea, resumen: resumir(s.prompt), build, prompt_revisado: numerosDelPrompt(s.prompt) })
    })
  }
}

// Anonimización: los nombres privados y las carpetas de proyecto se reemplazan por la etiqueta del proyecto.
const nombres = new Set(PRIVADOS)
for (const d of proyectos.keys()) { const n = nombreCorto(d); if (n.length >= 4) nombres.add(n) }
const dirsLargas = [...proyectos.keys()].sort((a, b) => b.length - a.length)
const lista = [...nombres].sort((a, b) => b.length - a.length)
const reNombres = new RegExp(lista.map(esc).join('|'), 'gi')
const anon = (s, etiqueta) => {
  for (const d of dirsLargas) s = s.replaceAll(d, etiqueta)
  return s.replace(reNombres, etiqueta)
}

const casos = crudos.map((c, i) => {
  const proyecto = proyectos.get(c.dir)
  const descripcion = anon(c.descripcion, proyecto)
  return {
    id: `r${String(i + 1).padStart(3, '0')}`,
    descripcion,
    resumen: c.resumen,
    tarea: c.tarea ? anon(c.tarea, proyecto) : null,
    proyecto,
    contexto: contextoDeReview(descripcion, c.build),
    prompt_revisado: c.prompt_revisado,
  }
})

// Si los casos no cambiaron, se conserva `generado` para que el archivo quede idéntico.
let generado = new Date().toISOString()
try {
  const previo = JSON.parse(fs.readFileSync(new URL('./casos-review-v2.json', import.meta.url), 'utf8'))
  if (JSON.stringify(previo.casos) === JSON.stringify(casos)) generado = previo.generado
} catch { /* sin archivo previo */ }
const salida = JSON.stringify({ generado, casos }, null, 1) + '\n'
const prohibidos = [...PRIVADOS, ...lista, ...PERSONALES]
if (prohibidos.some(p => salida.toLowerCase().includes(p.toLowerCase()))) {
  console.error('ERROR: la salida todavía contiene un nombre privado o una ruta personal; no se escribió el JSON.')
  process.exit(1)
}
fs.writeFileSync(new URL('./casos-review-v2.json', import.meta.url), salida)

if (indice !== null) {
  fs.mkdirSync(path.dirname(path.resolve(indice)), { recursive: true })
  fs.writeFileSync(indice, JSON.stringify(Object.fromEntries(casos.map((c, i) => [c.id, path.resolve(crudos[i].jsonl)])), null, 1) + '\n')
}

console.log(`${casos.length} casos de review desde ${arg('--desde', '2026-10-15')} (${saltados} subagentes saltados por meta o mensaje ilegible)`)
for (const [p, cs] of Object.entries(Object.groupBy(casos, c => c.proyecto))) {
  const con = cs.filter(c => !c.contexto[0].endsWith('ninguno')).length
  console.log(`${p}: ${cs.length} casos · con build previo ${con} · sin ${cs.length - con}`)
}
