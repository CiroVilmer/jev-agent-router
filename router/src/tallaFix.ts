import type { Tipo } from '../types'
import type { HistorialTarea } from './registro'
import { tareaDe } from './registro'

/** Una ronda de arreglo: la regla dice build, pero la tarea ya pasó por review. */
export function esRondaDeArreglo(regla: { tipo: Tipo } | null, h: HistorialTarea | null | undefined): boolean {
  return regla?.tipo === 'build' && h?.revisada === true
}

/** La talla de un fix: la del primer build de la tarea; sin build, fix-small. */
export function tallaDeFix(
  descripcion: string,
  h: HistorialTarea | null | undefined,
): { tipo: 'fix-large' | 'fix-small'; motivo: string | null } {
  const b = h?.primerBuild
  if (!b) return { tipo: 'fix-small', motivo: null }
  return {
    tipo: b.tipo === 'build-large' ? 'fix-large' : 'fix-small',
    motivo: `talla del build de ${tareaDe(descripcion) ?? 'la tarea'} (${b.tipo})`,
  }
}
