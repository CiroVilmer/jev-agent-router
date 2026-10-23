import type { Escalon, Modelo, Overrides, Tipo } from '../types'
import type { Clasificador } from './clasificadores'
import type { HistorialTarea } from './registro'
import { TALLAS } from './clasificadores'
import { tienePin } from './overrides'
import type { EstadoPolitica } from './politica'
import { subir } from './politica'
import { tareaDe } from './registro'
import { clasificarPorReglas } from './reglas'
import { resumir } from './resumen'
import { esRondaDeArreglo, tallaDeFix } from './tallaFix'
import { tallaDeReview } from './tallaReview'
import type { Tabla } from './taxonomia'
import { BASE, ESCALERA, formatEscalon, TECHO, TIPOS, TOPE } from './taxonomia'

export type EntradaDecision = {
  descripcion: string
  prompt: string
  subagentType: string
  modeloPedido: string | undefined
  fork: boolean
  /** El primer build de la misma tarea y si ya se revisó. */
  historialTarea?: HistorialTarea | null
}

export type Contexto = {
  overrides: Overrides
  politica: EstadoPolitica
  clasificar: Clasificador
  tabla?: Tabla
  /** El principal (jev o local) decide la talla de las reviews. */
  decideReviews: boolean
}

export type Decision =
  | { tocar: false; motivos: string[] }
  | { tocar: true; tipo: Tipo; escalon: Escalon; motivos: string[] }

/** El motivo de una decisión que falló, recortado a 80 caracteres como el detalle del clasificador. */
export function motivoError(error: unknown): string {
  return `error del router: ${String(error)}`.slice(0, 80)
}

/** Cuánto subió la política de verdad, ya con el techo aplicado. */
export function motivoPolitica(base: number, i: number): string | null {
  return i > base ? `política +${i - base}` : null
}

export async function decidir(e: EntradaDecision, c: Contexto): Promise<Decision> {
  if (!c.overrides.activo) return { tocar: false, motivos: ['router apagado'] }
  if (e.fork) return { tocar: false, motivos: ['fork: hereda el modelo'] }
  if (tienePin(e.descripcion)) return { tocar: false, motivos: ['[pin]: respeta lo que pidió Claude'] }

  const motivos: string[] = []
  const regla = clasificarPorReglas(e.descripcion, e.subagentType)
  let tipo: Tipo
  if (esRondaDeArreglo(regla, e.historialTarea, e.descripcion)) {
    // Un build lanzado sobre una tarea ya revisada es una ronda de arreglo: no hace falta consultar al clasificador.
    tipo = 'fix'
    motivos.push(`regla ${regla.regla}`, `ronda de arreglo de ${tareaDe(e.descripcion) ?? 'la tarea'} (ya revisada)`)
  } else if (regla && regla.tipo !== 'build') {
    tipo = regla.tipo
    motivos.push(`regla ${regla.regla}`)
  } else {
    motivos.push(regla ? `regla ${regla.regla}` : 'ninguna regla')
    const cl = await c.clasificar({
      descripcion: e.descripcion,
      resumen: resumir(e.prompt),
      etiquetas: regla ? TALLAS : TIPOS,
    })
    tipo = cl.tipo
    const detalle = cl.detalle ? ` (${cl.detalle})` : ''
    const confianza = cl.confianza === undefined ? '' : ` (${cl.confianza.toFixed(2)})`
    motivos.push(`${cl.fuente}${detalle} → ${cl.tipo}${confianza}`)
  }

  // La review recibe su talla antes de fijados, base y política: todo usa el tipo final.
  if (tipo === 'review') {
    const t = await tallaDeReview(e, c.clasificar, c.decideReviews)
    tipo = t.tipo
    motivos.push(...t.motivos)
  }

  // El fix recibe su talla del primer build de la tarea, por el mismo camino que la review.
  if (tipo === 'fix') {
    const t = tallaDeFix(e.descripcion, e.historialTarea)
    tipo = t.tipo
    if (t.motivo !== null) motivos.push(t.motivo)
  }

  let escalon: Escalon
  // Un `set review` o `set fix` viejo (guardado en el atom antes de las tallas) vale para las dos tallas.
  const viejo = (tipo === 'review-large' || tipo === 'review-small') ? c.overrides.fijados.review
    : (tipo === 'fix-large' || tipo === 'fix-small') ? c.overrides.fijados.fix : undefined
  const fijado = c.overrides.fijados[tipo] ?? viejo
  if (fijado) {
    escalon = fijado
    motivos.push(`fijado con /router: ${formatEscalon(fijado)}`)
  } else {
    const { base, techo } = c.tabla ?? { base: BASE, techo: TECHO }
    if (base[tipo] !== BASE[tipo]) motivos.push(`base de /config: ${formatEscalon(ESCALERA[base[tipo]]!)}`)
    const deseado = base[tipo] + c.politica.escalones
    const i = subir(base[tipo], c.politica.escalones, techo[tipo])
    const mp = motivoPolitica(base[tipo], i)
    if (mp !== null) motivos.push(mp)
    if (techo[tipo] !== undefined && deseado > techo[tipo]!) motivos.push(`techo de ${tipo}`)
    escalon = ESCALERA[i]!
  }

  const final = ajustarAPermitidos(escalon, c.overrides.permitidos)
  if (final !== escalon) motivos.push(`permitidos: ${c.overrides.permitidos!.join(',')}`)
  return { tocar: true, tipo, escalon: final, motivos }
}

/** Si el modelo no está permitido, busca el escalón permitido más cercano; ante empate, sube. */
export function ajustarAPermitidos(e: Escalon, permitidos: readonly Modelo[] | null): Escalon {
  if (!permitidos || permitidos.includes(e.modelo)) return e
  const exacto = ESCALERA.findIndex(x => x.modelo === e.modelo && x.esfuerzo === e.esfuerzo)
  // Un escalón fijado fuera de la escalera (opus·max) arranca desde el más alto de su modelo.
  const desde = exacto !== -1 ? exacto : ESCALERA.map(x => x.modelo).lastIndexOf(e.modelo)
  for (let d = 1; d <= TOPE; d++) {
    const arriba = ESCALERA[desde + d]
    if (arriba && permitidos.includes(arriba.modelo)) return arriba
    const abajo = ESCALERA[desde - d]
    if (abajo && permitidos.includes(abajo.modelo)) return abajo
  }
  return e
}
