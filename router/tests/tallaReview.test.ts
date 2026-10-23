import { describe, expect, test } from 'claude-code/testing'
import type { Clasificacion, Clasificador, PedidoClasificacion } from '../src/clasificadores'
import { alcanceDeReview, contextoDeReview, ordenDeTalla, rangoDeTareas, tallaDeReview } from '../src/tallaReview'

describe('alcanceDeReview', () => {
  test('palabras de alcance amplio', () => {
    expect(alcanceDeReview('Review the feature flags block')).toBe('feature')
    expect(alcanceDeReview('Revisión de la fase 7')).toBe('fase')
    expect(alcanceDeReview('Review integración con el hook')).toBe('integración')
    expect(alcanceDeReview('Review before merge')).toBe('merge')
    expect(alcanceDeReview('Review del BLOQUE 2')).toBe('BLOQUE')
    expect(alcanceDeReview('Review the branch')).toBe('branch')
  })

  test('varias tareas', () => {
    expect(alcanceDeReview('Review Tasks 3-5')).toBe('Tasks 3-5')
    expect(alcanceDeReview('Review tareas 3 y 4')).toBe('tareas 3 y 4')
    expect(alcanceDeReview('Review tasks 2a to 4')).toBe('tasks 2a to 4')
    expect(alcanceDeReview('Review T3-T5')).toBe('T3-T5')
    expect(alcanceDeReview('Review T3 - 5')).toBe('T3 - 5')
  })

  test('un segundo número que no es un rango no cuenta', () => {
    for (const d of ['Review Task 3 - 2nd pass', 'Review Task 3, 2 findings', 'Review Task 3 to 2.0 API', 'Review tarea 3 a 2 columnas', 'Review Tasks 5-3', 'Review Tasks 3-5a', 'Review Tasks 3-5.1'])
      expect(rangoDeTareas(d)).toBe(null)
    expect(rangoDeTareas('Review Tareas 3 a 5')).toBe('Tareas 3 a 5')
  })

  test('una sola tarea no tiene alcance', () => {
    expect(alcanceDeReview('Review Task 3')).toBe(null)
    expect(alcanceDeReview('Review Task 3 (spec + quality)')).toBe(null)
    expect(alcanceDeReview('Review T3')).toBe(null)
  })

  test('bordes de palabra: blocking, features, branching no matchean', () => {
    expect(alcanceDeReview('Review Task 3: blocking calls')).toBe(null)
    expect(alcanceDeReview('Review Task 3: features nuevas')).toBe(null)
    expect(alcanceDeReview('Review Task 3: branching logic')).toBe(null)
    expect(alcanceDeReview('Review Task 3: merged cells')).toBe(null)
    expect(alcanceDeReview('Review Task 3: phased rollout')).toBe(null)
  })
})

const build = (tipo: 'build-large' | 'build-small', chars = 6800, archivos = 12) => ({ primerBuild: { tipo, chars, archivos }, primeraDescripcion: 'Implement Task 3', revisada: false })

describe('contextoDeReview', () => {
  test('sin nada: las cuatro líneas dicen ninguno', () => {
    expect(contextoDeReview('Review Task 3', null)).toEqual([
      'Build de la misma tarea en esta sesión: ninguno',
      'Rango de tareas en la description: ninguno',
      'Nombra una tarea numerada: sí',
      'Palabra de alcance en la description: ninguna',
    ])
    expect(contextoDeReview('Review the parser', undefined)[2]).toBe('Nombra una tarea numerada: no')
    expect(contextoDeReview('Review the parser', { primerBuild: null, primeraDescripcion: null, revisada: false })[0]).toBe('Build de la misma tarea en esta sesión: ninguno')
  })

  test('con build, rango y palabra de alcance', () => {
    expect(contextoDeReview('Review the feature, Tasks 3-5', build('build-large'))).toEqual([
      'Build de la misma tarea en esta sesión: build-large (prompt 6.8k chars · 12 archivos)',
      'Rango de tareas en la description: Tasks 3-5',
      'Nombra una tarea numerada: sí',
      'Palabra de alcance en la description: feature',
    ])
  })

  test('un prompt corto se cuenta sin la k', () => {
    expect(contextoDeReview('Review T3', build('build-small', 850, 2))[0]).toBe('Build de la misma tarea en esta sesión: build-small (prompt 850 chars · 2 archivos)')
  })
})

