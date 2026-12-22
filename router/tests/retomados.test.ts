import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Subagente } from '../types'
import { agregarRegistro, registroDe, type Registro } from '../src/historial'
import { esRondaDeArreglo, retomar, subDeRegistro } from '../src/retomados'

const AHORA = Date.parse('2026-12-22T12:00:00Z')
const MIN = 60_000

const sub = (c: Partial<Subagente>): Subagente => ({
  agentId: 'ag-build', descripcion: 'Implement Task 3: parser', tarea: 'Tarea 3', tipo: 'build-large', pedido: 'inherit',
  elegido: 'opus·medium', escalon: { modelo: 'opus', esfuerzo: 'medium' }, motivos: ['regla build'], reasignado: false,
  inicio: 0, fin: 10, ...c,
})
const review = (c: Partial<Subagente>) => sub({ agentId: 'ag-rev', descripcion: 'Review Task 3: parser', tipo: 'review-large', inicio: 11, fin: 20, ...c })

describe('esRondaDeArreglo', () => {
  test('un build que sigue después de que terminó la review de su tarea', () => {
    const b = sub({})
    expect(esRondaDeArreglo([b, review({})], b)).toBe(true)
  })

  test('sin review de por medio (un aviso de una tarea en segundo plano) no es un arreglo', () => {
    const b = sub({})
    expect(esRondaDeArreglo([b], b)).toBe(false)
  })

  test('la review de otra tarea, la que sigue corriendo y la anterior al último fin no cuentan', () => {
    const b = sub({})
    expect(esRondaDeArreglo([b, review({ tarea: 'Tarea 4' })], b)).toBe(false)
    expect(esRondaDeArreglo([b, review({ fin: null })], b)).toBe(false)
    const yaArreglado = sub({ fin: 30 })
    expect(esRondaDeArreglo([yaArreglado, review({})], yaArreglado)).toBe(false)
  })

  test('una review cortada no encontró nada', () => {
    const b = sub({})
    expect(esRondaDeArreglo([b, review({ cortado: true })], b)).toBe(false)
  })

  test('una review retomada no es un arreglo', () => {
    const r = review({})
    expect(esRondaDeArreglo([r, review({ agentId: 'otra', fin: 40 })], r)).toBe(false)
  })
})

describe('retomar', () => {
  test('lo reabre sin tocar la decisión, y anota el arreglo', () => {
    const b = sub({})
    expect(retomar(b, [b, review({})], 50)).toEqual({ ...b, fin: null, primerFin: 10, retomas: 1, arreglos: [50] })
  })

  test('sin arreglo solo suma la retoma', () => {
    const b = sub({ retomas: 1, arreglos: [15], primerFin: 8 })
    expect(retomar(b, [b], 50)).toEqual({ ...b, fin: null, primerFin: 8, retomas: 2, arreglos: [15] })
  })
})

describe('el registro de un subagente retomado', () => {
  test('lleva el agentId, las retomas y los arreglos', () => {
    expect(registroDe(sub({ retomas: 2, arreglos: [50] }), 's1')).toMatchObject({ agentId: 'ag-build', retomas: 2, arreglos: [50] })
    expect(registroDe(sub({}), 's1')).not.toHaveProperty('retomas')
  })

  test('reemplaza al anterior del mismo agentId en vez de sumarse', () => {
    const uno = registroDe(sub({}), 's1')!
    const otro = registroDe(sub({ agentId: 'ag-otro' }), 's1')!
    const dos = registroDe(sub({ fin: 99, retomas: 1 }), 's1')!
    expect(agregarRegistro([uno, otro], dos)).toEqual([dos, otro])
  })

  test('los registros viejos, sin agentId, nunca se reemplazan', () => {
    const { agentId: _, ...viejo } = registroDe(sub({}), 's1')!
    expect(agregarRegistro([viejo], registroDe(sub({}), 's1')!)).toHaveLength(2)
  })

  test('subDeRegistro lo reconstruye, con su escalón', () => {
    const s = sub({ modo: 'normal', retomas: 1, arreglos: [50] })
    expect(subDeRegistro(registroDe(s, 's1')!)).toMatchObject({
      agentId: 'ag-build', descripcion: s.descripcion, tarea: 'Tarea 3', tipo: 'build-large', elegido: 'opus·medium',
      escalon: { modelo: 'opus', esfuerzo: 'medium' }, inicio: 0, fin: 10, retomas: 1, arreglos: [50],
    })
  })

  test('sin agentId no se puede reconstruir, y sin escalón propio queda en null', () => {
    const { agentId: _, ...viejo } = registroDe(sub({}), 's1')!
    expect(subDeRegistro(viejo)).toBe(null)
    expect(subDeRegistro(registroDe(sub({ escalon: null, elegido: 'inherit' }), 's1')!)?.escalon).toBe(null)
  })
})

const SPAWN = {
  tool_use_id: 'tu-1', prompt: 'x'.repeat(6000), description: 'Implement Task 3: parser', subagentType: 'general-purpose',
  provider: { plugin: 'engine', tier: 'core' }, model: undefined, parentModel: 'claude-opus-5-6', background: true, fork: false,
} as const
const FIN = { answer: 'listo', durationMs: 1000, isAborted: false, turnId: 't-1', reason: 'answer' } as const

