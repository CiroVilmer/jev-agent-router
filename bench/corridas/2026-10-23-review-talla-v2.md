# Talla de reviews con el contexto del router · 2026-10-23T14:33:59.377Z

Jev jev-1.13.0, umbral 0.7; por debajo del umbral, con error o con tiempo agotado (60 s) decide el orden de hoy (rango → build → alcance sin tarea numerada → review-small). Concurrencia 1.
Referencia: la talla del diff revisado. Recientes: bench/etiquetas-review-v2.json, solo las seguras. Viejas: bench/etiquetas-review.json.

## Reviews recientes seguras (65: 41 review-large, 24 review-small)

| Medida | acierta |
|---|---|
| El orden de hoy | 37/65 (56.9%) |
| Jev sin contexto (umbral 0.7, respaldo el orden) | 39/65 (60.0%) |
| Jev con contexto (umbral 0.7, respaldo el orden) | 38/65 (58.5%) |

Nota: las 65 etiquetas no excluidas son todas seguras (validadas por el usuario), así que "todas" es igual a "seguras".

Errores de Jev: sin contexto 0, con contexto 0. Bajo el umbral: sin contexto 58, con contexto 47.
Jev sin umbral (los errores caen al orden): sin contexto 45/65, con contexto 36/65.

### Matriz: El orden de hoy (recientes)

| real \ predicho | review-large | review-small |
|---|---|---|
| review-large | 22 | 19 |
| review-small | 9 | 15 |

Acierto 37/65 (56.9%).

### Matriz: Jev sin contexto (recientes)

| real \ predicho | review-large | review-small |
|---|---|---|
| review-large | 24 | 17 |
| review-small | 9 | 15 |

Acierto 39/65 (60.0%).

### Matriz: Jev con contexto (recientes)

| real \ predicho | review-large | review-small |
|---|---|---|
| review-large | 23 | 18 |
| review-small | 9 | 15 |

Acierto 38/65 (58.5%).

Recientes donde Jev con contexto y el orden difieren (1):

| id | real | orden | Jev con contexto | Jev sin contexto |
|---|---|---|---|---|
| r058 | review-large | review-small | review-large 0.86 | review-large 0.86 |

## Reviews viejas (225: 105 review-large, 120 review-small)

El contexto sale de casos.json con las mismas cuatro líneas (el build: el más cercano anterior de la misma tarea). Las etiquetas manuales no están validadas.

| Medida | acierta |
|---|---|
| El orden de hoy | 216/225 (96.0%) |
| Jev con contexto (umbral 0.7, respaldo el orden) | 217/225 (96.4%) |

Nota: la línea del build aproxima el primer build de la sesión con el build más cercano anterior del mismo proyecto y la misma tarea (casos.json no tiene sesión), así que este número es aproximado.

Errores de Jev: 0. Bajo el umbral: 118.

### Matriz: El orden de hoy (viejas)

| real \ predicho | review-large | review-small |
|---|---|---|
| review-large | 96 | 9 |
| review-small | 0 | 120 |

Acierto 216/225 (96.0%).

### Matriz: Jev con contexto (viejas)

| real \ predicho | review-large | review-small |
|---|---|---|
| review-large | 105 | 0 |
| review-small | 8 | 112 |

Acierto 217/225 (96.4%).
