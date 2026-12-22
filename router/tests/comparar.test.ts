import { describe, expect, mock, test } from 'claude-code/testing'
import type { Registro } from '../src/historial'
import { comparar, filasDe, huboArreglo, nombreModelo } from '../src/comparar'
import { fechaLocal } from '../src/historialMarkdown'
import { parsearComando } from '../src/overrides'

const MIN = 60_000
const reg = (c: Partial<Registro>): Registro => ({
  sesion: 's1', tarea: 'Tarea 1', tipo: 'build-small', modelo: 'sonnet', pedido: 'inherit', reasignado: true, inicio: 0, fin: 10 * MIN,
  modeloReal: 'claude-sonnet-5-6', esfuerzoReal: 'high', tokens: { salida: 1000, entrada: 1, cache: 1 }, trabajoMs: 5 * MIN, motivos: [], ...c,
})
const review = (c: Partial<Registro> = {}) => reg({ tipo: 'review-small', modelo: 'opus', modeloReal: 'claude-opus-5-6', esfuerzoReal: 'medium', inicio: 11 * MIN, fin: 15 * MIN, ...c })

describe('huboArreglo', () => {
  test('un build revisado: sí, si después lo retomaron para arreglar o hubo un fix de la tarea', () => {
    expect(huboArreglo(reg({}), [reg({}), review()])).toBe(false)
    const retomado = reg({ arreglos: [16 * MIN], primerFin: 10 * MIN, fin: 20 * MIN })
    expect(huboArreglo(retomado, [retomado, review()])).toBe(true)
    expect(huboArreglo(reg({}), [reg({}), review(), reg({ tipo: 'fix', inicio: 16 * MIN })])).toBe(true)
  })

  test('un build sin review no dice nada', () => {
    expect(huboArreglo(reg({}), [reg({})])).toBe(null)
  })

  test('una review cuenta solo lo que vino después de ella, en su tarea y su sesión', () => {
    const todos = (x: Partial<Registro>) => [review(), reg({ tipo: 'fix', ...x })]
    expect(huboArreglo(review(), todos({ inicio: 16 * MIN }))).toBe(true)
    expect(huboArreglo(review(), todos({ inicio: 12 * MIN }))).toBe(false)
    expect(huboArreglo(review(), todos({ inicio: 16 * MIN, tarea: 'Tarea 2' }))).toBe(false)
    expect(huboArreglo(review(), todos({ inicio: 16 * MIN, sesion: 's2' }))).toBe(false)
    // Otro plan de la misma sesión vuelve a usar "Task 1" horas después.
    expect(huboArreglo(review(), todos({ inicio: 15 * MIN + 7 * 60 * MIN }))).toBe(false)
  })

  test('una review retomada para verificar se cuenta desde que terminó la primera vez', () => {
    const r = review({ primerFin: 15 * MIN, fin: 23 * MIN, retomas: 1 })
    expect(huboArreglo(r, [r, reg({ tipo: 'fix', inicio: 16 * MIN })])).toBe(true)
  })

  test('una review cortada no revisó; un arreglo cortado igual hizo falta', () => {
    expect(huboArreglo(reg({}), [reg({}), review({ cortado: true })])).toBe(null)
    expect(huboArreglo(review(), [review(), reg({ tipo: 'fix', inicio: 16 * MIN, cortado: true })])).toBe(true)
  })

  test('una review sin talla (con el router apagado) también cuenta', () => {
    const r = review({ tipo: 'review' })
    expect(huboArreglo(r, [r, reg({ tipo: 'fix', inicio: 16 * MIN })])).toBe(true)
    expect(huboArreglo(reg({}), [reg({}), r])).toBe(false)
  })

  test('un build que se volvió a lanzar igual falló, aunque nadie lo haya revisado', () => {
    const primero = reg({ descripcion: 'Implement Task 1: x' })
    const otra = reg({ descripcion: 'Implement Task 1: x [pin]', tipo: 'build-large', inicio: 12 * MIN, fin: 14 * MIN })
    expect(huboArreglo(primero, [primero, otra])).toBe(true)
    expect(huboArreglo(otra, [primero, otra])).toBe(null)
    // Otro plan que reusa el número tiene otra description.
    expect(huboArreglo(primero, [primero, { ...otra, descripcion: 'Implement Task 1: y' }])).toBe(null)
  })

  test('los otros tipos y los que no nombran una tarea no se miden', () => {
    expect(huboArreglo(reg({ tipo: 'research' }), [])).toBe(null)
    expect(huboArreglo(review({ tarea: null }), [])).toBe(null)
  })
})

