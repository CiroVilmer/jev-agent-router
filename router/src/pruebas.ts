import type { Escalon, Tipo } from '../types'
import { formatEscalon, parseEscalon, TIPOS_FINALES } from './taxonomia'

// Una prueba A/B reparte las tareas de un tipo entre dos escalones, para comparar modelos y esfuerzos
// con el trabajo de todos los días en vez de con una corrida paga. La arranca el usuario con /router ab.

export type Prueba = { a: Escalon; b: Escalon }
export type Pruebas = Partial<Record<Tipo, Prueba>>

/** De qué lado cae una semilla: siempre el mismo, y parejo entre muchas (FNV-1a con mezcla final). */
export function brazoDe(semilla: string): 'a' | 'b' {
  let h = 0x811c9dc5
  for (let i = 0; i < semilla.length; i++) h = Math.imul(h ^ semilla.charCodeAt(i), 0x01000193)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  return ((h ^ (h >>> 16)) & 1) === 0 ? 'a' : 'b'
}

const MOTIVO = 'prueba '

/** El motivo que queda en el historial; `/router compare` lo usa para separar lo que sorteó la prueba. */
export const motivoPrueba = (brazo: 'a' | 'b', e: Escalon) => `${MOTIVO}${brazo.toUpperCase()}: ${formatEscalon(e)}`

/** El lado que le tocó a un registro, si lo sorteó esta misma prueba. */
export function brazoDeMotivos(motivos: readonly string[], p: Prueba): 'A' | 'B' | null {
  if (motivos.includes(motivoPrueba('a', p.a))) return 'A'
  return motivos.includes(motivoPrueba('b', p.b)) ? 'B' : null
}

const escalonDe = (x: unknown): Escalon | null => {
  const { modelo, esfuerzo } = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>
  return typeof modelo === 'string' && typeof esfuerzo === 'string' ? parseEscalon(`${modelo}·${esfuerzo}`) : null
}

/** Valida lo leído del store: descarta los tipos que no existen y las pruebas con un escalón roto. */
export function pruebasDe(valor: unknown): Pruebas {
  const crudo = (typeof valor === 'object' && valor !== null ? valor : {}) as Record<string, { a?: unknown; b?: unknown } | null>
  const pruebas: Pruebas = {}
  for (const tipo of TIPOS_FINALES) {
    const a = escalonDe(crudo[tipo]?.a)
    const b = escalonDe(crudo[tipo]?.b)
    if (a && b) pruebas[tipo] = { a, b }
  }
  return pruebas
}

export function describirPruebas(pruebas: Pruebas): string {
  const corren = (Object.entries(pruebas) as [Tipo, Prueba][]).map(([t, p]) => `${t}, A ${formatEscalon(p.a)} contra B ${formatEscalon(p.b)}`)
  return corren.length
    ? `Router: en prueba ${corren.join('; ')}. Mirá cómo va con /router compare.`
    : 'Router: ninguna prueba en curso. Arrancá una con /router ab <type> <A> <B>, por ejemplo /router ab build-small sonnet·medium sonnet·high'
}
