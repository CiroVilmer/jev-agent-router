import { describe, expect, test } from 'claude-code/testing'
import { esRondaDeArreglo, tallaDeFix } from '../src/tallaFix'

const h = (tipo: 'build-large' | 'build-small', revisada = false) => ({ primerBuild: { tipo, chars: 0, archivos: 0 }, revisada })

describe('esRondaDeArreglo', () => {
  test('solo con regla build y la tarea ya revisada', () => {
    expect(esRondaDeArreglo({ tipo: 'build' }, h('build-large', true))).toBe(true)
    expect(esRondaDeArreglo({ tipo: 'build' }, h('build-large', false))).toBe(false)
    expect(esRondaDeArreglo({ tipo: 'review' }, h('build-large', true))).toBe(false)
    expect(esRondaDeArreglo(null, h('build-large', true))).toBe(false)
    expect(esRondaDeArreglo({ tipo: 'build' }, null)).toBe(false)
    expect(esRondaDeArreglo({ tipo: 'build' }, undefined)).toBe(false)
  })
})

describe('tallaDeFix', () => {
  test('con primer build grande: fix-large y el motivo lo dice', () => {
    expect(tallaDeFix('Fix Task 5: hallazgos', h('build-large'))).toEqual({ tipo: 'fix-large', motivo: 'talla del build de Tarea 5 (build-large)' })
  })
  test('con primer build chico: fix-small', () => {
    expect(tallaDeFix('Fix Task 5: hallazgos', h('build-small'))).toEqual({ tipo: 'fix-small', motivo: 'talla del build de Tarea 5 (build-small)' })
  })
  test('sin build o sin historial: fix-small sin motivo', () => {
    expect(tallaDeFix('Fix wave', { primerBuild: null, revisada: true })).toEqual({ tipo: 'fix-small', motivo: null })
    expect(tallaDeFix('Fix wave', null)).toEqual({ tipo: 'fix-small', motivo: null })
  })
})
