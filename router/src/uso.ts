import type { Subagente, Tokens } from '../types'

/** Lo que trae `turn.complete` de un turno del subagente; `usage` falta si no hubo respuesta. */
export type Turno = {
  durationMs: number
  /** Por qué terminó: `answer` si respondió. */
  reason?: string
  usage?: {
    model: string
    input_tokens: number
    output_tokens: number
    cache_creation_input_tokens: number
    cache_read_input_tokens: number
  }
}

/** Le suma al subagente un turno terminado. Uno retomado tiene varios. */
export function sumarTurno({ cortado: _antes, ...s }: Subagente, { durationMs, usage, reason = 'answer' }: Turno): Subagente {
  const con: Subagente = { ...s, trabajoMs: (s.trabajoMs ?? 0) + durationMs, ...(reason === 'answer' ? {} : { cortado: true as const }) }
  if (!usage) return con
  const antes: Tokens = s.tokens ?? { salida: 0, entrada: 0, cache: 0 }
  return {
    ...con,
    modeloReal: usage.model,
    tokens: {
      salida: antes.salida + usage.output_tokens,
      entrada: antes.entrada + usage.input_tokens + usage.cache_creation_input_tokens,
      cache: antes.cache + usage.cache_read_input_tokens,
    },
  }
}
