import type { Clasificador } from './clasificadores'
import { TALLAS_REVIEW } from './clasificadores'
import type { HistorialTarea } from './registro'
import { tareaDe } from './registro'
import { largoCorto, resumir } from './resumen'

const ALCANCE_AMPLIO = /\b(bloque|block|feature|fase|phase|integraci[oó]n|integration|rama|branch|merge)\b/i
// El segundo número no puede seguir con dígitos, letra ni decimal: "Task 3 - 2nd" y "Task 3 to 2.0" no son rangos.
const FIN = '(?!\\d|[a-z]|\\.\\d)'
// Una tarea numerada (la misma forma que lee tareaDe): con ella, las palabras sueltas no cuentan.
const TAREA_NUMERADA = /\b(?:task|tarea)s?\s+\d+[a-z]?|\bT\d+[a-z]?\b/i
const RANGOS = [
  new RegExp(`\\b(?:tasks?|tareas?)\\s+(\\d+)[a-z]?\\s*(?:-|–|a|to|y|and|,)\\s*(\\d+)${FIN}`, 'i'),
  new RegExp(`\\bT(\\d+)\\s*-\\s*T?(\\d+)${FIN}`, 'i'),
]

/** El texto de la description que nombra varias tareas (el segundo número mayor que el primero), o null. */
export function rangoDeTareas(descripcion: string): string | null {
  for (const re of RANGOS) {
    const m = re.exec(descripcion)
    if (m && Number(m[2]) > Number(m[1])) return m[0]
  }
  return null
}

/** La palabra de la description que nombra un alcance amplio (un bloque, una fase), o null. */
export function palabraDeAlcance(descripcion: string): string | null {
  return ALCANCE_AMPLIO.exec(descripcion)?.[0] ?? null
}

/** Lo que la description dice del alcance: un rango de tareas o una palabra de alcance, o null. */
export function alcanceDeReview(descripcion: string): string | null {
  return rangoDeTareas(descripcion) ?? palabraDeAlcance(descripcion)
}

type EntradaTalla = {
  descripcion: string
  prompt: string
  historialTarea?: HistorialTarea | null
}

type Talla = 'review-large' | 'review-small'
type Resultado = { tipo: Talla; motivos: string[] }

/** Las cuatro líneas que el clasificador lee junto con la description (spec §2). */
export function contextoDeReview(descripcion: string, h: HistorialTarea | null | undefined): string[] {
  const b = h?.primerBuild
  const build = b ? `${b.tipo} (prompt ${largoCorto(b.chars)} chars · ${b.archivos} archivos)` : 'ninguno'
  return [
    `Build de la misma tarea en esta sesión: ${build}`,
    `Rango de tareas en la description: ${rangoDeTareas(descripcion) ?? 'ninguno'}`,
    `Nombra una tarea numerada: ${TAREA_NUMERADA.test(descripcion) ? 'sí' : 'no'}`,
    `Palabra de alcance en la description: ${palabraDeAlcance(descripcion) ?? 'ninguna'}`,
  ]
}

type Orden = { tipo: Talla; motivo: string }

/** Un rango de tareas; el primer build de la tarea; las palabras de alcance (salvo con tarea numerada). Null si nada decide. */
function ordenSinResto(e: EntradaTalla): Orden | null {
  const rango = rangoDeTareas(e.descripcion)
  if (rango !== null) return { tipo: 'review-large', motivo: `talla por alcance (${rango})` }
  const build = e.historialTarea?.primerBuild?.tipo
  if (build) {
    const tipo = build === 'build-large' ? 'review-large' : 'review-small'
    return { tipo, motivo: `talla del build de ${tareaDe(e.descripcion) ?? 'la tarea'} (${build})` }
  }
  if (!TAREA_NUMERADA.test(e.descripcion)) {
    const palabra = palabraDeAlcance(e.descripcion)
    if (palabra !== null) return { tipo: 'review-large', motivo: `talla por alcance (${palabra})` }
  }
  return null
}

/** El orden de hoy sin clasificador: lo de arriba y, si nada decide, review-small. */
export function ordenDeTalla(e: EntradaTalla): Orden {
  return ordenSinResto(e) ?? { tipo: 'review-small', motivo: 'sin build ni alcance → review-small' }
}

const confianzaDe = (c: number | undefined) => (c === undefined ? '' : ` (${c.toFixed(2)})`)

/**
 * La talla de una review. Sin `consultar` (haiku o reglas como principal): el orden de hoy, y si no alcanza, el
 * clasificador sin contexto. Con `consultar` (jev o local como principal): el clasificador decide con el contexto;
 * si duda, falla o pasa el tope, decide el orden.
 */
export async function tallaDeReview(e: EntradaTalla, clasificar: Clasificador, consultar: boolean): Promise<Resultado> {
  const resumen = resumir(e.prompt)
  if (!consultar) {
    const previo = ordenSinResto(e)
    if (previo !== null) return { tipo: previo.tipo, motivos: [previo.motivo] }
    const cl = await clasificar({ descripcion: e.descripcion, resumen, etiquetas: TALLAS_REVIEW })
    const detalle = cl.detalle ? ` (${cl.detalle})` : ''
    const valido = TALLAS_REVIEW.includes(cl.tipo)
    const tipo = cl.tipo === 'review-large' ? 'review-large' : 'review-small'
    return { tipo, motivos: [`${cl.fuente}${detalle} → ${cl.tipo}${confianzaDe(cl.confianza)}${valido ? '' : ': queda review-small'}`] }
  }
  const orden = ordenDeTalla(e)
  const cl = await clasificar({ descripcion: e.descripcion, resumen, etiquetas: TALLAS_REVIEW, contexto: contextoDeReview(e.descripcion, e.historialTarea) })
  if (cl.fuente === 'respaldo') return { tipo: orden.tipo, motivos: [orden.motivo, cl.detalle ? `respaldo (${cl.detalle})` : 'respaldo'] }
  if (cl.detalle !== undefined || !TALLAS_REVIEW.includes(cl.tipo))
    return { tipo: orden.tipo, motivos: [orden.motivo, `${cl.fuente} → ${cl.tipo}${confianzaDe(cl.confianza)}: queda el orden`] }
  const tipo = cl.tipo as Talla
  const motivos = [`${cl.fuente} → ${tipo}${confianzaDe(cl.confianza)}`]
  if (orden.tipo !== tipo) motivos.push(`el orden decía ${orden.tipo} (${orden.motivo})`)
  return { tipo, motivos }
}
