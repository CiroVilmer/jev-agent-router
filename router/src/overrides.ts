import type { Escalon, Modelo, Overrides, Tipo } from '../types'
import type { Suite } from './banco'
import { SUITES } from './banco'
import { DIAS_COMPARAR } from './comparar'
import { describirPruebas, type Prueba } from './pruebas'
import { formatEscalon, MODELOS, parseEscalon, TIPOS_FINALES } from './taxonomia'

export const OVERRIDES_INICIAL: Overrides = { activo: true, permitidos: null, fijados: {} }

export type Comando =
  | { accion: 'panel' }
  | { accion: 'on' }
  | { accion: 'off' }
  | { accion: 'reset' }
  | { accion: 'permitir'; modelos: Modelo[] }
  | { accion: 'fijar'; tipo: Tipo; escalon: Escalon }
  | { accion: 'banco'; max: number | null; solo: 'haiku' | 'jev' | 'local' | null; suite: Suite | 'todas' | null; concurrencia: number | null; tokens: number | null }
  | { accion: 'historial'; dias: number }
  | { accion: 'comparar'; dias: number }
  | { accion: 'pruebas' }
  | { accion: 'prueba'; tipo: Tipo; prueba: Prueba }
  | { accion: 'sin-prueba'; tipo: Tipo | null }
  | { accion: 'hot'; valor: boolean | null }
  | { accion: 'error'; mensaje: string }

export const AYUDA =
  'Usage: /router · /router on|off|reset · /router hot on|off · /router allow sonnet,opus · /router set <type> <model>·<effort> · /router history [days] · /router compare [days] · /router ab <type> <A> <B> · /router bench'

const USO_BANCO = 'Usage: /router bench [--suite tipos|talla|review|todas] [--solo haiku|jev|local] [--max N] [--concurrencia N] [--tokens N]'

function parsearBanco(resto: readonly string[]): Comando {
  let max: number | null = null
  let solo: 'haiku' | 'jev' | 'local' | null = null
  let suite: Suite | 'todas' | null = null
  let concurrencia: number | null = null
  let tokens: number | null = null
  const entero = (valor: string | undefined) => (valor !== undefined && /^\d+$/.test(valor) && Number(valor) >= 1 ? Number(valor) : null)
  for (let i = 0; i < resto.length; i += 2) {
    const opcion = resto[i]!.toLowerCase()
    const valor = resto[i + 1]
    if (opcion === '--max') {
      max = entero(valor)
      if (max === null) return { accion: 'error', mensaje: `--max pide un número de casos mayor que 0. ${USO_BANCO}` }
    } else if (opcion === '--concurrencia') {
      concurrencia = entero(valor)
      if (concurrencia === null) return { accion: 'error', mensaje: `--concurrencia pide un número mayor que 0. ${USO_BANCO}` }
    } else if (opcion === '--tokens') {
      tokens = entero(valor)
      if (tokens === null) return { accion: 'error', mensaje: `--tokens pide un número de casos mayor que 0. ${USO_BANCO}` }
    } else if (opcion === '--solo') {
      const v = valor?.toLowerCase()
      if (v !== 'haiku' && v !== 'jev' && v !== 'local') return { accion: 'error', mensaje: `--solo es haiku, jev o local, no "${valor ?? ''}". ${USO_BANCO}` }
      solo = v
    } else if (opcion === '--suite') {
      const v = valor?.toLowerCase()
      if (v !== 'todas' && !(SUITES as readonly string[]).includes(v ?? '')) return { accion: 'error', mensaje: `--suite es tipos, talla, review o todas, no "${valor ?? ''}". ${USO_BANCO}` }
      suite = v as Suite | 'todas'
    } else {
      return { accion: 'error', mensaje: `Opción desconocida: ${resto[i]}. ${USO_BANCO}` }
    }
  }
  // El banco viejo (sin --suite) solo conoce haiku y jev, y no toma muestra de tokens.
  if (suite === null && solo === 'local') return { accion: 'error', mensaje: `--solo local pide --suite. ${USO_BANCO}` }
  if (suite === null && tokens !== null) return { accion: 'error', mensaje: `--tokens pide --suite. ${USO_BANCO}` }
  return { accion: 'banco', max, solo, suite, concurrencia, tokens }
}

