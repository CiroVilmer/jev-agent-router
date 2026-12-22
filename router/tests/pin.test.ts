import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Overrides } from '../types'
import { respaldo } from '../src/clasificadores'
import { decidir, escalonDePin, type Contexto, type EntradaDecision } from '../src/decidir'
import { OVERRIDES_INICIAL } from '../src/overrides'

const ctx = (overrides: Overrides = OVERRIDES_INICIAL): Contexto => ({
  overrides, politica: { modo: 'normal', escalones: 0, motivo: '', minutosAlReset: null }, clasificar: respaldo, decideReviews: false,
})
const pedido = (c: Partial<EntradaDecision>): EntradaDecision => ({
  descripcion: '', prompt: 'corto', subagentType: 'general-purpose', modeloPedido: 'opus', fork: false, ...c,
})

describe('escalonDePin', () => {
  test('si el tipo corre en el modelo pedido, usa su esfuerzo', () => {
    expect(escalonDePin('opus', { modelo: 'opus', esfuerzo: 'medium' })).toEqual({ modelo: 'opus', esfuerzo: 'medium' })
    expect(escalonDePin('claude-opus-5-6', { modelo: 'opus', esfuerzo: 'xhigh' })).toEqual({ modelo: 'opus', esfuerzo: 'xhigh' })
  })

  test('si corre en otro, el escalón más cercano del modelo pedido', () => {
    expect(escalonDePin('opus', { modelo: 'haiku', esfuerzo: 'high' })).toEqual({ modelo: 'opus', esfuerzo: 'medium' })
    expect(escalonDePin('sonnet', { modelo: 'opus', esfuerzo: 'medium' })).toEqual({ modelo: 'sonnet', esfuerzo: 'high' })
    expect(escalonDePin('haiku', { modelo: 'opus', esfuerzo: 'xhigh' })).toEqual({ modelo: 'haiku', esfuerzo: 'high' })
  })

  test('subir de modelo nunca deja el esfuerzo en low: arranca en medium', () => {
    expect(escalonDePin('sonnet', { modelo: 'haiku', esfuerzo: 'high' })).toEqual({ modelo: 'sonnet', esfuerzo: 'medium' })
  })

  test('sin modelo pedido, o con uno que no está en la escalera, no opina', () => {
    expect(escalonDePin(undefined, { modelo: 'opus', esfuerzo: 'medium' })).toBe(null)
    expect(escalonDePin('fable', { modelo: 'opus', esfuerzo: 'medium' })).toBe(null)
  })
})

describe('decidir con [pin]', () => {
  test('no toca el modelo, pero dice el tipo y el esfuerzo que le toca', async () => {
    const d = await decidir(pedido({ descripcion: 'Re-review Task 4: DOC-05 [pin]' }), ctx())
    expect(d).toEqual({
      tocar: false, tipo: 're-review', escalon: { modelo: 'opus', esfuerzo: 'medium' },
      motivos: ['[pin]: respeta el modelo que pidió Claude', 'regla re-review', 'esfuerzo de re-review: medium'],
    })
  })

  test('el [pin] adelante no esconde el verbo', async () => {
    const d = await decidir(pedido({ descripcion: '[pin] Implement the invoicing records', prompt: 'a'.repeat(6000) }), ctx())
    expect(d).toMatchObject({ tocar: false, tipo: 'build-large', escalon: { modelo: 'opus', esfuerzo: 'medium' } })
  })

  test('/router allow no le cambia el modelo a un pin', async () => {
    const d = await decidir(pedido({ descripcion: 'Review Task 2 [pin]' }), ctx({ ...OVERRIDES_INICIAL, permitidos: ['sonnet'] }))
    expect(d).toMatchObject({ tocar: false, escalon: { modelo: 'opus', esfuerzo: 'medium' } })
  })

  test('sin modelo pedido queda como estaba: hereda todo de la sesión', async () => {
    const d = await decidir(pedido({ descripcion: 'Review Task 2 [pin]', modeloPedido: undefined }), ctx())
    expect(d).toEqual({ tocar: false, tipo: 'review-small', motivos: ['[pin]: respeta el modelo que pidió Claude', 'regla review', 'respaldo → review-small'] })
  })
})

const AHORA = Date.parse('2026-12-22T12:00:00Z')
const SPAWN = {
  tool_use_id: 'tu-1', prompt: 'corto', description: 'Re-review Task 3: parser [pin]', subagentType: 'general-purpose',
  provider: { plugin: 'engine', tier: 'core' }, model: 'opus', parentModel: 'claude-opus-5-6', background: true, fork: false,
} as const

/** Lanza un pin y devuelve el esfuerzo con el que salieron sus dos primeros pasos; `propio` es el que le puso la llamada o su definición. */
async function esfuerzosDe($: any, on: On, propio: string | undefined, spawn: Record<string, unknown> = {}, listaFalla = false, estadoFalla = false) {
  mock.clock(on, { now: AHORA })
  mock.store(on)
  let modelo: string | undefined
  let listas = 0
  let trabado = false
  on('state.set', async (_$: any, e: any, next: any) => (trabado ? { deny: 'estado caído' } : next(e)))
  on('agent.spawn', async (_$, e) => { modelo = e.model; return { model: e.model ?? 'inherit', agentId: 'ag-1' } })
  on('agent.list', async () => {
    listas++
    if (listaFalla) return { deny: 'sin lista' } as any
    return { value: [{ id: 'ag-1', description: '', type: 'general-purpose', status: 'running', kind: 'local_agent', taskStatus: 'running', label: '', startTime: 0, cwd: '', tokenCount: 0, ...(propio ? { effort: propio } : {}) }] } as any
  })
  const esfuerzos: unknown[] = []
  on('turn.step', async function* (_$, e) {
    esfuerzos.push(e.effort)
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: null, usage: null }
  })
  await $.agent.spawn({ ...SPAWN, ...spawn })
  trabado = estadoFalla
  for (const index of [0, 1])
    for await (const _ of $.turn.step({ turnId: 't-1', index, model: 'claude-opus-5-6', effort: propio ?? 'xhigh', messageCount: 3, agentId: 'ag-1' })) { /* consumir */ }
  return { modelo, esfuerzos, listas }
}

const PANE = { width: 80, bodyColumns: 76, bodyRows: 24 }

describe('un [pin] en vivo', () => {
  test('sin esfuerzo propio usa el de su tipo, no el de la sesión', async ($, on) => {
    expect(await esfuerzosDe($, on, undefined)).toEqual({ modelo: 'opus', esfuerzos: ['medium', 'medium'], listas: 1 })
  })

  test('con esfuerzo propio (de la llamada o de la definición del agente) se respeta', async ($, on) => {
    expect(await esfuerzosDe($, on, 'xhigh')).toEqual({ modelo: 'opus', esfuerzos: ['xhigh', 'xhigh'], listas: 1 })
  })

  test('si no se puede saber, no lo toca', async ($, on) => {
    expect((await esfuerzosDe($, on, undefined, {}, true)).esfuerzos).toEqual(['xhigh', 'xhigh'])
  })

  test('si no se puede anotar, el paso sale igual, sin tocar', async ($, on) => {
    expect((await esfuerzosDe($, on, undefined, {}, false, true)).esfuerzos).toEqual(['xhigh', 'xhigh'])
  })

  test('sin [pin] no hace falta preguntar', async ($, on) => {
    expect(await esfuerzosDe($, on, undefined, { description: 'Re-review Task 3: parser' })).toEqual({ modelo: 'opus', esfuerzos: ['medium', 'medium'], listas: 0 })
  })
})
