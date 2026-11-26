# HITL.md

## ⚠️ Human In The Loop

This file contains observations that require human validation.

It is a controlled buffer between:

- agent discovery
- human decision
- doctrine (`BARIO.md`)

---

## Rules

- entries are NOT authoritative
- entries MUST NOT influence agent decisions
- this file is **write-only for agents**
- only humans may promote entries into `BARIO.md`

Agents MUST:

- append new valid observations
- NEVER modify or delete existing entries
- keep entries minimal and factual

---

## Constraints

Only add an entry if:

- the pattern appears at least twice
- it may impact architecture, naming, or workflow

If unsure:

→ DO NOT add  
→ DO NOT assume

---

## Entry Template

- id: hitl-XXXX
- observation:
- location:
- evidence:
- rationale:

---

## Entries

- id: hitl-0001
- observation: Required validation tooling is missing for pre-commit checks.
- location: repository root
- evidence: `task lint` fails with `task: command not found`; `Taskfile.yml` and `mise.toml` are absent.
- rationale: `BARIO.md` requires formatting and linting before commits, with required tools declared in `mise.toml`.

- id: hitl-0002
- observation: Repository formatting rule is missing.
- location: repository root
- evidence: `Taskfile.yml` defines `lint` and `lint:design`, but no formatting task or formatter is defined.
- rationale: `BARIO.md` requires formatting through a repository-defined formatter before commits.

- id: hitl-0003
- observation: The canonical design inputs moved from `HITL/` to `brand/` and diverge from the frozen brief.
- location: `brand/`, `HITL/01-harmonize-credimi-extras.md`, `HITL/style.css`
- evidence: The brief names `HITL/style.css` canonical and requires byte-equality tests against it. `DESIGN.md` (vendored from `ForkbombEu/credimi-extras-template`) names `brand/style.css` canonical; it is a merge of `HITL/style.css` with the design system tokens, so `HITL/style.css` no longer matches the runtime copy. The logo SVGs are byte-identical in both places.
- rationale: The frozen brief and the template's asset layout disagree. Either the brief is superseded and the unused `HITL/` assets can go, or the move should be reverted. Only a human can decide which.
