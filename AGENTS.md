# AGENTS.md

A Claude Code mod that picks the model and effort of each subagent. `docs/how-it-works.md` explains the pipeline and where each piece lives; `CONTRIBUTING.md` has the full rules.

- **Setup:** Claude Code 2.1.293 or later, and Node 24 for the bench. Load the mod with `claude --plugin-dir ./router`; it reloads on save.
- **Tests:** `claude plugin test router` runs them all; it has no option for a single file. `claude plugin validate router` checks the manifest and the hooks.
- On a loaded machine the test kit reports false 5-second timeouts: run it again before raising a timeout.
- **The module fails to load if:** a `$.state` atom is declared outside `router/hooks/register.tsx`, `$` is passed to anything but a top-level function of that file, or an `agent.spawn` hook has no `.catch`.
- **Never block a subagent.** If a hook fails, it starts with what Claude asked for.
- **The prompt never leaves the machine.** Classifiers get the description and a numeric summary; nothing stores the prompt.
- `router/src/` is pure and never touches `$`. The files `bench/` imports from Node may only have `import type` at the top.
- Rewrite `model` with the alias (`opus`, `sonnet`, `haiku`), never with a full model id.
- From a script, close the stdin of `claude -p` (`< /dev/null`), or it hangs.
- Identifiers, UI strings and design history are in Spanish; user documentation is in English.
- A change to the table, the rules or a threshold comes with bench numbers (`docs/benchmark.md`). Anonymize any case taken from a transcript.
