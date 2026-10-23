import { describe, expect, test } from 'claude-code/testing'
import type { Clasificador } from '../src/clasificadores'
import { respaldo } from '../src/clasificadores'
import { ajustarAPermitidos, decidir, motivoError, motivoPolitica } from '../src/decidir'
import type { Contexto, EntradaDecision } from '../src/decidir'
import { OVERRIDES_INICIAL } from '../src/overrides'
import { tablaDe } from '../src/taxonomia'
import type { EstadoPolitica } from '../src/politica'

const NORMAL: EstadoPolitica = { modo: 'normal', escalones: 0, motivo: '', minutosAlReset: 200 }
const FUEGO: EstadoPolitica = { modo: 'fuego', escalones: 2, motivo: '', minutosAlReset: 20 }
const ctx = (cambios: Partial<Contexto> = {}): Contexto => ({
  overrides: OVERRIDES_INICIAL, politica: NORMAL, clasificar: respaldo, decideReviews: false, ...cambios,
})
const hist = (tipo: 'build-large' | 'build-small', revisada = false, primeraDescripcion = 'Implement Task 2: design system') => ({ primerBuild: { tipo, chars: 0, archivos: 0 }, primeraDescripcion, revisada })
const entrada = (cambios: Partial<EntradaDecision> = {}): EntradaDecision => ({
  descripcion: 'Review Task 6 (spec + quality)',
  prompt: 'Revisá la tarea 6.',
  subagentType: 'general-purpose',
  modeloPedido: 'sonnet',
  fork: false,
  ...cambios,
})

describe('motivoPolitica', () => {
  test('dice cuánto subió, y nada si no subió', () => {
    expect(motivoPolitica(5, 6)).toBe('política +1')
    expect(motivoPolitica(6, 6)).toBe(null)
  })
})

