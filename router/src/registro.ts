// bench/linea-base.mjs importa este archivo directo desde Node: dejá solo `import type` arriba.
import type { Subagente, Tipo } from '../types'

export function tareaDe(descripcion: string): string | null {
  const m = descripcion.match(/\b(?:task|tarea)s?\s+(\d+[a-z]?)/i) ?? descripcion.match(/\bT(\d+[a-z]?)\b/)
  if (m) return `Tarea ${m[1]}`
  // Sin número de tarea: "v2: kubernetes" y "verif: kubernetes" son la misma unidad de trabajo.
  const p = descripcion.replace(/\[pin\]/gi, '').match(/^\s*([^\s:]+(?:\s+[^\s:]+)?)\s*:\s*(\S.*?)\s*$/)
  if (!p || p[1]!.length > 30) return null
  return p[2]!.toLowerCase().slice(0, 60)
}

/** La talla del primer build de la tarea (build-large o build-small), o null si no hay tarea o build. */
export function tallaBuildDe(subs: readonly Subagente[], tarea: string | null): 'build-large' | 'build-small' | null {
  return historialTareaDe(subs, tarea)?.primerBuild?.tipo ?? null
}

export type HistorialTarea = {
  primerBuild: { tipo: 'build-large' | 'build-small'; chars: number; archivos: number } | null
  /** La description (sin espacios en los bordes) del primer build del ciclo, o null sin build. */
  primeraDescripcion: string | null
  revisada: boolean
}

const REVIEWS: readonly Tipo[] = ['review', 'review-large', 'review-small', 're-review']

/**
 * El historial del ciclo actual de la tarea. Una sesión puede correr varios planes que reinician en "Task 1":
 * un build con otra description que la del primer build del ciclo abre un ciclo nuevo. Los fix (una ronda
 * queda registrada como fix) y las reviews pertenecen al ciclo en que caen. Null sin tarea.
 */
export function historialTareaDe(subs: readonly Subagente[], tarea: string | null): HistorialTarea | null {
  if (!tarea) return null
  let build: Subagente | null = null
  let revisada = false
  for (const s of subs) {
    if (s.tarea !== tarea) continue
    if (s.tipo === 'build-large' || s.tipo === 'build-small') {
      if (!build || s.descripcion.trim() !== build.descripcion.trim()) {
        build = s
        revisada = false
      }
    } else if (s.tipo !== null && REVIEWS.includes(s.tipo)) {
      revisada = true
    }
  }
  return {
    primerBuild: build ? { tipo: build.tipo as 'build-large' | 'build-small', chars: build.resumen?.chars ?? 0, archivos: build.resumen?.archivos ?? 0 } : null,
    primeraDescripcion: build ? build.descripcion.trim() : null,
    revisada,
  }
}

export type ResumenTarea = {
  tarea: string
  pasos: { tipo: Tipo | null; terminado: boolean }[]
  rondas: number
  minutos: number
  activa: boolean
}

export function agruparPorTarea(subs: readonly Subagente[], ahora: number): ResumenTarea[] {
  const grupos = new Map<string, Subagente[]>()
  for (const s of subs) if (s.tarea) grupos.set(s.tarea, [...(grupos.get(s.tarea) ?? []), s])
  return [...grupos].map(([tarea, lista]) => {
    const activa = lista.some(s => s.fin === null)
    const inicio = Math.min(...lista.map(s => s.inicio))
    const fin = activa ? ahora : Math.max(...lista.map(s => s.fin ?? ahora))
    return {
      tarea,
      pasos: lista.map(s => ({ tipo: s.tipo, terminado: s.fin !== null })),
      rondas: lista.filter(s => s.tipo === 're-review').length,
      minutos: Math.round((fin - inicio) / 60_000),
      activa,
    }
  })
}

export type MetricasSesion = {
  reviewsEnOpus: number | null
  rondasPorTarea: number | null
  minutosPorTarea: number | null
  reasignados: number
  total: number
}

const REVISIONES: readonly (Tipo | null)[] = ['review', 'review-large', 'review-small', 'review-final', 're-review']

/** Mediana; con cantidad par, el promedio de los dos del medio. */
export function mediana(xs: readonly number[]): number | null {
  if (!xs.length) return null
  const o = [...xs].sort((a, b) => a - b)
  const m = Math.floor(o.length / 2)
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2
}

export function metricasDe(subs: readonly Subagente[], ahora: number): MetricasSesion {
  const revisiones = subs.filter(s => REVISIONES.includes(s.tipo))
  const enOpus = revisiones.filter(s => (s.escalon ? s.escalon.modelo === 'opus' : /opus/i.test(s.modeloEfectivo ?? s.pedido))).length
  const tareas = agruparPorTarea(subs, ahora)
  const revisadas = tareas.filter(t => t.pasos.some(p => p.tipo === 'review' || p.tipo === 'review-large' || p.tipo === 'review-small'))
  const terminadas = tareas.filter(t => !t.activa)
  const promedio = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  return {
    reviewsEnOpus: revisiones.length ? enOpus / revisiones.length : null,
    rondasPorTarea: promedio(revisadas.map(t => t.rondas)),
    minutosPorTarea: mediana(terminadas.map(t => t.minutos)),
    reasignados: subs.filter(s => s.reasignado).length,
    total: subs.length,
  }
}