describe('filasDe', () => {
  test('una por tipo, modelo que respondió y esfuerzo, con medianas', () => {
    const filas = filasDe([
      reg({}), reg({ tarea: 'Tarea 2', tokens: { salida: 3000, entrada: 1, cache: 1 }, trabajoMs: 7 * MIN }),
      reg({ tarea: 'Tarea 3', esfuerzoReal: 'medium' }), reg({ tarea: 'Tarea 4', modeloReal: 'claude-sonnet-5-5' }),
    ])
    expect(filas.map(f => [f.tipo, f.corrio, f.n, f.salida, f.minutos])).toEqual([
      ['build-small', 'sonnet 5.6·high', 2, 2000, 6],
      ['build-small', 'sonnet 5.5·high', 1, 1000, 5],
      ['build-small', 'sonnet 5.6·medium', 1, 1000, 5],
    ])
  })

  test('los registros de antes, sin el modelo real, quedan afuera, y los cortados también', () => {
    expect(filasDe([reg({ modeloReal: undefined }), reg({ cortado: true })])).toEqual([])
  })

  test('los [pin] van aparte: los eligió Claude, no la tabla', () => {
    expect(filasDe([reg({}), reg({ motivos: ['[pin]: respeta el modelo que pidió Claude', 'regla build'] })]).map(f => f.corrio)).toEqual([
      'sonnet 5.6·high', 'sonnet 5.6·high [pin]',
    ])
  })
})

test('nombreModelo acorta el id', () => {
  expect(nombreModelo('claude-opus-5-6')).toBe('opus 5.6')
  expect(nombreModelo('claude-haiku-5-5-20261001')).toBe('haiku 5.5')
  expect(nombreModelo('claude-sonnet-5')).toBe('sonnet 5')
  expect(nombreModelo('otro')).toBe('otro')
})

describe('comparar', () => {
  test('el texto: una línea por fila y cómo leerlo', () => {
    const texto = comparar([reg({ arreglos: [16 * MIN], primerFin: 10 * MIN, fin: 20 * MIN }), review(), reg({ tarea: 'Tarea 9', cortado: true })], 30 * MIN, 30, {})
    expect(texto.split('\n')).toEqual([
      `Router: 2 subagentes de los últimos 30 días, por el modelo y el esfuerzo que corrieron (hay datos desde el ${fechaLocal(0)}; 1 cortado no cuenta)`,
      '',
      'review-small · opus 5.6·medium · 1 caso · 1k de salida · 5 min · arreglo después 1 de 1',
      'build-small · sonnet 5.6·high · 1 caso · 1k de salida · 5 min · arreglo después 1 de 1',
      '',
      'Salida y minutos son medianas. "Arreglo después": en un build, menos es mejor; en una review, cuántas encontraron algo.',
      'Estas filas no comparan tareas parejas: a cada escalón le tocó otro trabajo. Para elegir entre dos, usá /router ab.',
    ])
  })

  test('con una prueba, compara aparte solo las tareas que sorteó', () => {
    const texto = comparar([
      reg({ motivos: ['regla build', 'prueba A: sonnet·medium'], esfuerzoReal: 'medium' }),
      reg({ tarea: 'Tarea 2', motivos: ['regla build', 'prueba B: sonnet·high'] }),
      reg({ tarea: 'Tarea 3' }),
    ], 30 * MIN, 30, { 'build-small': { a: { modelo: 'sonnet', esfuerzo: 'medium' }, b: { modelo: 'sonnet', esfuerzo: 'high' } } })
    expect(texto).toContain([
      'Prueba de build-small',
      'A · sonnet 5.6·medium · 1 caso · 1k de salida · 5 min',
      'B · sonnet 5.6·high · 1 caso · 1k de salida · 5 min',
      'Se reparten al azar, así que se pueden comparar. Con menos de 30 casos por lado, una diferencia puede ser suerte.',
    ].join('\n'))
  })

  test('una prueba nueva no hereda los casos de la anterior, aunque compartan un lado', () => {
    const texto = comparar([
      reg({ motivos: ['prueba A: sonnet·medium'], inicio: 1 * MIN }),
      reg({ tarea: 'Tarea 2', motivos: ['prueba A: sonnet·medium'], inicio: 12 * MIN, fin: 13 * MIN }),
    ], 30 * MIN, 30, { 'build-small': { a: { modelo: 'sonnet', esfuerzo: 'medium' }, b: { modelo: 'opus', esfuerzo: 'medium' }, desde: 11 * MIN } })
    expect(texto).toContain('A · sonnet 5.6·high · 1 caso ·')
  })

  test('sin datos lo dice', () => {
    expect(comparar([], 0, 30, {})).toBe('Router: todavía no hay subagentes con el modelo real guardado en los últimos 30 días. Se guardan desde esta versión.')
  })
})

test('/router compare [days] parsea los días', () => {
  expect(parsearComando('compare')).toEqual({ accion: 'comparar', dias: 30 })
  expect(parsearComando('compare 7')).toEqual({ accion: 'comparar', dias: 7 })
  expect(parsearComando('compare x').accion).toBe('error')
})

test('/router compare en vivo lee el historial guardado', async ($, on) => {
  mock.clock(on, { now: 30 * MIN })
  const guardado: Record<string, unknown> = { 'historial:s1': [reg({}), review()] }
  on('store.get', async (_$, e) => ({ value: guardado[e.key] }))
  on('store.keys', async () => ({ value: Object.keys(guardado) }))
  on('session.id', async () => ({ value: 's2' }))
  const { text } = await $.command.run({ command: 'router', args: 'compare' })
  expect(text).toContain('build-small · sonnet 5.6·high · 1 caso')
})
