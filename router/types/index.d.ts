export type Tipo =
  | 'review-final'
  | 'review'
  | 'review-large'
  | 'review-small'
  | 're-review'
  | 'build-large'
  | 'build-small'
  | 'fix'
  | 'explore'
  | 'research'
  | 'extract'
  | 'write'

export type Modelo = 'haiku' | 'sonnet' | 'opus'

export type Esfuerzo = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** Un punto de la escalera: modelo y esfuerzo. Solo falta el esfuerzo en escalones de Haiku guardados antes de la fase 5. */
export type Escalon = { modelo: Modelo; esfuerzo?: Esfuerzo }

/** Lo que el usuario fijó con /router durante la sesión. */
export type Overrides = {
  activo: boolean
  permitidos: Modelo[] | null
  fijados: Partial<Record<Tipo, Escalon>>
}

/** La ventana de 5 horas como la reportó session.measure. */
export type LecturaUso = { usado: number; resetsAt: string }

/** Tokens de un subagente: `entrada` es la que no salió del caché y `cache`, la que sí. */
export type Tokens = { salida: number; entrada: number; cache: number }

/** Un subagente lanzado en la sesión y lo que decidió el router. */
export type Subagente = {
  agentId: string
  descripcion: string
  tarea: string | null
  tipo: Tipo | null
  pedido: string
  /**
   * El modelo con el que corre de verdad: `model` del spawn o, si hereda, el del padre. Puede
   * faltar en un subagente registrado antes de que existiera el campo.
   */
  modeloEfectivo?: string
  elegido: string
  escalon: Escalon | null
  motivos: string[]
  reasignado: boolean
  inicio: number
  fin: number | null
  /**
   * El modo de la política de 5 h al momento del spawn (el `Modo` de src/politica.ts). Falta en
   * un subagente registrado antes de que existiera el campo, o si leer la política falló.
   */
  modo?: 'fuego' | 'sobra' | 'normal'
  /** El `tool_use_id` de la llamada a Agent que lo lanzó: une el spawn con su `tool.call`. */
  toolUseId?: string
  /**
   * Un `[pin]` con el esfuerzo de su tipo. `por-ver` hasta su primer paso: ahí se mira si la llamada
   * o la definición del agente traían uno propio, que gana.
   */
  pin?: 'por-ver' | 'visto'
  /** Cuántas veces siguió después de terminar (un SendMessage, el aviso de una tarea en segundo plano). */
  retomas?: number
  /** Cuándo terminó la primera vez, si lo retomaron: `fin` pasa a ser el último. */
  primerFin?: number
  /** Cuándo se lo retomó para arreglar lo que encontró una review de su tarea (src/retomados.ts). */
  arreglos?: number[]
  /** El id del modelo que respondió. El alias elegido no dice la versión: opus fue 5.5 y después 5.6. */
  modeloReal?: string
  /** El esfuerzo que salió en su último pedido, también si el router no lo tocó. */
  esfuerzoReal?: Esfuerzo | number
  tokens?: Tokens
  /** La suma de sus turnos. Entre `inicio` y `fin` puede haber horas de espera si lo retomaron. */
  trabajoMs?: number
  /** Su último turno no terminó en una respuesta (interrupción, error, rechazo): no sirve para comparar. */
  cortado?: true
}

export type Pestana = 'curso' | 'metricas' | 'historial'

declare module 'claude-code' {
  interface PluginState {
    'agent-router': {
      subagentes: Subagente[]
      overrides: Overrides
      lectura: LecturaUso | null
      pestana: Pestana
    }
  }
}