describe('decidir', () => {
  test('el motivo de la política dice cuánto subió de verdad', async () => {
    const d = await decidir(entrada({ descripcion: 'Re-review Task 2 fix round 1' }), ctx({ politica: FUEGO }))
    expect(d.motivos).toEqual(['regla re-review', 'política +2'])
    const f = await decidir(entrada({ descripcion: 'Fix wave: hallazgos' }), ctx({ politica: FUEGO }))
    expect(f.motivos).toEqual(['regla fix', 'política +2'])
  })

  test('review en modo normal: sin build ni clasificador, review-small opus·medium', async () => {
    const d = await decidir(entrada(), ctx())
    expect(d).toMatchObject({ tocar: true, tipo: 'review-small', escalon: { modelo: 'opus', esfuerzo: 'medium' } })
    expect(d.motivos).toEqual(['regla review', 'respaldo → review-small'])
  })

  test('build chico con 🔥 sube dos niveles: sonnet·medium → opus·medium', async () => {
    const d = await decidir(entrada({ descripcion: 'Implement Task 5b: fecha como marcador' }), ctx({ politica: FUEGO }))
    expect(d).toMatchObject({ tipo: 'build-small', escalon: { modelo: 'opus', esfuerzo: 'medium' } })
    expect(d.motivos).toEqual(['regla build', 'respaldo → build-small', 'política +2'])
  })

  test('explore con 🔥 se frena en su techo, haiku·high', async () => {
    // Base haiku·medium (1) +2 daría sonnet·low (3); el techo de explore lo deja en haiku·high (2).
    const d = await decidir(entrada({ descripcion: 'Explore: ingesta', subagentType: 'Explore' }), ctx({ politica: FUEGO }))
    expect(d).toMatchObject({ tipo: 'explore', escalon: { modelo: 'haiku', esfuerzo: 'high' } })
    expect(d.motivos).toEqual(['regla subagentType Explore', 'política +1', 'techo de explore'])
  })

  test('review-large ya está arriba de todo: la política no lo pasa del tope', async () => {
    const d = await decidir(entrada({ historialTarea: hist('build-large') }), ctx({ politica: FUEGO }))
    expect(d).toMatchObject({ escalon: { modelo: 'opus', esfuerzo: 'xhigh' } })
  })

  test('sin regla, el clasificador recibe toda la taxonomía', async () => {
    let etiquetas: readonly string[] = []
    const espia: Clasificador = async p => { etiquetas = p.etiquetas; return { tipo: 'research', ms: 3, fuente: 'haiku', confianza: 0.81 } }
    const d = await decidir(entrada({ descripcion: 'Real data for Inicio' }), ctx({ clasificar: espia }))
    expect(etiquetas.length).toBe(9)
    expect(d).toMatchObject({ tipo: 'research' })
    expect(d.motivos).toEqual(['ninguna regla', 'haiku → research (0.81)'])
  })

  test('un build recibe solo las tallas', async () => {
    let etiquetas: readonly string[] = []
    const espia: Clasificador = async p => { etiquetas = p.etiquetas; return { tipo: 'build-large', ms: 3, fuente: 'jev' } }
    await decidir(entrada({ descripcion: 'Implement Task 11: el compilador' }), ctx({ clasificar: espia }))
    expect(etiquetas).toEqual(['build-large', 'build-small'])
  })

  test('apagado, fork y [pin] no se tocan', async () => {
    expect(await decidir(entrada(), ctx({ overrides: { ...OVERRIDES_INICIAL, activo: false } }))).toEqual({ tocar: false, motivos: ['router apagado'] })
    expect(await decidir(entrada({ fork: true }), ctx())).toEqual({ tocar: false, motivos: ['fork: hereda el modelo'] })
    expect(await decidir(entrada({ descripcion: 'Review Task 6 [pin]' }), ctx())).toEqual({ tocar: false, motivos: ['[pin]: respeta lo que pidió Claude'] })
  })

  test('fijado le gana a la política', async () => {
    const overrides = { ...OVERRIDES_INICIAL, fijados: { 'build-small': { modelo: 'sonnet' as const, esfuerzo: 'low' as const } } }
    const d = await decidir(entrada({ descripcion: 'Implement Task 2: tablas' }), ctx({ overrides, politica: FUEGO }))
    expect(d).toMatchObject({ escalon: { modelo: 'sonnet', esfuerzo: 'low' } })
    expect(d.motivos).toContain('fijado con /router: sonnet·low')
  })

  test('permitidos lleva al modelo permitido más cercano, prefiriendo subir', async () => {
    const overrides = { ...OVERRIDES_INICIAL, permitidos: ['sonnet' as const] }
    const d = await decidir(entrada(), ctx({ overrides }))
    expect(d).toMatchObject({ escalon: { modelo: 'sonnet', esfuerzo: 'high' } })
    expect(d.motivos).toContain('permitidos: sonnet')
  })

  test('el motivo explica por qué se usó el respaldo', async () => {
    const lento: Clasificador = async () => ({ tipo: 'build-large', ms: 0, fuente: 'respaldo', detalle: 'tardó más de 1000 ms' })
    const d = await decidir(entrada({ descripcion: 'Implement Task 11: el compilador' }), ctx({ clasificar: lento }))
    expect(d.motivos).toContain('respaldo (tardó más de 1000 ms) → build-large')
  })
})

describe('ajustarAPermitidos', () => {
  test('sin restricción o modelo permitido: igual', () => {
    const e = { modelo: 'opus' as const, esfuerzo: 'high' as const }
    expect(ajustarAPermitidos(e, null)).toBe(e)
    expect(ajustarAPermitidos(e, ['opus'])).toBe(e)
  })

  test('haiku no permitido sube a sonnet·low', () => {
    expect(ajustarAPermitidos({ modelo: 'haiku' }, ['sonnet', 'opus'])).toEqual({ modelo: 'sonnet', esfuerzo: 'low' })
  })

  test('opus·max (fuera de la escalera) con solo sonnet baja a sonnet·high', () => {
    expect(ajustarAPermitidos({ modelo: 'opus', esfuerzo: 'max' }, ['sonnet'])).toEqual({ modelo: 'sonnet', esfuerzo: 'high' })
  })
})