function preparar(on: On, inicial: Record<string, unknown> = {}) {
  const reloj = mock.clock(on, { now: AHORA })
  const store = new Map<string, unknown>(Object.entries(inicial))
  on('store.get', async (_$, e) => ({ value: store.get(e.key) }))
  on('store.set', async (_$, e) => { store.set(e.key, e.value); return { value: undefined } })
  on('store.keys', async () => ({ value: [...store.keys()] }))
  on('session.id', async () => ({ value: 'ses-1' }))
  on('turn.complete', async (_$, e) => ({ text: e.answer }))
  const modelos: (string | undefined)[] = []
  let n = 0
  on('agent.spawn', async (_$, e) => {
    if (e.description === 'negada') return { deny: 'no' }
    modelos.push(e.model)
    return { model: e.model ?? 'inherit', agentId: e.resume?.agentId ?? `ag-${++n}` }
  })
  const registros = () => (store.get('historial:ses-1') ?? []) as Registro[]
  const hasta = async (listo: () => boolean) => { for (let i = 0; i < 40 && !listo(); i++) await reloj.settle() }
  return { reloj, store, modelos, registros, hasta }
}

describe('agent.spawn de un subagente retomado', () => {
  test('no vuelve a decidir ni suma un registro, y la review hereda la talla del build original', async ($, on) => {
    const { reloj, modelos, registros, hasta } = preparar(on)
    await $.agent.spawn(SPAWN)
    await $.turn.complete({ ...FIN, agentId: 'ag-1' })
    await hasta(() => registros().length === 1)
    await reloj.advance(5 * MIN)

    // Con un mensaje corto, antes pasaba a build-small.
    await $.agent.spawn({ ...SPAWN, prompt: 'Arreglá esto.', resume: { agentId: 'ag-1' } })
    expect(modelos).toEqual(['opus', undefined])
    await $.turn.complete({ ...FIN, turnId: 't-2', agentId: 'ag-1' })
    await hasta(() => registros()[0]?.retomas === 1)
    expect(registros()).toHaveLength(1)
    expect(registros()[0]).toMatchObject({ tipo: 'build-large', elegido: 'opus·medium', inicio: AHORA, fin: AHORA + 5 * MIN })

    await $.agent.spawn({ ...SPAWN, tool_use_id: 'tu-2', description: 'Review Task 3: parser', prompt: 'Revisá.' })
    await $.turn.complete({ ...FIN, turnId: 't-3', agentId: 'ag-2' })
    await hasta(() => registros().length === 2)
    expect(registros()[1]).toMatchObject({ tipo: 'review-large', elegido: 'opus·xhigh' })
  })

  test('en otro proceso lo recupera del historial, con su esfuerzo', async ($, on) => {
    const guardado = registroDe(sub({ agentId: 'ag-viejo', inicio: AHORA - 60 * MIN, fin: AHORA - 30 * MIN }), 'ses-1')
    const { registros, hasta } = preparar(on, { 'historial:ses-1': [guardado] })
    let esfuerzo: unknown
    on('turn.step', async function* (_$, e) {
      esfuerzo = e.effort
      return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: null, usage: null }
    })
    await $.agent.spawn({ ...SPAWN, prompt: 'Seguí.', resume: { agentId: 'ag-viejo' } })
    for await (const _ of $.turn.step({ turnId: 't-9', index: 0, model: 'claude-opus-5-6', effort: 'xhigh', messageCount: 3, agentId: 'ag-viejo' })) { /* consumir */ }
    expect(esfuerzo).toBe('medium')
    await $.turn.complete({ ...FIN, agentId: 'ag-viejo' })
    await hasta(() => registros()[0]?.retomas === 1)
    expect(registros()).toHaveLength(1)
  })

  test('en otro proceso también cuenta el arreglo: la review está en el historial', async ($, on) => {
    const build = registroDe(sub({ agentId: 'ag-b', inicio: AHORA - 60 * MIN, fin: AHORA - 40 * MIN }), 'ses-1')
    const rev = registroDe(review({ agentId: 'ag-r', inicio: AHORA - 39 * MIN, fin: AHORA - 30 * MIN }), 'ses-1')
    const { registros, hasta } = preparar(on, { 'historial:ses-1': [build, rev] })
    await $.agent.spawn({ ...SPAWN, prompt: 'Arreglá.', resume: { agentId: 'ag-b' } })
    await $.turn.complete({ ...FIN, agentId: 'ag-b' })
    await hasta(() => registros()[0]?.retomas === 1)
    expect(registros()[0]).toMatchObject({ arreglos: [AHORA], primerFin: AHORA - 40 * MIN })
    expect(registros()).toHaveLength(2)
  })

  test('si la retoma se niega, el registro queda como estaba', async ($, on) => {
    const { registros, hasta } = preparar(on)
    await $.agent.spawn(SPAWN)
    await $.turn.complete({ ...FIN, agentId: 'ag-1' })
    await hasta(() => registros().length === 1)
    const r = await $.agent.spawn({ ...SPAWN, description: 'negada', resume: { agentId: 'ag-1' } })
    expect(r.deny).toBe('no')
    // La siguiente, que sí sale, es la primera que cuenta.
    await $.agent.spawn({ ...SPAWN, resume: { agentId: 'ag-1' } })
    await $.turn.complete({ ...FIN, turnId: 't-2', agentId: 'ag-1' })
    await hasta(() => registros()[0]?.retomas !== undefined)
    expect(registros()[0]?.retomas).toBe(1)
  })

  test('si no hay rastro del subagente, sigue sin que el router lo toque', async ($, on) => {
    const { modelos, registros, reloj } = preparar(on)
    const r = await $.agent.spawn({ ...SPAWN, resume: { agentId: 'ag-desconocido' } })
    expect(r.agentId).toBe('ag-desconocido')
    expect(modelos).toEqual([undefined])
    await $.turn.complete({ ...FIN, agentId: 'ag-desconocido' })
    for (let i = 0; i < 5; i++) await reloj.settle()
    expect(registros()).toEqual([])
  })
})
