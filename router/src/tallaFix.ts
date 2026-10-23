import type { HistorialTarea } from './registro'
import { tareaDe } from './registro'
import type { ResultadoRegla } from './reglas'

/**
 * Una ronda de arreglo: la regla dice build, el ciclo actual de la tarea ya pasó por review y el spawn repite
 * la description de su primer build (el implementador relanzado). Otra description es un plan nuevo: build normal.
 */
export function esRondaDeArreglo(
  regla: ResultadoRegla,
  h: HistorialTarea | null | undefined,
  descripcion: string,
): regla is { tipo: 'build'; regla: string } {
  return regla?.tipo === 'build' && h?.revisada === true && h.primeraDescripcion !== null && h.primeraDescripcion === descripcion.trim()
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
