import type { Tipo } from '../types'
import { ultimosDias, type Registro } from './historial'
import { fechaLocal } from './historialMarkdown'
import { sinPin } from './overrides'
import { brazoDeRegistro, type Pruebas, type Prueba } from './pruebas'
import { mediana } from './registro'
import { TIPOS_FINALES } from './taxonomia'

// Puro: arma el texto de `/router compare`, que dice qué rindió cada modelo y esfuerzo con los
// subagentes que ya corrieron. Leer el store lo hace hooks/register.tsx.

/** Días que mira `/router compare` cuando no se dicen. */
export const DIAS_COMPARAR = 30
/** Un arreglo cuenta si llegó dentro de este plazo: horas después, otro plan puede volver a usar "Task 1". */
const PLAZO_ARREGLO_MS = 6 * 3_600_000

const esReview = (t: Tipo | null) => t === 'review' || t === 'review-large' || t === 'review-small' || t === 'review-final' || t === 're-review'

/** Sirve para comparar: se sabe qué corrió y llegó a responder. */
const midio = (r: Registro) => r.tipo !== null && r.modeloReal !== undefined && !r.cortado
const esPin = (r: Registro) => r.motivos?.[0]?.startsWith('[pin]') === true
/** Cuándo terminó su trabajo original, sin contar lo que hizo al retomarlo. */
const finOriginal = (r: Registro) => r.primerFin ?? r.fin

/**
 * Si después hizo falta arreglar algo de la tarea: un `fix`, el que la construyó retomado tras una
 * review o, para un build, el mismo pedido lanzado de nuevo. Para un build que nadie revisó ni volvió a
 * lanzar, null: que no haya arreglo no dice nada.
 */
export function huboArreglo(r: Registro, todos: readonly Registro[]): boolean | null {
  const build = r.tipo === 'build-large' || r.tipo === 'build-small'
  if (r.tarea === null || (!build && !esReview(r.tipo))) return null
  const dela = todos.filter(x => x.sesion === r.sesion && x.tarea === r.tarea)
  const desde = finOriginal(r)
  const enPlazo = (t: number) => t > desde && t <= desde + PLAZO_ARREGLO_MS
  if (build) {
    const pedido = (x: Registro) => sinPin(x.descripcion ?? '')
    const relanzado = (x: Registro) => x !== r && (x.tipo === 'build-large' || x.tipo === 'build-small') && pedido(x) !== '' && pedido(x) === pedido(r) && enPlazo(x.inicio)
    if (dela.some(relanzado)) return true
    // Una review cortada no revisó. Un arreglo o un relanzamiento cortado sí cuenta: hacía falta.
    if (!dela.some(x => esReview(x.tipo) && !x.cortado && enPlazo(finOriginal(x)))) return null
  }
  return dela.some(x => (x.tipo === 'fix' && enPlazo(x.inicio)) || (x.arreglos ?? []).some(enPlazo))
}

/** `claude-opus-5-6` → `opus 5.6`. */
export function nombreModelo(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|$)/.exec(id)
  return m ? `${m[1]} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id
}

export type Fila = { tipo: Tipo; corrio: string; n: number; salida: number | null; minutos: number | null; arreglos: number; medidos: number }

/**
 * Una fila por tipo, modelo que respondió y esfuerzo que salió, con los `[pin]` aparte. `todos` es donde
 * se buscan los arreglos.
 */
export function filasDe(registros: readonly Registro[], todos: readonly Registro[] = registros): Fila[] {
  const grupos = new Map<string, Registro[]>()
  for (const r of registros) {
    if (!midio(r)) continue
    const clave = `${r.tipo}|${nombreModelo(r.modeloReal!)}${r.esfuerzoReal === undefined ? '' : `·${r.esfuerzoReal}`}${esPin(r) ? ' [pin]' : ''}`
    grupos.set(clave, [...(grupos.get(clave) ?? []), r])
  }
  return [...grupos]
    .map(([clave, lista]): Fila => {
      const medidos = lista.map(r => huboArreglo(r, todos)).filter(x => x !== null)
      const ms = mediana(lista.flatMap(r => r.trabajoMs ?? []))
      return {
        tipo: lista[0]!.tipo!,
        corrio: clave.slice(clave.indexOf('|') + 1),
        n: lista.length,
        salida: mediana(lista.flatMap(r => r.tokens?.salida ?? [])),
        minutos: ms === null ? null : ms / 60_000,
        arreglos: medidos.filter(Boolean).length,
        medidos: medidos.length,
      }
    })
    .sort((x, y) => TIPOS_FINALES.indexOf(x.tipo) - TIPOS_FINALES.indexOf(y.tipo) || y.n - x.n || x.corrio.localeCompare(y.corrio))
}

const corto = (x: number) => String(Number(x.toFixed(x < 10 ? 1 : 0)))

function lineaFila(titulo: string, f: Fila): string {
  const partes = [titulo, f.corrio, `${f.n} ${f.n === 1 ? 'caso' : 'casos'}`]
  if (f.salida !== null) partes.push(`${f.salida >= 1000 ? `${corto(f.salida / 1000)}k` : corto(f.salida)} de salida`)
  if (f.minutos !== null) partes.push(`${corto(f.minutos)} min`)
  if (f.medidos > 0) partes.push(`arreglo después ${f.arreglos} de ${f.medidos}`)
  return partes.join(' · ')
}

/** El texto de `/router compare [days]`. Lo que sorteó una prueba en curso se compara además aparte. */
export function comparar(registros: readonly Registro[], ahora: number, dias: number, pruebas: Pruebas): string {
  const rango = dias === 1 ? 'del último día' : `de los últimos ${dias} días`
  const delRango = ultimosDias(registros, ahora, dias)
  const enRango = delRango.filter(midio)
  if (enRango.length === 0)
    return `Router: todavía no hay subagentes con el modelo real guardado ${dias === 1 ? 'en el último día' : `en los últimos ${dias} días`}. Se guardan desde esta versión.`
  const cortados = delRango.filter(r => r.cortado).length
  // La poda por cantidad puede llegar antes que los días pedidos: se dice desde cuándo hay datos.
  const desde = `hay datos desde el ${fechaLocal(Math.min(...enRango.map(r => r.inicio)))}`
  const aclaracion = cortados ? `${desde}; ${cortados} ${cortados === 1 ? 'cortado no cuenta' : 'cortados no cuentan'}` : desde
  const lineas = [
    `Router: ${enRango.length} ${enRango.length === 1 ? 'subagente' : 'subagentes'} ${rango}, por el modelo y el esfuerzo que corrieron (${aclaracion})`,
    '',
    ...filasDe(enRango, registros).map(f => lineaFila(f.tipo, f)),
  ]
  for (const [tipo, p] of Object.entries(pruebas) as [Tipo, Prueba][]) {
    const lado = (l: 'A' | 'B') => filasDe(enRango.filter(r => r.tipo === tipo && brazoDeRegistro(r, p) === l), registros).map(f => lineaFila(l, f))
    const filas = [...lado('A'), ...lado('B')]
    lineas.push('', `Prueba de ${tipo}`, ...(filas.length ? [...filas, 'Se reparten al azar, así que se pueden comparar. Con menos de 30 casos por lado, una diferencia puede ser suerte.'] : ['Todavía sin casos.']))
  }
  lineas.push(
    '',
    'Salida y minutos son medianas. "Arreglo después": en un build, menos es mejor; en una review, cuántas encontraron algo.',
    'Estas filas no comparan tareas parejas: a cada escalón le tocó otro trabajo. Para elegir entre dos, usá /router ab.',
  )
  return lineas.join('\n')
}