describe('motivoError', () => {
  test('recorta el motivo a 80 caracteres, como el detalle del clasificador', () => {
    const m = motivoError(new Error('x'.repeat(200)))
    expect(m.startsWith('error del router: Error: xxx')).toBe(true)
    expect(m).toHaveLength(80)
    expect(motivoError('corto')).toBe('error del router: corto')
  })
})

// Responde a la pregunta de talla de review; `detalle` simula que Jev dudó (respaldo).
const jevDice = (talla: 'review-large' | 'review-small', confianza = 0.9): Clasificador => async () =>
  ({ tipo: talla, confianza, ms: 1, fuente: 'jev' })
const jevDuda: Clasificador = async () => ({ tipo: 'review-small', ms: 1, fuente: 'respaldo', detalle: 'jev dudó (0.55)' })

describe('el principal decide la talla de las reviews', () => {
  test('una review se consulta una sola vez, por la talla, con contexto', async () => {
    const pedidos: any[] = []
    const espia: Clasificador = async p => { pedidos.push(p); return { tipo: 'review-large', confianza: 0.95, ms: 1, fuente: 'jev' } }
    const d = await decidir(entrada(), ctx({ decideReviews: true, clasificar: espia }))
    expect(d).toMatchObject({ tocar: true, tipo: 'review-large' })
    expect(d.motivos).toEqual(['regla review', 'jev → review-large (0.95)', 'el orden decía review-small (sin build ni alcance → review-small)'])
    expect(pedidos.length).toBe(1)
    expect(pedidos[0].etiquetas).toEqual(['review-large', 'review-small'])
    expect(pedidos[0].contexto.length).toBe(4)
  })

  test('Jev puede bajar la talla que decía el orden', async () => {
    const d = await decidir(entrada({ descripcion: 'Review the fase', historialTarea: hist('build-large') }), ctx({ decideReviews: true, clasificar: jevDice('review-small') }))
    expect(d).toMatchObject({ tipo: 'review-small' })
    expect(d.motivos).toEqual(['regla review', 'jev → review-small (0.90)', 'el orden decía review-large (talla del build de la tarea (build-large))'])
  })

  test('Jev con duda: decide el orden y lo dice', async () => {
    const d = await decidir(entrada({ historialTarea: hist('build-large') }), ctx({ decideReviews: true, clasificar: jevDuda }))
    expect(d).toMatchObject({ tipo: 'review-large' })
    expect(d.motivos).toEqual(['regla review', 'talla del build de Tarea 6 (build-large)', 'respaldo (jev dudó (0.55))'])
  })

  test('re-review y review-final por description no consultan', async () => {
    let llamadas = 0
    const espia: Clasificador = async () => { llamadas++; return { tipo: 'review-large', confianza: 1, ms: 1, fuente: 'jev' } }
    const a = await decidir(entrada({ descripcion: 'Re-review Task 2 fix round 1' }), ctx({ decideReviews: true, clasificar: espia }))
    const b = await decidir(entrada({ descripcion: 'Final review of the whole branch' }), ctx({ decideReviews: true, clasificar: espia }))
    expect(a).toMatchObject({ tipo: 're-review' })
    expect(a.motivos).toEqual(['regla re-review'])
    expect(b).toMatchObject({ tipo: 'review-final' })
    expect(llamadas).toBe(0)
  })

  test('clasificador reglas (respaldo sin detalle) con consultar: decide el orden', async () => {
    const d = await decidir(entrada(), ctx({ decideReviews: true }))
    expect(d.motivos).toEqual(['regla review', 'sin build ni alcance → review-small', 'respaldo'])
  })

  test('sin decideReviews el clasificador da la talla sin contexto y solo si el orden no alcanza', async () => {
    const pedidos: any[] = []
    const espia: Clasificador = async p => { pedidos.push(p); return { tipo: 'review-large', ms: 600, fuente: 'haiku' } }
    const d = await decidir(entrada(), ctx({ decideReviews: false, clasificar: espia }))
    expect(d).toMatchObject({ tipo: 'review-large' })
    expect(d.motivos).toEqual(['regla review', 'haiku → review-large'])
    expect(pedidos.map(p => p.etiquetas)).toEqual([['review-large', 'review-small']])
    expect(pedidos[0].contexto).toBeUndefined()
  })

  test('regla de subagentType: no consulta', async () => {
    let llamado = false
    const espia: Clasificador = async () => { llamado = true; return { tipo: 'fix', confianza: 1, ms: 1, fuente: 'jev' } }
    const d = await decidir(entrada({ descripcion: 'Revisión final', subagentType: 'revisor-final-opus-xhigh' }), ctx({ decideReviews: true, clasificar: espia }))
    expect(d).toMatchObject({ tipo: 'review-final' })
    expect(llamado).toBe(false)
  })

  test('fix, explore y write no consultan', async () => {
    let llamadas = 0
    const espia: Clasificador = async () => { llamadas++; return { tipo: 'review-large', confianza: 1, ms: 1, fuente: 'jev' } }
    for (const descripcion of ['Fix Task 3: hallazgos', 'Explore router src', 'Write the vault note'])
      await decidir(entrada({ descripcion }), ctx({ decideReviews: true, clasificar: espia }))
    expect(llamadas).toBe(0)
  })

  test('la política se aplica sobre la talla que decidió Jev', async () => {
    const d = await decidir(entrada(), ctx({ decideReviews: true, clasificar: jevDice('review-small', 0.95), politica: FUEGO }))
    expect(d).toMatchObject({ tipo: 'review-small', escalon: { modelo: 'opus', esfuerzo: 'xhigh' } })
  })
})

