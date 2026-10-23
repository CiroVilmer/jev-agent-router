# Configuration reference

Options are set in `/config` → plugins → agent-router, or with `/plugin configure`. For a personal
setup you can also put them in `~/.claude/settings.json`:

```json
{
  "pluginConfigs": {
    "agent-router@jev-agent-router": {
      "options": { "clasificador": "jev", "jevUmbral": 0.7 }
    }
  }
}
```

The key is `agent-router@<marketplace>`. When you load the mod with `--plugin-dir`, it is
`agent-router@inline`.

## Classifier

| Option | Type | Default | Description |
|---|---|---|---|
| `clasificador` | `reglas` \| `haiku` \| `jev` \| `local` | `reglas` | Who decides when rules aren't enough. With `jev` or `local` it also decides the size of reviews, with the context of their task. `jev` without a key falls back to `haiku` and shows a toast. `local` is **experimental** and only decides when `localUrl` and `localModelo` are set: see [below](#local-classifier-experimental) |
| `jevApiKey` | string (sensitive) | — | Jev key from [TypeSafe AI](https://typesafe.ai). If empty, the router reads the `JEV_API_KEY` environment variable |
| `jevUmbral` | number 0–1 | `0.7` | Jev's confidence threshold. For build size, below it the fallback decides. For a review's size (with `jev`), below it the order decides: range of tasks, first build, scope words, then `review-small`. With no rule at all, Jev decides anyway (`sin umbral`) |
| `topeMs` | number 50–8000 | `1000` | Classifier time budget. Past it, the fallback decides |
| `sombra` | `off` \| `haiku` \| `jev` \| `local` | `off` | Shadow mode: runs another classifier in the background and stores both answers (the last 500) to compare in the panel. `sombra: jev` without a key is disabled, with a toast; `sombra: local` without a URL or model, too |

> [!TIP]
> On Windows, after setting `JEV_API_KEY` as a user environment variable, open a **new**
> terminal. A terminal opened earlier doesn't see it, and Jev answers HTTP 401.

## Local classifier (experimental)

`clasificador: local` (or `sombra: local`) asks a model you run yourself. It is **experimental**
and its threshold is **uncalibrated**: measure it before trusting it (see
[benchmark.md](benchmark.md#comparing-selectors)). It decides like Jev does, the size of reviews
included. It needs a server that speaks System One (Jev's API) or OpenAI's chat
completions with logprobs.

| Option | Type | Default | Description |
|---|---|---|---|
| `localProtocolo` | `systemone` \| `openai` | `systemone` | `systemone`: the System One API. `openai`: `/v1/chat/completions`, with the confidence read from the logprobs |
| `localUrl` | string | — | The full endpoint URL, path included. A `user:password@` in it is sent as Basic auth (a key, if set, wins with Bearer) and never appears in errors, history or run files |
| `localModelo` | string | — | The model's name on the server |
| `localApiKey` | string (sensitive) | — | Optional. If empty, the router reads `LOCAL_API_KEY`. With neither, no `Authorization` header is sent |
| `localUmbral` | number 0–1 | `0.7` | Confidence threshold, applied like `jevUmbral`, review size included. **Not calibrated** |

Without `localUrl` or `localModelo`, the router shows one toast and the fallback decides (not
Haiku).

**llama.cpp.** `llama-server` serves `/v1/systemone` with decision models. Pass the port explicitly:

```
llama-server -m <decision-model>.gguf --port 9931
```

Set `localProtocolo: systemone`, `localUrl: http://127.0.0.1:9931/v1/systemone` and `localModelo`
to the model's name.

**Ollama** 0.35 or later serves `/v1/systemone` and `/v1/chat/completions` on port 11434. Use
`http://127.0.0.1:11434/v1/systemone` with `systemone`, or
`http://127.0.0.1:11434/v1/chat/completions` with `openai`.

**Choosing `localUmbral`.** Run the suites against your server with `bench/selectores.mjs`, then
`node bench/informe.mjs`. Its calibration table shows how often the model is right in each
confidence bucket: pick the lowest threshold from which it beats the fallback, and check it with
`--umbral-local`. Until then, 0.7 is only Jev's number.

## Model per task type

One option per type. Values: `por defecto` (the router's table) or any ladder step, from
`haiku·low` to `opus·xhigh`. The policy raises from your choice; if you pick an `explore` step
above its cap, the cap rises with it. `/router set` still overrides it for a session.

The Spanish names of the commands (`permitir`, `fijar`, `historial`, `banco`) still work as
aliases.

| Option | Type | Router default |
|---|---|---|
| `modeloReviewFinal` | `review-final` | opus·xhigh |
| `modeloReviewLarge` | `review-large` | opus·xhigh |
| `modeloReviewSmall` | `review-small` | opus·medium |
| `modeloReview` | both review sizes (legacy) | — |
| `modeloReReview` | `re-review` | opus·medium |
| `modeloBuildLarge` | `build-large` | opus·medium |
| `modeloBuildSmall` | `build-small` | sonnet·medium |
| `modeloFixLarge` | `fix-large` | opus·medium |
| `modeloFixSmall` | `fix-small` | sonnet·high |
| `modeloFix` | both fix sizes (legacy) | — |
| `modeloExplore` | `explore` | haiku·medium |
| `modeloResearch` | `research` | sonnet·medium |
| `modeloWrite` | `write` | haiku·high |

Reviews come in two sizes, each with its own option: `modeloReviewLarge` (a block, a feature, a
phase, several tasks) and `modeloReviewSmall` (one task). `modeloReview` is the legacy option: if you
set it and leave a size on `por defecto`, it applies to that size. A size you choose on its own
always wins over it. How the size is decided is explained in
[how-it-works.md](how-it-works.md#review-size).

Fixes work the same way: `modeloFixLarge` (the fix of a large build) and `modeloFixSmall` (the fix
of a small build, or of a task with no build in the session). `modeloFix` is legacy and applies to
the size you leave on `por defecto`; a size you choose on its own wins. A fix takes the size of
the task's first build (see [how-it-works.md](how-it-works.md#fix-rounds)).

The reasons show `base de /config: <step>` when a type uses your choice.

## Usage policy (hot mode)

Hot mode is **off by default**. Turn it on or off with `/router hot on|off`: the choice is saved
in the plugin's store and applies to future sessions. These options tune it:

| Option | Default | Description |
|---|---|---|
| `fuegoMinutos` | `60` | 🔥 mode when the 5-hour window resets in this many minutes or fewer… |
| `fuegoUsado` | `70` | …and usage is at or below this percentage. Raises two steps |
| `sobraMinutos` | `120` | ⬆️ mode when the window resets in this many minutes or fewer… |
| `sobraUsado` | `80` | …and usage is at or below this percentage. Raises one step |

## What Claude sees

| Option | Default | Description |
|---|---|---|
| `ensenarConvencion` | `true` | When no rule recognizes a subagent's description, the Agent result tells Claude how it was classified and how to name it |
| `avisarAClaude` | `false` | When the router reassigns a subagent, the Agent result shows the chosen step and the reasons |

Both lines go in the result's `context`: Claude reads them, and they aren't shown in your
transcript.

## Session commands

| Command | Effect |
|---|---|
| `/router` | Panel with three tabs: **En curso** (live decisions and task cycles), **Métricas vs tu base** (metrics, shadow mode) and **Historial** (recent decisions with reasons) |
| `/router off` · `/router on` | Disable or enable the router for this session |
| `/router allow <models>` | Restrict models, e.g. `/router allow sonnet,opus`. Decisions move to the nearest allowed step |
| `/router set <type> <model>·<effort>` | Set a type for this session, e.g. `/router set review opus·max` or `/router set explore haiku·low`. `haiku` alone means `haiku·medium`. `review` sets both review sizes at once and `fix` both fix sizes; `review-large`, `review-small`, `fix-large` and `fix-small` set each one on its own. A `fix` pin saved by an older version is still honored |
| `/router reset` | Clear this session's overrides |
| `/router hot on` · `/router hot off` · `/router hot` | Turn hot mode on or off (saved for future sessions), or show its state |
| `/router history [days]` | Write `~/.claude/router-historial.md` with the last N days (default 7): summary, and one table per session and task |
| `/router bench [--suite tipos\|talla\|review\|todas] [--solo haiku\|jev\|local] [--max N] [--concurrencia N] [--tokens N]` | Run the classifier bench from the repo root (see [benchmark.md](benchmark.md#comparing-selectors)). Without `--suite` it keeps its old behavior; with it, it saves one run per selector and suite. Concurrency defaults to 1. `--tokens` (default 20) samples Haiku's token usage. `--solo local` and `--tokens` need `--suite` |

Per subagent: `[pin]` anywhere in the description keeps the model Claude asked for.

Overrides last for the session; they aren't saved.

## Recommended `CLAUDE.md` block

See the [README](../README.md#recommended-add-this-to-your-claudemd). It's optional. It helps
when other instructions, such as a project's `CLAUDE.md` or a start prompt saying "use Sonnet
subagents", compete with the router's convention.

## Interpreting reasons

| Reason | Meaning |
|---|---|
| `regla review` | A description rule decided the type |
| `regla subagentType Explore` | The subagent type decided it |
| `jev → build-large (0.93)` | Jev decided, with that confidence |
| `jev (sin umbral) → review (0.55)` | No rule matched: Jev decided despite low confidence |
| `local → build-large (0.93)` · `local (sin umbral) → …` | The same cases, when the local classifier decided |
| `talla por alcance (…)` | The review is `review-large` because the description names a range of tasks (`Tasks 3-5`) or a scope word (`feature`, `fase`…) |
| `talla del build de Tarea 3 (build-large)` | The review inherits the size of the first build of the same task (a fix does too: `fix-large` here) |
| `ronda de arreglo de Tarea 3 (ya revisada)` | A build rule on a task whose current cycle already had a review or re-review, with the same description as that cycle's first build (the implementer relaunched): it is a fix, with no classifier. A build with a different description is a new plan reusing the task number: a normal build |
| `jev → review-large (0.91)` | The classifier decided the review's size, with the task's context |
| `el orden decía review-small (…)` | Next to the line above: the order of range, first build and scope words would have chosen the other size, and said why |
| `talla del build de Tarea 3 (build-small)` + `respaldo (jev dudó (0.62))` (or `local dudó`) | The jev or local classifier doubted (or failed, or timed out) about a review's size: the order decided. The order's reason comes first, then the detail in parentheses |
| `jev → review (0.85): queda el orden` | The classifier's answer wasn't a size: the order decided |
| `sin build ni alcance → review-small` | With `jev` or `local` as the main classifier: the order found nothing, so the review is small |
| `respaldo → review-small` | With `reglas` as the main classifier, when the order finds nothing |
| `haiku → review-large` · `respaldo (…) → review-small` | With `haiku` as the main classifier, when the order finds nothing: Haiku decided its size; or it failed, timed out or gave no valid label (`respaldo (haiku no eligió una etiqueta válida: …) → review-small`), and the fallback made the review small |
| `respaldo (jev dudó (0.62)) → build-small` | Jev was unsure about a build's size: the fallback decided |
| `respaldo (tardó más de 1000 ms) → …` | The classifier timed out |
| `base de /config: opus·high` | The type's base step comes from your `/config` choice |
| `política +1` · `techo de explore` | The policy raised the step; the type's cap stopped it |
| `fijado con /router: opus·max` · `permitidos: sonnet,opus` | Session overrides |
| `[pin]: respeta lo que pidió Claude` · `fork: hereda el modelo` · `router apagado` | Not touched |
