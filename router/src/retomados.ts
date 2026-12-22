import type { Subagente, Tipo } from '../types'
import type { Registro } from './historial'
import { parseEscalon } from './taxonomia'

// Claude Code vuelve a disparar `agent.spawn` (con `resume`) cuando un subagente que ya terminó
// sigue: por un SendMessage o por el aviso de una tarea en segundo plano. El modelo ya no se puede
// cambiar, así que el router no decide de nuevo: reabre el que ya tenía.

const REVISIONES: readonly (Tipo | null)[] = ['review', 'review-large', 'review-small', 're-review', 'review-final']

/**
 * Si el que sigue está arreglando lo que encontró una review: la de su misma tarea terminó después
 * de su último fin, y no quedó cortada. Sin review de por medio (el aviso de un comando, un pedido más), no es un arreglo.
 */
export function esRondaDeArreglo(subs: readonly Subagente[], s: Subagente): boolean {
  if (s.tarea === null || s.fin === null || REVISIONES.includes(s.tipo)) return false
  const desde = s.fin
  return subs.some(x => x.agentId !== s.agentId && x.tarea === s.tarea && REVISIONES.includes(x.tipo) && !x.cortado && x.fin !== null && x.fin >= desde)
}

/** El subagente reabierto: la misma decisión, en curso otra vez, con la retoma (y el arreglo) anotados. */
export function retomar(s: Subagente, subs: readonly Subagente[], ahora: number): Subagente {
  return {
    ...s,
    fin: null,
    ...(s.primerFin === undefined && s.fin !== null ? { primerFin: s.fin } : {}),
    retomas: (s.retomas ?? 0) + 1,
    ...(esRondaDeArreglo(subs, s) ? { arreglos: [...(s.arreglos ?? []), ahora] } : {}),
  }
}

/** El subagente que guardó otro proceso de la misma sesión; null si es un registro viejo, sin `agentId`. */
export function subDeRegistro(r: Registro): Subagente | null {
  if (r.agentId === undefined) return null
  const { sesion: _sesion, modelo, descripcion, elegido, motivos, ...resto } = r
  return {
    ...resto,
    agentId: r.agentId,
    descripcion: descripcion ?? '',
    elegido: elegido ?? r.pedido,
    escalon: elegido?.includes('·') ? parseEscalon(elegido) : null,
    motivos: motivos ?? [],
    ...(modelo ? { modeloEfectivo: modelo } : {}),
  }
}