describe('modelos de /config', () => {
  test('la base de un tipo sale de /config y el motivo lo dice', async () => {
    const d = await decidir(entrada(), ctx({ tabla: tablaDe({ modeloReview: 'opus·high' }) }))
    expect(d).toMatchObject({ tocar: true, tipo: 'review-small', escalon: { modelo: 'opus', esfuerzo: 'high' } })
    expect(d.motivos).toEqual(['regla review', 'respaldo → review-small', 'base de /config: opus·high'])
  })

  test('la política sube desde la base elegida', async () => {
    const d = await decidir(entrada({ descripcion: 'Fix Task 2: hallazgos' }), ctx({ tabla: tablaDe({ modeloFix: 'sonnet·low' }), politica: FUEGO }))
    expect(d).toMatchObject({ escalon: { modelo: 'sonnet', esfuerzo: 'high' } })
  })

  test('/router fijar le gana a /config', async () => {
    const overrides = { ...OVERRIDES_INICIAL, fijados: { 'review-small': { modelo: 'opus' as const, esfuerzo: 'max' as const } } }
    const d = await decidir(entrada(), ctx({ tabla: tablaDe({ modeloReview: 'opus·high' }), overrides }))
    expect(d).toMatchObject({ escalon: { modelo: 'opus', esfuerzo: 'max' } })
  })
})