describe('ordenDeTalla', () => {
  test('rango, build, alcance y sin nada, en ese orden', () => {
    expect(ordenDeTalla({ descripcion: 'Review Tasks 3-5', prompt: '', historialTarea: build('build-small') })).toEqual({ tipo: 'review-large', motivo: 'talla por alcance (Tasks 3-5)' })
    expect(ordenDeTalla({ descripcion: 'Review Task 3', prompt: '', historialTarea: build('build-small') })).toEqual({ tipo: 'review-small', motivo: 'talla del build de Tarea 3 (build-small)' })
    expect(ordenDeTalla({ descripcion: 'Review the fase', prompt: '' })).toEqual({ tipo: 'review-large', motivo: 'talla por alcance (fase)' })
    expect(ordenDeTalla({ descripcion: 'Review Task 3 fase', prompt: '' })).toEqual({ tipo: 'review-small', motivo: 'sin build ni alcance → review-small' })
  })
})

describe('tallaDeReview con consultar', () => {
  const dice = (cl: Partial<Clasificacion>, pedidos: PedidoClasificacion[] = []): Clasificador => async p => {
    pedidos.push(p)
    return { tipo: 'review-small', ms: 1, fuente: 'jev', confianza: 0.9, ...cl }
  }
  const e = { descripcion: 'Review the parser', prompt: 'Revisá el parser.' }

  test('Jev seguro decide y el clasificador recibe las cuatro líneas de contexto', async () => {
    const pedidos: PedidoClasificacion[] = []
    const r = await tallaDeReview({ ...e, historialTarea: build('build-large') }, dice({ tipo: 'review-large', confianza: 0.93 }, pedidos), true)
    expect(r).toEqual({ tipo: 'review-large', motivos: ['jev → review-large (0.93)'] })
    expect(pedidos.length).toBe(1)
    expect(pedidos[0]!.etiquetas).toEqual(['review-large', 'review-small'])
    expect(pedidos[0]!.contexto).toEqual(contextoDeReview(e.descripcion, build('build-large')))
    expect(pedidos[0]!.contexto!.length).toBe(4)
  })

  test('con desacuerdo agrega lo que decía el orden', async () => {
    const r = await tallaDeReview({ ...e, historialTarea: build('build-large') }, dice({ tipo: 'review-small', fuente: 'local', confianza: 0.88 }), true)
    expect(r).toEqual({ tipo: 'review-small', motivos: ['local → review-small (0.88)', 'el orden decía review-large (talla del build de la tarea (build-large))'] })
  })

  test('con acuerdo no agrega nada', async () => {
    const r = await tallaDeReview({ ...e, historialTarea: build('build-large') }, dice({ tipo: 'review-large' }), true)
    expect(r.motivos).toEqual(['jev → review-large (0.90)'])
  })

  test('si Jev duda decide el orden, con ambos motivos', async () => {
    const r = await tallaDeReview({ ...e, historialTarea: build('build-large') }, dice({ tipo: 'review-small', fuente: 'respaldo', confianza: undefined, detalle: 'jev dudó (0.55)' }), true)
    expect(r).toEqual({ tipo: 'review-large', motivos: ['talla del build de la tarea (build-large)', 'respaldo (jev dudó (0.55))'] })
    const t = await tallaDeReview(e, dice({ fuente: 'respaldo', detalle: 'tardó más de 1000 ms' }), true)
    expect(t).toEqual({ tipo: 'review-small', motivos: ['sin build ni alcance → review-small', 'respaldo (tardó más de 1000 ms)'] })
  })

  test('una etiqueta que no es talla deja al orden', async () => {
    const r = await tallaDeReview(e, dice({ tipo: 'explore' }), true)
    expect(r.tipo).toBe('review-small')
    expect(r.motivos[0]).toBe('sin build ni alcance → review-small')
  })
})

describe('tallaDeReview sin consultar', () => {
  test('el orden de hoy: con build o alcance no llama; sin nada, el clasificador sin contexto', async () => {
    let llamadas = 0
    const pedidos: PedidoClasificacion[] = []
    const cl: Clasificador = async p => { llamadas++; pedidos.push(p); return { tipo: 'review-large', ms: 1, fuente: 'haiku' } }
    expect(await tallaDeReview({ descripcion: 'Review Task 3', prompt: '', historialTarea: build('build-small') }, cl, false)).toEqual({ tipo: 'review-small', motivos: ['talla del build de Tarea 3 (build-small)'] })
    expect(llamadas).toBe(0)
    expect(await tallaDeReview({ descripcion: 'Review the parser', prompt: '' }, cl, false)).toEqual({ tipo: 'review-large', motivos: ['haiku → review-large'] })
    expect(pedidos[0]!.contexto).toBeUndefined()
  })
})
