import { describe, expect, test } from 'claude-code/testing'
import { esRondaDeArreglo, tallaDeFix } from '../src/tallaFix'

const h = (tipo: 'build-large' | 'build-small', revisada = false) => ({ primerBuild: { tipo, chars: 0, archivos: 0 }, primeraDescripcion: 'Implement Task 1: A', revisada })

describe('esRondaDeArreglo', () => {
  test('solo con regla build, el ciclo ya revisado y la misma description que su primer build', () => {
    const D = 'Implement Task 1: A'
    expect(esRondaDeArreglo({ tipo: 'build', regla: 'r' }, h('build-large', true), D)).toBe(true)
    expect(esRondaDeArreglo({ tipo: 'build', regla: 'r' }, h('build-large', true), '  ' + D + ' ')).toBe(true)
    expect(esRondaDeArreglo({ tipo: 'build', regla: 'r' }, h('build-large', false), D)).toBe(false)
    expect(esRondaDeArreglo({ tipo: 'review', regla: 'r' }, h('build-large', true), D)).toBe(false)
    expect(esRondaDeArreglo(null, h('build-large', true), D)).toBe(false)
    expect(esRondaDeArreglo({ tipo: 'build', regla: 'r' }, null, D)).toBe(false)
    expect(esRondaDeArreglo({ tipo: 'build', regla: 'r' }, undefined, D)).toBe(false)
  })
  test('otra description (un plan nuevo que reusa el número de tarea) no es una ronda de arreglo', () => {
    expect(esRondaDeArreglo({ tipo: 'build', regla: 'r' }, h('build-large', true), 'Implement Task 1: B')).toBe(false)
    expect(esRondaDeArreglo({ tipo: 'build', regla: 'r' }, { primerBuild: null, primeraDescripcion: null, revisada: true }, 'Implement Task 1: A')).toBe(false)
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
    expect(tallaDeFix('Fix wave', { primerBuild: null, primeraDescripcion: null, revisada: true })).toEqual({ tipo: 'fix-small', motivo: null })
    expect(tallaDeFix('Fix wave', null)).toEqual({ tipo: 'fix-small', motivo: null })
  })
})