describe('talla de la review', () => {
  const dice = (tipo: string, confianza?: number): Clasificador => async () =>
    ({ tipo: tipo as any, ms: 1, fuente: 'jev', ...(confianza === undefined ? {} : { confianza }) })

  test('Review Task 3 con build grande: review-large, opus·xhigh', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Task 3', historialTarea: hist('build-large') }), ctx())
    expect(d).toMatchObject({ tipo: 'review-large', escalon: { modelo: 'opus', esfuerzo: 'xhigh' } })
    expect(d.motivos).toEqual(['regla review', 'talla del build de Tarea 3 (build-large)'])
  })

  test('con build chico: review-small, opus·medium, aunque el clasificador diga review-large', async () => {
    const d = await decidir(
      entrada({ descripcion: 'Review Task 3', historialTarea: hist('build-small') }),
      ctx({ clasificar: dice('review-large', 0.9) }),
    )
    expect(d).toMatchObject({ tipo: 'review-small', escalon: { modelo: 'opus', esfuerzo: 'medium' } })
    expect(d.motivos).toEqual(['regla review', 'talla del build de Tarea 3 (build-small)'])
  })

  test('sin build, el alcance decide la talla', async () => {
    const d = await decidir(entrada({ descripcion: 'Review the feature flags block' }), ctx())
    expect(d).toMatchObject({ tipo: 'review-large' })
    expect(d.motivos).toEqual(['regla review', 'talla por alcance (feature)'])
  })

  test('una etiqueta fuera de las dos tallas deja review-small y lo dice', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Task 3' }), ctx({ clasificar: dice('fix', 0.9) }))
    expect(d).toMatchObject({ tipo: 'review-small' })
    expect(d.motivos).toEqual(['regla review', 'jev → fix (0.90): queda review-small'])
  })

  test('sin regla, el clasificador dice review con las 9 etiquetas y pasa por la talla', async () => {
    const preguntas: (readonly string[])[] = []
    const cl: Clasificador = async p => {
      preguntas.push(p.etiquetas)
      return { tipo: p.etiquetas.length === 2 ? 'review-large' : 'review', confianza: 0.9, ms: 1, fuente: 'jev' }
    }
    const d = await decidir(entrada({ descripcion: 'v2: kubernetes' }), ctx({ clasificar: cl }))
    expect(d).toMatchObject({ tipo: 'review-large', escalon: { modelo: 'opus', esfuerzo: 'xhigh' } })
    expect(preguntas.map(x => x.length)).toEqual([9, 2])
    expect(d.motivos).toEqual(['ninguna regla', 'jev → review (0.90)', 'jev → review-large (0.90)'])
  })

  test('las palabras de alcance no cuentan si nombra una sola tarea', async () => {
    for (const descripcion of ['Review Task 3: merge sort', 'Review Task 3: branch coverage', 'Review Task 3: feature flag',
      'Review Task 3: integración del hook', 'Review Task 3: Phase-out of X', 'Review Task 3 - 2nd pass',
      'Review Task 3, 2 findings', 'Review Task 3 to 2.0 API', 'Review tarea 3 a 2 columnas']) {
      const d = await decidir(entrada({ descripcion, historialTarea: hist('build-small') }), ctx())
      expect({ descripcion, tipo: d.tocar && d.tipo }).toEqual({ descripcion, tipo: 'review-small' })
    }
  })

  test('sin build, una sola tarea con palabra de alcance va al clasificador', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Task 3: merge sort' }), ctx())
    expect(d.motivos).toEqual(['regla review', 'respaldo → review-small'])
  })

  test('con prefijo y sin tarea numerada, la palabra de alcance cuenta', async () => {
    const d = await decidir(entrada({ descripcion: 'Code review: payments feature block' }), ctx())
    expect(d).toMatchObject({ tipo: 'review-large' })
    expect(d.motivos).toEqual(['regla review', 'talla por alcance (feature)'])
  })

  test('Review Task 3: merge sort sin build: decide el clasificador, no la palabra', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Task 3: merge sort' }), ctx())
    expect(d).toMatchObject({ tipo: 'review-small' })
    expect(d.motivos).toEqual(['regla review', 'respaldo → review-small'])
  })

  test('Review Task 3: merge sort con build grande: review-large por el build', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Task 3: merge sort', historialTarea: hist('build-large') }), ctx())
    expect(d).toMatchObject({ tipo: 'review-large' })
    expect(d.motivos).toEqual(['regla review', 'talla del build de Tarea 3 (build-large)'])
  })

  test('el build de una tarea con clave de prefijo también se hereda', async () => {
    const d = await decidir(
      entrada({ descripcion: 'Code review: payments', historialTarea: hist('build-small') }),
      ctx({ clasificar: dice('review-large', 0.9) }),
    )
    expect(d).toMatchObject({ tipo: 'review-small' })
    expect(d.motivos).toHaveLength(2)
    expect(d.motivos[1]).toMatch(/^talla del build de .* \(build-small\)$/)
  })

  test('con clave de prefijo, el build le gana a la palabra de alcance', async () => {
    const d = await decidir(entrada({ descripcion: 'Code review: payments feature', historialTarea: hist('build-small') }), ctx())
    expect(d).toMatchObject({ tipo: 'review-small' })
    expect(d.motivos[1]).toMatch(/^talla del build de/)
  })

  test('un set review viejo (fijados.review) se respeta cuando no hay fijado de la talla', async () => {
    const overrides = { ...OVERRIDES_INICIAL, fijados: { review: { modelo: 'opus' as const, esfuerzo: 'high' as const } } }
    const d = await decidir(entrada(), ctx({ overrides }))
    expect(d).toMatchObject({ tipo: 'review-small', escalon: { modelo: 'opus', esfuerzo: 'high' } })
    const g = await decidir(entrada({ historialTarea: hist('build-large') }), ctx({ overrides }))
    expect(g).toMatchObject({ tipo: 'review-large', escalon: { modelo: 'opus', esfuerzo: 'high' } })
  })

  test('el fijado de la talla le gana al set review viejo', async () => {
    const overrides = { ...OVERRIDES_INICIAL, fijados: {
      review: { modelo: 'opus' as const, esfuerzo: 'high' as const },
      'review-small': { modelo: 'opus' as const, esfuerzo: 'max' as const },
    } }
    const d = await decidir(entrada(), ctx({ overrides }))
    expect(d).toMatchObject({ escalon: { modelo: 'opus', esfuerzo: 'max' } })
  })

  test('sin tarea, la palabra de alcance cuenta', async () => {
    const d = await decidir(entrada({ descripcion: 'Review the payments feature' }), ctx())
    expect(d).toMatchObject({ tipo: 'review-large' })
    expect(d.motivos).toEqual(['regla review', 'talla por alcance (feature)'])
  })

  test('rangos de tareas: 3-5 y tareas 3 a 5', async () => {
    for (const descripcion of ['Review Tasks 3-5', 'Review Tareas 3 a 5'])
      expect(await decidir(entrada({ descripcion, historialTarea: hist('build-small') }), ctx())).toMatchObject({ tipo: 'review-large' })
  })

  test('Review Tasks 3-5 es review-large', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Tasks 3-5' }), ctx())
    expect(d).toMatchObject({ tipo: 'review-large' })
  })

  test('sin build, decide el clasificador', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Task 3' }), ctx({ clasificar: dice('review-large', 0.9) }))
    expect(d).toMatchObject({ tipo: 'review-large' })
    expect(d.motivos).toEqual(['regla review', 'jev → review-large (0.90)'])
  })

  test('sin build y sin clasificador: review-small', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Task 3' }), ctx())
    expect(d).toMatchObject({ tipo: 'review-small' })
    expect(d.motivos).toEqual(['regla review', 'respaldo → review-small'])
  })

  test('review-final y re-review no pasan por la talla', async () => {
    let llamadas = 0
    const espia: Clasificador = async () => { llamadas++; return { tipo: 'review-large', ms: 1, fuente: 'jev' } }
    const f = await decidir(entrada({ descripcion: 'Revisión final', subagentType: 'revisor-final-opus-xhigh', historialTarea: hist('build-small') }), ctx({ clasificar: espia }))
    const r = await decidir(entrada({ descripcion: 'Re-review Task 2 fix round 1', historialTarea: hist('build-small') }), ctx({ clasificar: espia }))
    expect(f).toMatchObject({ tipo: 'review-final' })
    expect(r).toMatchObject({ tipo: 're-review' })
    expect(llamadas).toBe(0)
  })

  test('/router set review-small le gana a la tabla', async () => {
    const overrides = { ...OVERRIDES_INICIAL, fijados: { 'review-small': { modelo: 'opus' as const, esfuerzo: 'high' as const } } }
    const d = await decidir(entrada({ descripcion: 'Review Task 3' }), ctx({ overrides }))
    expect(d).toMatchObject({ tipo: 'review-small', escalon: { modelo: 'opus', esfuerzo: 'high' } })
    expect(d.motivos).toContain('fijado con /router: opus·high')
  })

  test('la política sube review-small: con 🔥 da opus·xhigh', async () => {
    const d = await decidir(entrada({ descripcion: 'Review Task 3' }), ctx({ politica: FUEGO }))
    expect(d).toMatchObject({ tipo: 'review-small', escalon: { modelo: 'opus', esfuerzo: 'xhigh' } })
  })
})