/** Días del export de `/router history` cuando no se dicen. */
export const DIAS_EXPORT = 7

function parsearHistorial(resto: readonly string[]): Comando {
  if (resto.length === 0) return { accion: 'historial', dias: DIAS_EXPORT }
  const [dias] = resto
  if (resto.length > 1 || !/^\d+$/.test(dias!) || Number(dias) < 1) {
    return { accion: 'error', mensaje: `Usage: /router history [days], con días mayor que 0 (${DIAS_EXPORT} si no lo decís)` }
  }
  return { accion: 'historial', dias: Number(dias) }
}

const USO_AB = 'Usage: /router ab <type> <A> <B> · /router ab off [type] · /router ab'

function parsearPrueba(resto: readonly string[]): Comando {
  if (resto.length === 0) return { accion: 'pruebas' }
  const apagar = resto[0]!.toLowerCase() === 'off'
  const tipo = (apagar ? resto[1] : resto[0])?.toLowerCase()
  if (apagar && tipo === undefined) return { accion: 'sin-prueba', tipo: null }
  if (!(TIPOS_FINALES as readonly string[]).includes(tipo!)) {
    return { accion: 'error', mensaje: `Tipo no válido: ${tipo}. Tipos: ${TIPOS_FINALES.join(', ')}. ${USO_AB}` }
  }
  if (apagar) return { accion: 'sin-prueba', tipo: tipo as Tipo }
  const [a, b] = [parseEscalon(resto[1] ?? ''), parseEscalon(resto[2] ?? '')]
  if (!a || !b || resto.length > 3) return { accion: 'error', mensaje: `Decime dos escalones, por ejemplo sonnet·medium sonnet·high. ${USO_AB}` }
  if (formatEscalon(a) === formatEscalon(b)) return { accion: 'error', mensaje: `Los dos lados son ${formatEscalon(a)}: no hay nada que comparar. ${USO_AB}` }
  return { accion: 'prueba', tipo: tipo as Tipo, prueba: { a, b } }
}

function parsearComparar(resto: readonly string[]): Comando {
  const [dias = String(DIAS_COMPARAR), ...sobra] = resto
  if (sobra.length > 0 || !/^\d+$/.test(dias) || Number(dias) < 1) {
    return { accion: 'error', mensaje: `Usage: /router compare [days], con días mayor que 0 (${DIAS_COMPARAR} si no lo decís)` }
  }
  return { accion: 'comparar', dias: Number(dias) }
}

export function parsearComando(args: string): Comando {
  const [verbo = '', ...resto] = args.trim().split(/\s+/).filter(Boolean)
  switch (verbo.toLowerCase()) {
    case '':
    case 'panel':
      return { accion: 'panel' }
    case 'on':
      return { accion: 'on' }
    case 'off':
      return { accion: 'off' }
    case 'reset':
      return { accion: 'reset' }
    case 'allow':
    case 'permitir': {
      const modelos = resto.join(',').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
      const malos = modelos.filter(m => !(MODELOS as readonly string[]).includes(m))
      if (modelos.length === 0) {
        return { accion: 'error', mensaje: 'Decime qué modelos: /router allow sonnet,opus' }
      }
      if (malos.length > 0) {
        return { accion: 'error', mensaje: `Modelos no válidos: ${malos.join(', ')}. ${AYUDA}` }
      }
      return { accion: 'permitir', modelos: [...new Set(modelos)] as Modelo[] }
    }
    case 'set':
    case 'fijar': {
      const [tipo, ...escalonTexto] = resto
      const validos: readonly string[] = [...TIPOS_FINALES, 'review']
      if (tipo === undefined || !validos.includes(tipo.toLowerCase())) {
        return { accion: 'error', mensaje: `Tipo no válido: ${tipo ?? '(vacío)'}. Tipos: ${validos.join(', ')}` }
      }
      const escalon = parseEscalon(escalonTexto.join(' '))
      if (!escalon) {
        return {
          accion: 'error',
          mensaje: `Escalón no válido: "${escalonTexto.join(' ')}". Ejemplos: opus·xhigh, sonnet·medium, haiku·high`,
        }
      }
      return { accion: 'fijar', tipo: tipo.toLowerCase() as Tipo, escalon }
    }
    case 'hot': {
      const [valor, ...sobra] = resto.map(s => s.toLowerCase())
      if (sobra.length > 0 || (valor !== undefined && valor !== 'on' && valor !== 'off')) {
        return { accion: 'error', mensaje: 'Uso: /router hot on|off (sin nada, dice cómo está)' }
      }
      return { accion: 'hot', valor: valor === undefined ? null : valor === 'on' }
    }
    case 'bench':
    case 'banco':
      return parsearBanco(resto)
    case 'history':
    case 'historial':
      return parsearHistorial(resto)
    case 'compare':
    case 'comparar':
      return parsearComparar(resto)
    case 'ab':
      return parsearPrueba(resto)
    default:
      return { accion: 'error', mensaje: `No entiendo "${verbo}". ${AYUDA}` }
  }
}

