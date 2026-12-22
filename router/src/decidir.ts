import type { Escalon, Modelo, Overrides, Tipo } from '../types'
import type { Clasificacion, Clasificador } from './clasificadores'
import { TALLAS } from './clasificadores'
import { sinPin, tienePin } from './overrides'
import type { EstadoPolitica } from './politica'
import { subir } from './politica'
import { brazoDe, motivoPrueba, type Pruebas } from './pruebas'
import { clasificarPorReglas } from './reglas'
import { resumir } from './resumen'
import { tallaDeReview } from './tallaReview'
import type { Tabla } from './taxonomia'
import { BASE, ESCALERA, formatEscalon, MODELOS, TECHO, TIPOS, TOPE } from './taxonomia'

export type EntradaDecision = {
  descripcion: string
  prompt: string
  subagentType: string
  modeloPedido: string | undefined
  fork: boolean
  /** La talla del último build de la misma tarea en la sesión. */
  tallaBuildDeTarea?: 'build-large' | 'build-small' | null
  /** Lo que identifica a la tarea en una prueba A/B: la misma cae siempre del mismo lado. */
  semilla?: string
}

export type Contexto = { overrides: Overrides; politica: EstadoPolitica; clasificar: Clasificador; tabla?: Tabla; decideReviews: boolean; pruebas?: Pruebas }

export type Decision =
  /** El modelo queda como lo pidió Claude. Un `[pin]` igual trae su tipo y, con `escalon`, el esfuerzo que le toca. */
  | { tocar: false; motivos: string[]; tipo?: Tipo; escalon?: Escalon }
  | { tocar: true; tipo: Tipo; escalon: Escalon; motivos: string[] }

/** El motivo de una decisión que falló, recortado a 80 caracteres como el detalle del clasificador. */
export function motivoError(error: unknown): string {
  return `error del router: ${String(error)}`.slice(0, 80)
}

/** Cómo empieza el motivo del esfuerzo de un `[pin]`; si traía uno propio, register.tsx lo reemplaza. */
export const ESFUERZO_DE = 'esfuerzo de '

const NO_ES_REVIEW: readonly Tipo[] = ['explore', 'write', 'build-large', 'build-small']

const REVIEWS: readonly Tipo[] = ['review-final', 'review', 're-review']

/** Lo que pasó al consultar al clasificador principal (jev o local) por una review: el tipo final y, si corresponde, el motivo. */
export function revisarConClasificador(regla: Tipo, cl: Clasificacion): { tipo: Tipo; motivo: string | null } {
  const conf = cl.confianza === undefined ? '' : ` (${cl.confianza.toFixed(2)})`
  if (cl.fuente === 'jev' || cl.fuente === 'local') {
    // Una review no baja a Haiku por el clasificador: explore y write dejan la regla. Tampoco pasa a
    // build: la description de una review nombra lo que se construyó.
    if (cl.detalle === undefined && NO_ES_REVIEW.includes(cl.tipo))
      return { tipo: regla, motivo: `${cl.fuente} → ${cl.tipo}${conf}: queda la regla` }
    if (cl.detalle === undefined) return { tipo: cl.tipo, motivo: `${cl.fuente} → ${cl.tipo}${conf}` }
    return { tipo: regla, motivo: `${cl.fuente} dudó${conf}: queda la regla` }
  }
  // Hoy inalcanzable (solo se consulta con jev o local como principal); queda como defensa.
  if (cl.fuente === 'haiku') return { tipo: regla, motivo: `haiku → ${cl.tipo}: queda la regla` }
  return { tipo: regla, motivo: cl.detalle ? `respaldo (${cl.detalle}): queda la regla` : null }
}

/** Cuánto subió la política de verdad, ya con el techo aplicado. */
export function motivoPolitica(base: number, i: number): string | null {
  return i > base ? `política +${i - base}` : null
}

/**
 * El escalón de un `[pin]`: el modelo que pidió Claude con el esfuerzo de su tipo. Si el tipo corre en
 * otro modelo, el escalón más cercano del pedido, y al subir de modelo nunca `low`: sonnet·low revisa
 * menos su trabajo. null si no pidió modelo o si no está en la escalera (fable): hereda todo.
 */
export function escalonDePin(pedido: string | undefined, delTipo: Escalon): Escalon | null {
  const modelo = MODELOS.find(m => pedido?.toLowerCase().includes(m))
  if (!modelo) return null
  const e = ajustarAPermitidos(delTipo, [modelo])
  return e.esfuerzo === 'low' && delTipo.modelo !== modelo ? { modelo, esfuerzo: 'medium' } : e
}

export async function decidir(pedido: EntradaDecision, c: Contexto): Promise<Decision> {
  if (!c.overrides.activo) return { tocar: false, motivos: ['router apagado'] }
  if (pedido.fork) return { tocar: false, motivos: ['fork: hereda el modelo'] }
  const pin = tienePin(pedido.descripcion)
  const e = pin ? { ...pedido, descripcion: sinPin(pedido.descripcion) } : pedido

  const motivos: string[] = pin ? ['[pin]: respeta el modelo que pidió Claude'] : []
  const regla = clasificarPorReglas(e.descripcion, e.subagentType)
  let tipo: Tipo
  if (regla && regla.tipo !== 'build') {
    tipo = regla.tipo
    motivos.push(`regla ${regla.regla}`)
    // El clasificador principal (jev o local) decide la familia review: si está seguro, manda él.
    if (c.decideReviews && REVIEWS.includes(regla.tipo) && !regla.regla.startsWith('subagentType')) {
      const cl = await c.clasificar({ descripcion: e.descripcion, resumen: resumir(e.prompt), etiquetas: TIPOS })
      const r = revisarConClasificador(regla.tipo, cl)
      tipo = r.tipo
      if (r.motivo) motivos.push(r.motivo)
    }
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
    const t = await tallaDeReview(e, c.clasificar)
    tipo = t.tipo
    motivos.push(t.motivo)
  }

  let escalon: Escalon
  // Un `set review` viejo (guardado en el atom antes de las tallas) vale para las dos tallas.
  const fijado = c.overrides.fijados[tipo] ?? ((tipo === 'review-large' || tipo === 'review-small') ? c.overrides.fijados.review : undefined)
  const prueba = pin ? undefined : c.pruebas?.[tipo]
  if (fijado) {
    escalon = fijado
    motivos.push(`fijado con /router: ${formatEscalon(fijado)}`)
  } else if (prueba) {
    // Sin la política: los dos lados tienen que correr siempre en lo suyo.
    const brazo = brazoDe(`${tipo}|${e.semilla ?? e.descripcion}`)
    escalon = prueba[brazo]
    motivos.push(motivoPrueba(brazo, escalon))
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

  if (pin) {
    const propio = escalonDePin(e.modeloPedido, escalon)
    if (!propio) return { tocar: false, tipo, motivos }
    return { tocar: false, tipo, escalon: propio, motivos: [...motivos, `${ESFUERZO_DE}${tipo}: ${propio.esfuerzo}`] }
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
