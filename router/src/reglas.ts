import type { Tipo } from '../types'

export type ResultadoRegla = { tipo: Tipo | 'build'; regla: string } | null

// Leer documentos y pasar a texto lo que dicen. "Extract" y "Transcribe" alcanzan, salvo que hablen
// de código ("Extract the helper into utils"); "Read" y "Leer" tienen que nombrar un documento,
// porque leer un módulo es explorar. "Write … visual reading" es como lo nombra Claude cuando la
// lectura termina en un archivo.
const DE_CODIGO = String.raw`\b(components?|helpers?|functions?|modules?|class(es)?|hooks?|services?|utils?|interfaces?|packages?|methods?|logic|parsers?|schemas?|tests?|constants?|middlewares?|endpoints?)\b|\.(tsx?|jsx?|mjs|py|go|rs)\b`
const DOCUMENTO = String.raw`\b(pp?\.?\s?\d|pages?|p[aá]ginas?|pdfs?|docx|pptx|xlsx|slides?|decks?|scans?|screenshots?|capturas?|im[aá]gen(es)?|images?|photos?|fotos?|diagram(a?s)?|diagrama|tables?|tablas?|spreadsheets?|planillas?|documents?|documentos?|contracts?|contratos?|invoices?|facturas?)`
const EXTRACT = new RegExp(
  [
    String.raw`^transcri\w*`,
    // "into" es de código ("into its own file") salvo que nombre un documento ("tables from the PDF into CSV").
    String.raw`^extract\b(?!.*(${DE_CODIGO}))(.*${DOCUMENTO}|(?!.*\binto\b))`,
    String.raw`^(read|leer|extraer)\b(?!.*(${DE_CODIGO})).*${DOCUMENTO}`,
    String.raw`^write\b(?!\s+(the\s+)?docs?\b)(?!.*(${DE_CODIGO}|\brevi(ew|s))).*(\breadings?\b|:\s*read\b|\btranscri)`,
  ].join('|'),
  'i',
)

// En orden: gana la primera que coincide. Primero el verbo con el que empieza la description, que es
// lo que pide la convención; después, lo que se reconoce en cualquier parte de la frase. Al revés,
// "Implement Task 7: export and review queue" salía como una review.
const REGLAS: readonly { regla: string; patron: RegExp; tipo: Tipo | 'build' }[] = [
  { regla: 'fix', patron: /^(fix(e[sd]|ing)?\b|arregl|correg|ola de arreglos)/i, tipo: 'fix' },
  { regla: 'research', patron: /^(research|investig)/i, tipo: 'research' },
  { regla: 'explore', patron: /^(explore|map|relevar)\b/i, tipo: 'explore' },
  // Solo el verbo: "Implementation review" es una review.
  { regla: 'build', patron: /^implement(s|ed|ing|ar|a|e|o)?\b/i, tipo: 'build' },
  { regla: 'extract', patron: EXTRACT, tipo: 'extract' },
  // Escribir una review es revisar, y una review no baja a Haiku: sigue de largo hasta su regla.
  { regla: 'write', patron: /^(?!.*\brevi(ew|s))(write(?!(?:\s+\S+){0,2}?\s+(?:tests?|script|code|migration|parser|function)\b)|redactar|documentar|escribir)\b/i, tipo: 'write' },
  { regla: 're-review', patron: /\bre-?revi/i, tipo: 're-review' },
  {
    regla: 'review-final',
    patron: /whole[- ]branch|\bfinal\b.*\b(review|revisi)|\b(review|revisi)\w*\b.*\bfinal\b/i,
    tipo: 'review-final',
  },
  { regla: 'review', patron: /\b(review|revis)|^(verif\w*|valid\w*|audit\w*|check)\b/i, tipo: 'review' },
  // "Task 3 review" es una review: por eso va después.
  { regla: 'build', patron: /^(implement\w*|task|tarea|t\d+[a-z]?)\b/i, tipo: 'build' },
  { regla: 'write', patron: /^(bitácora|bitacora)\b|\bvault\b/i, tipo: 'write' },
]

export function clasificarPorReglas(descripcion: string, subagentType: string): ResultadoRegla {
  if (subagentType === 'Explore') return { tipo: 'explore', regla: 'subagentType Explore' }
  if (/revisor-final|final-reviewer/i.test(subagentType)) return { tipo: 'review-final', regla: `subagentType ${subagentType}` }
  for (const r of REGLAS) if (r.patron.test(descripcion)) return { tipo: r.tipo, regla: r.regla }
  return null
}