describe('rondas de arreglo y talla del fix', () => {
  const sinConsultar = (): { clasificar: Clasificador; llamadas: () => number } => {
    let n = 0
    return { clasificar: async () => { n++; return { tipo: 'build-small', ms: 1, fuente: 'jev' } }, llamadas: () => n }
  }

  test('un build sobre una tarea ya revisada es fix-large si el primer build fue grande, sin consultar al clasificador', async () => {
    const e = sinConsultar()
    const d = await decidir(
      entrada({ descripcion: 'Implement Task 2: design system', historialTarea: hist('build-large', true) }),
      ctx({ clasificar: e.clasificar }),
    )
    expect(d).toMatchObject({ tipo: 'fix-large', escalon: { modelo: 'opus', esfuerzo: 'medium' } })
    expect(d.motivos).toEqual(['regla build', 'ronda de arreglo de Tarea 2 (ya revisada)', 'talla del build de Tarea 2 (build-large)'])
    expect(e.llamadas()).toBe(0)
  })

  test('un build con otra description que la del primer build del ciclo es un plan nuevo: build normal, el clasificador decide la talla', async () => {
    const e = sinConsultar()
    const d = await decidir(
      entrada({ descripcion: 'Implement Task 2: otro plan', historialTarea: hist('build-large', true) }),
      ctx({ clasificar: e.clasificar }),
    )
    expect(d).toMatchObject({ tipo: 'build-small' })
    expect(d.motivos.join(' ')).not.toMatch(/ronda de arreglo/)
    expect(e.llamadas()).toBe(1)
  })

  test('Fix Task 5 con primer build chico: fix-small, sonnet·high', async () => {
    const d = await decidir(entrada({ descripcion: 'Fix Task 5: review findings', historialTarea: hist('build-small') }), ctx())
    expect(d).toMatchObject({ tipo: 'fix-small', escalon: { modelo: 'sonnet', esfuerzo: 'high' } })
    expect(d.motivos).toEqual(['regla fix', 'talla del build de Tarea 5 (build-small)'])
  })

  test('un fix sin historial es fix-small', async () => {
    const d = await decidir(entrada({ descripcion: 'Fix Task 5: review findings' }), ctx())
    expect(d).toMatchObject({ tipo: 'fix-small', escalon: { modelo: 'sonnet', esfuerzo: 'high' } })
  })

  test('con la tarea sin revisar, el build sigue siendo build y consulta la talla', async () => {
    const e = sinConsultar()
    const d = await decidir(
      entrada({ descripcion: 'Implement Task 2: design system', historialTarea: hist('build-large', false) }),
      ctx({ clasificar: e.clasificar }),
    )
    expect(d).toMatchObject({ tipo: 'build-small' })
    expect(e.llamadas()).toBe(1)
  })

  test('un set fix viejo (fijados.fix) aplica a fix-large y a fix-small', async () => {
    const overrides = { ...OVERRIDES_INICIAL, fijados: { fix: { modelo: 'opus' as const, esfuerzo: 'high' as const } } }
    const g = await decidir(entrada({ descripcion: 'Fix Task 5: x', historialTarea: hist('build-large') }), ctx({ overrides }))
    const c = await decidir(entrada({ descripcion: 'Fix Task 5: x', historialTarea: hist('build-small') }), ctx({ overrides }))
    expect(g).toMatchObject({ tipo: 'fix-large', escalon: { modelo: 'opus', esfuerzo: 'high' } })
    expect(c).toMatchObject({ tipo: 'fix-small', escalon: { modelo: 'opus', esfuerzo: 'high' } })
  })

  test('el clasificador sin regla que dice fix también recibe talla', async () => {
    const cl: Clasificador = async () => ({ tipo: 'fix', ms: 1, fuente: 'jev' })
    const d = await decidir(entrada({ descripcion: 'Real data for Inicio', historialTarea: hist('build-large') }), ctx({ clasificar: cl }))
    expect(d).toMatchObject({ tipo: 'fix-large' })
  })
})
