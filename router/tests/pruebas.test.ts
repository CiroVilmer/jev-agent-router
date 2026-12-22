import { describe, expect, mock, test } from 'claude-code/testing'
import { respaldo } from '../src/clasificadores'
import { decidir, type Contexto, type EntradaDecision } from '../src/decidir'
import { OVERRIDES_INICIAL, parsearComando } from '../src/overrides'
import { brazoDe, describirPruebas, pruebasDe, type Pruebas } from '../src/pruebas'

const MEDIUM = { modelo: 'sonnet', esfuerzo: 'medium' } as const
const HIGH = { modelo: 'sonnet', esfuerzo: 'high' } as const
const PRUEBAS: Pruebas = { 'build-small': { a: MEDIUM, b: HIGH } }

describe('brazoDe', () => {
  test('la misma semilla cae siempre del mismo lado', () => {
    expect(brazoDe('build-small|s1|Tarea 3')).toBe(brazoDe('build-small|s1|Tarea 3'))
  })

  test('reparte parejo tareas seguidas de muchas sesiones', () => {
    let a = 0
    for (let s = 0; s < 50; s++) for (let t = 1; t <= 10; t++) if (brazoDe(`build-small|ses-${s}|Tarea ${t}`) === 'a') a++
    expect(a).toBeGreaterThan(210)
    expect(a).toBeLessThan(290)
  })
})

describe('decidir con una prueba', () => {
  const ctx = (c: Partial<Contexto> = {}): Contexto => ({
    overrides: OVERRIDES_INICIAL, politica: { modo: 'fuego', escalones: 2, motivo: '', minutosAlReset: 10 }, clasificar: respaldo, decideReviews: false, pruebas: PRUEBAS, ...c,
  })
  const entrada = (n: number, c: Partial<EntradaDecision> = {}): EntradaDecision => ({
    descripcion: `Implement Task ${n}: x`, prompt: 'corto', subagentType: 'general-purpose', modeloPedido: undefined, fork: false, semilla: `s1|Tarea ${n}`, ...c,
  })

  test('cada tarea corre en uno de los dos, sin que el modo hot los suba, y el motivo dice cuál', async () => {
    const vistos = new Set<string>()
    for (let n = 1; n <= 12; n++) {
      const d = await decidir(entrada(n), ctx())
      const motivo = d.motivos.at(-1)!
      expect(['prueba A: sonnet·medium', 'prueba B: sonnet·high']).toContain(motivo)
      expect(d.tocar && d.escalon).toEqual(motivo.includes('A') ? MEDIUM : HIGH)
      vistos.add(motivo)
    }
    expect(vistos.size).toBe(2)
  })

  test('no toca a los otros tipos, a los fijados con /router set ni a los [pin]', async () => {
    expect((await decidir(entrada(1, { descripcion: 'Fix Task 1' }), ctx())).motivos).toEqual(['regla fix', 'política +2'])
    const fijado = await decidir(entrada(1), ctx({ overrides: { ...OVERRIDES_INICIAL, fijados: { 'build-small': { modelo: 'opus', esfuerzo: 'high' } } } }))
    expect(fijado.motivos.at(-1)).toBe('fijado con /router: opus·high')
    const pin = await decidir(entrada(1, { descripcion: 'Implement Task 1: x [pin]', modeloPedido: 'sonnet' }), ctx())
    expect(pin.motivos.some(m => m.startsWith('prueba'))).toBe(false)
  })
})

describe('/router ab', () => {
  test('parsea arrancar, ver y apagar', () => {
    expect(parsearComando('ab build-small sonnet·medium sonnet.high')).toEqual({ accion: 'prueba', tipo: 'build-small', prueba: { a: MEDIUM, b: HIGH } })
    expect(parsearComando('ab')).toEqual({ accion: 'pruebas' })
    expect(parsearComando('ab off')).toEqual({ accion: 'sin-prueba', tipo: null })
    expect(parsearComando('ab off build-small')).toEqual({ accion: 'sin-prueba', tipo: 'build-small' })
  })

  test('explica qué está mal', () => {
    for (const args of ['ab review sonnet·medium sonnet·high', 'ab build-small sonnet·medium', 'ab build-small sonnet·medium sonnet·medium', 'ab build-small gpt·x sonnet·high', 'ab off nada'])
      expect(parsearComando(args).accion).toBe('error')
  })

  test('lo guardado se valida al leerlo', () => {
    expect(pruebasDe(PRUEBAS)).toEqual(PRUEBAS)
    expect(pruebasDe({ 'build-small': { a: { modelo: 'gpt' }, b: HIGH }, nada: { a: MEDIUM, b: HIGH } })).toEqual({})
    expect(pruebasDe({ fix: { a: MEDIUM, b: HIGH, desde: 5 } })).toEqual({ fix: { a: MEDIUM, b: HIGH, desde: 5 } })
    expect(pruebasDe({ fix: { a: MEDIUM, b: HIGH, desde: 'x' } })).toEqual({ fix: { a: MEDIUM, b: HIGH } })
    expect(pruebasDe(undefined)).toEqual({})
  })

  test('describe las que corren', () => {
    expect(describirPruebas({})).toBe('Router: ninguna prueba en curso. Arrancá una con /router ab <type> <A> <B>, por ejemplo /router ab build-small sonnet·medium sonnet·high')
    expect(describirPruebas(PRUEBAS)).toBe('Router: en prueba build-small, A sonnet·medium contra B sonnet·high. Mirá cómo va con /router compare.')
  })

  test('en vivo: queda guardada para todas las sesiones, se aplica y se apaga', async ($, on) => {
    const reloj = mock.clock(on, { now: 1000 })
    const store = new Map<string, unknown>()
    on('store.get', async (_$, e) => ({ value: store.get(e.key) }))
    on('store.set', async (_$, e) => { store.set(e.key, e.value); return { value: undefined } })
    on('store.keys', async () => ({ value: [...store.keys()] }))
    on('session.id', async () => ({ value: 'ses-1' }))
    const modelos: (string | undefined)[] = []
    on('agent.spawn', async (_$, e) => { modelos.push(e.model); return { model: e.model ?? 'inherit', agentId: `ag-${modelos.length}` } })
    const lanzar = () => $.agent.spawn({
      tool_use_id: 'tu', prompt: 'x', description: 'Explore the ingest path', subagentType: 'general-purpose',
      provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-6', background: true, fork: false,
    })
    expect((await $.command.run({ command: 'router', args: 'ab explore sonnet·medium sonnet·high' })).text).toMatch(/en prueba explore/)
    expect(store.get('pruebas')).toEqual({ explore: { a: MEDIUM, b: HIGH, desde: 1000 } })
    // Repetir la misma no la reinicia; cambiar un lado, sí.
    await reloj.advance(500)
    await $.command.run({ command: 'router', args: 'ab explore sonnet·medium sonnet·high' })
    expect(store.get('pruebas')).toEqual({ explore: { a: MEDIUM, b: HIGH, desde: 1000 } })
    await $.command.run({ command: 'router', args: 'ab explore sonnet·medium opus·medium' })
    expect(store.get('pruebas')).toMatchObject({ explore: { desde: 1500 } })
    await $.command.run({ command: 'router', args: 'ab explore sonnet·medium sonnet·high' })
    await lanzar()
    expect((await $.command.run({ command: 'router', args: 'ab off' })).text).toMatch(/ninguna prueba en curso/)
    await lanzar()
    expect(modelos).toEqual(['sonnet', 'haiku'])
  })
})
