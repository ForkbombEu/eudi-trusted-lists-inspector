# Separate finding statuses and actionable explanations

- Task: replace the browser UI's single "not final" aggregation with
  Failed, Warning, Passed, Not applicable, Not checked, Inconclusive and
  Unsupported, plus a precisely defined Unresolved aggregate; add accessible
  status filters and per-result explanations shared with Markdown reports.

## Files Changed

- `src/report/findingPresentation.ts` (new) — pure status model, labels,
  definitions, filter membership and explanation mapping. The browser script
  embeds the compiled factory; Markdown imports the same singleton.
- `src/api/auditUi.ts` — status cards and outcome pills are filter buttons;
  filtering expands matching groups and hides non-matching rows; non-final and
  not-applicable rows show tests, why, action, source, implementation status,
  note and recorded evidence; unknown future statuses stay visible.
- `src/api/assets/audit-ui.css` — filter-card, summary-note, explanation and
  evidence styles; light theme and mobile layout retained.
- `src/report/markdownReport.ts` — status sections and the same explanations;
  exports `renderFindingSectionsMarkdown(checks)` for report/export reuse.
- `test/findingPresentation.test.ts` (new) — exact 87/19/13 fixture split,
  unresolved 32, unsupported/unknown/zero/filter/explanation/Markdown cases.
- `test/findingStatusFixture.ts` (new) — deterministic 557-record fixture
  modelled on the IDunion QEAA example, plus unsupported, unknown and
  failed-fetch records.
- `test/auditUi.test.ts` (new) — DOM-level status cards, filter behaviour in
  collapsed groups, row explanations, unknown statuses, zero findings,
  failed fetch and mixed-standard checks.
- `test/auditUiHarness.ts` (new) — dependency-free DOM/script harness.
- `README.md`, `SPECS.md` — GUI guide and shared presentation model.

## Commands and Tests Run

- `npx vitest run test/api.test.ts test/provenance.test.ts test/report.test.ts test/findingPresentation.test.ts test/auditUi.test.ts`
  — 5 files, 56 tests passed.
- `npm run format` and `npm run format:check` — passed.
- `npm run lint` (`tsc --noEmit`) — passed.

## Generated Result Paths

- None. The handoff is the only generated file.

## Known Caveats

- The UI fixture is deterministic and offline; no live IDunion request was made.
- Explanations are advisory presentation text, not new machine statuses. The
  JSON report keeps the original status, ID, severity and evidence unchanged.
- The status model exposes separate result-axis metadata (`profile`,
  `authentication`, `runtime`) but does not display pilot/strict or
  authentication/runtime columns yet; prompts 08/09/11 own that display.

## Follow-up Backlog

- Prompt 07 bounds rendered rows and the JSON view; filters must keep using the
  same `findingPresentation` membership rather than re-implementing counts.
- The PDF/per-list export agent can consume `findingPresentation` and
  `renderFindingSectionsMarkdown`.

## Scope Changed

- CLI: no
- API: no request/response or OpenAPI change
- Reports: Markdown status sections and explanations changed; JSON unchanged
- Fixtures/docs: deterministic test fixture and GUI guide added
- Handoff policy: followed