export function aplicarComando(o: Overrides, c: Comando): Overrides {
  switch (c.accion) {
    case 'on':
      return { ...o, activo: true }
    case 'off':
      return { ...o, activo: false }
    case 'reset':
      return OVERRIDES_INICIAL
    case 'permitir':
      return { ...o, permitidos: c.modelos }
    case 'fijar':
      // `set review` (legado) fija las dos tallas.
      if (c.tipo === 'review') {
        return { ...o, fijados: { ...o.fijados, 'review-large': c.escalon, 'review-small': c.escalon } }
      }
      return { ...o, fijados: { ...o.fijados, [c.tipo]: c.escalon } }
    default:
      return o
  }
}

export function describirComando(c: Comando): string {
  switch (c.accion) {
    case 'on':
      return 'Router: prendido.'
    case 'off':
      return 'Router: apagado. Los subagentes salen con lo que pide Claude.'
    case 'reset':
      return 'Router: sin overrides en esta sesión.'
    case 'permitir':
      return `Router: en esta sesión solo se usan ${c.modelos.join(', ')}.`
    case 'fijar':
      if (c.tipo === 'review') {
        return `Router: review-large y review-small quedan fijados en ${formatEscalon(c.escalon)} para esta sesión.`
      }
      return `Router: ${c.tipo} queda fijado en ${formatEscalon(c.escalon)} para esta sesión.`
    case 'error':
      return c.mensaje
    case 'panel':
      return 'Panel del router abierto.'
    case 'banco':
      return 'Router: corriendo el banco de prueba.'
    case 'hot':
      if (c.valor === true) {
        return 'Router: modo hot prendido, también para las próximas sesiones. Cerca del reset de la ventana de 5 h, con uso de sobra, los subagentes suben uno o dos escalones.'
      }
      if (c.valor === false) return 'Router: modo hot apagado, también para las próximas sesiones. Cada tipo de tarea corre en su modelo base.'
      return 'Uso: /router hot on|off'
    case 'comparar':
      return 'Router: comparando modelos y esfuerzos.'
    case 'pruebas':
    case 'sin-prueba':
      return describirPruebas({})
    case 'prueba':
      return describirPruebas({ [c.tipo]: c.prueba })
    case 'historial':
      return `Router: exportando el historial de ${c.dias === 1 ? 'el último día' : `los últimos ${c.dias} días`}.`
  }
}

export function tienePin(descripcion: string): boolean {
  return /\[pin\]/i.test(descripcion)
}

/** La description sin la marca, para que un `[pin]` adelante no les esconda el verbo a las reglas. */
export function sinPin(descripcion: string): string {
  return descripcion.replace(/\s*\[pin\]\s*/gi, ' ').trim()
}

/**
 * La sección `router:pin` del system prompt: le saca a Claude la elección del modelo y le pide usar
 * ese razonamiento en descomponer y paralelizar sin conflictos. Cómo nombrar los subagentes va en
 * la descripción de la tool Agent (CONVENCION_AGENT), donde Claude lo lee al usarla.
 */
export const LINEA_ROUTER =
  'Router de subagentes activo: el modelo y el esfuerzo de cada subagente los elige un router ' +
  'según el tipo de tarea y según cuánto queda de la ventana de 5 horas. No gastes razonamiento ' +
  'eligiendo `model` para los subagentes. Usá ese tiempo en descomponer bien el trabajo: lanzá en ' +
  'paralelo las tareas independientes y serializá las que tocan los mismos archivos, comparten ' +
  'estado o dependen del resultado de otra. Cómo nombrar cada subagente está en la descripción ' +
  'de la tool Agent.'
