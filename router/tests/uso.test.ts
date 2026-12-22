import { describe, expect, mock, test } from 'claude-code/testing'
import type { Subagente } from '../types'
import { DIAS_HISTORIAL, historialDe, registroDe, type Registro } from '../src/historial'
import { subDeRegistro } from '../src/retomados'
import { sumarTurno } from '../src/uso'

const sub = (c: Partial<Subagente> = {}): Subagente => ({
  agentId: 'ag-1', descripcion: 'Fix Task 1', tarea: 'Tarea 1', tipo: 'fix', pedido: 'inherit', elegido: 'sonnet·high',
  escalon: { modelo: 'sonnet', esfuerzo: 'high' }, motivos: [], reasignado: true, inicio: 0, fin: null, ...c,
})
const USO = { model: 'claude-sonnet-5-6', input_tokens: 10, output_tokens: 500, cache_creation_input_tokens: 40, cache_read_input_tokens: 900 }

describe('sumarTurno', () => {
  test('anota el modelo que respondió, los tokens y el tiempo de trabajo', () => {
    expect(sumarTurno(sub(), { usage: USO, durationMs: 2000 })).toEqual(sub({
      modeloReal: 'claude-sonnet-5-6', tokens: { salida: 500, entrada: 50, cache: 900 }, trabajoMs: 2000,
    }))
  })

  test('un turno más (lo retomaron) se suma', () => {
    const uno = sumarTurno(sub(), { usage: USO, durationMs: 2000 })
    expect(sumarTurno(uno, { usage: USO, durationMs: 500 })).toMatchObject({ tokens: { salida: 1000, entrada: 100, cache: 1800 }, trabajoMs: 2500 })
  })

  test('sin uso solo suma el tiempo', () => {
    expect(sumarTurno(sub(), { durationMs: 300 })).toEqual(sub({ trabajoMs: 300 }))
  })

  test('uno que no llegó a responder queda cortado, hasta que lo retoman y responde', () => {
    const cortado = sumarTurno(sub(), { usage: USO, durationMs: 300, reason: 'error' })
    expect(cortado.cortado).toBe(true)
    expect(sumarTurno(sub(), { durationMs: 1, reason: 'aborted' }).cortado).toBe(true)
    expect(registroDe({ ...cortado, fin: 9 }, 's1')).toMatchObject({ cortado: true })
    expect(sumarTurno(cortado, { usage: USO, durationMs: 300, reason: 'answer' })).not.toHaveProperty('cortado')
  })
})

describe('el registro', () => {
  const lleno = sub({ fin: 9, modeloReal: 'claude-sonnet-5-6', esfuerzoReal: 'high', tokens: { salida: 500, entrada: 50, cache: 900 }, trabajoMs: 2000 })

  test('guarda lo que pasó de verdad y lo devuelve igual', () => {
    const r = registroDe(lleno, 's1')!
    expect(r).toMatchObject({ modeloReal: 'claude-sonnet-5-6', esfuerzoReal: 'high', tokens: { salida: 500, entrada: 50, cache: 900 }, trabajoMs: 2000 })
    expect(historialDe([r])).toEqual([r])
    expect(subDeRegistro(r)).toMatchObject({ tokens: { salida: 500, entrada: 50, cache: 900 }, trabajoMs: 2000, modeloReal: 'claude-sonnet-5-6' })
  })

  test('un campo malformado se descarta sin tirar el registro', () => {
    const r = { ...registroDe(lleno, 's1')!, modeloReal: 3, esfuerzoReal: {}, tokens: { salida: 'x' }, trabajoMs: null }
    const [limpio] = historialDe([r])
    for (const campo of ['modeloReal', 'esfuerzoReal', 'tokens', 'trabajoMs']) expect(limpio).not.toHaveProperty(campo)
    expect(limpio?.tarea).toBe('Tarea 1')
  })

  test('el historial guarda 60 días: con 14 no se junta una muestra por modelo y esfuerzo', () => {
    expect(DIAS_HISTORIAL).toBe(60)
  })
})

test('en vivo, un paso sin esfuerzo borra el del paso anterior', async ($, on) => {
  const reloj = mock.clock(on, { now: 1000 })
  const store = new Map<string, unknown>()
  on('store.get', async (_$, e) => ({ value: store.get(e.key) }))
  on('store.set', async (_$, e) => { store.set(e.key, e.value); return { value: undefined } })
  on('store.keys', async () => ({ value: [...store.keys()] }))
  on('session.id', async () => ({ value: 'ses-1' }))
  on('agent.spawn', async (_$, e) => ({ model: e.model ?? 'inherit', agentId: 'ag-1' }))
  on('turn.complete', async (_$, e) => ({ text: e.answer }))
  on('turn.step', async function* (_$, e) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: null, usage: null } })
  await $.agent.spawn({
    tool_use_id: 'tu-1', prompt: 'x', description: 'Fix Task 1', subagentType: 'general-purpose',
    provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-6', background: true, fork: false,
  })
  // El segundo paso cae a otro modelo, que no lleva esfuerzo.
  for (const paso of [{ index: 0, model: 'claude-sonnet-5-6', effort: 'xhigh' as const }, { index: 1, model: 'claude-otro' }])
    for await (const _ of $.turn.step({ turnId: 't-1', messageCount: 3, agentId: 'ag-1', ...paso })) { /* consumir */ }
  await $.turn.complete({ answer: 'listo', durationMs: 1, isAborted: false, turnId: 't-1', reason: 'answer', agentId: 'ag-1', usage: { ...USO, model: 'claude-otro' } })
  const registros = () => (store.get('historial:ses-1') ?? []) as Registro[]
  for (let i = 0; i < 30 && !registros().length; i++) await reloj.settle()
  expect(registros()[0]?.modeloReal).toBe('claude-otro')
  expect(registros()[0]).not.toHaveProperty('esfuerzoReal')
})

test('en vivo, el registro lleva el modelo que respondió y el esfuerzo que se mandó', async ($, on) => {
  const reloj = mock.clock(on, { now: 1000 })
  const store = new Map<string, unknown>()
  on('store.get', async (_$, e) => ({ value: store.get(e.key) }))
  on('store.set', async (_$, e) => { store.set(e.key, e.value); return { value: undefined } })
  on('store.keys', async () => ({ value: [...store.keys()] }))
  on('session.id', async () => ({ value: 'ses-1' }))
  on('agent.spawn', async (_$, e) => ({ model: e.model ?? 'inherit', agentId: 'ag-1' }))
  on('turn.complete', async (_$, e) => ({ text: e.answer }))
  on('turn.step', async function* (_$, e) { return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: null, usage: null } })
  await $.agent.spawn({
    tool_use_id: 'tu-1', prompt: 'x', description: 'Fix Task 1', subagentType: 'general-purpose',
    provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-6', background: true, fork: false,
  })
  for await (const _ of $.turn.step({ turnId: 't-1', index: 0, model: 'claude-sonnet-5-6', effort: 'xhigh', messageCount: 3, agentId: 'ag-1' })) { /* consumir */ }
  await $.turn.complete({ answer: 'listo', durationMs: 2000, isAborted: false, turnId: 't-1', reason: 'answer', agentId: 'ag-1', usage: USO })
  const registros = () => (store.get('historial:ses-1') ?? []) as Registro[]
  for (let i = 0; i < 30 && !registros().length; i++) await reloj.settle()
  expect(registros()[0]).toMatchObject({
    elegido: 'sonnet·high', modeloReal: 'claude-sonnet-5-6', esfuerzoReal: 'high', tokens: { salida: 500, entrada: 50, cache: 900 }, trabajoMs: 2000,
  })
})
