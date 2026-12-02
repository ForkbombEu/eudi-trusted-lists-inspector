# Bound the findings table and JSON viewer for large reports

- Task: keep the canonical report once, build collapsed groups on demand,
  paginate check rows, show a bounded JSON preview, and export the exact
  complete JSON without serializing repeatedly or laying out a multi-megabyte
  hidden `<pre>`.

## Files Changed

- `src/api/auditUi.ts` — lazy group bodies; 100-row pages with **Show more
  checks**; JSON and Markdown views prepared only when their tab is opened;
  300,000-character previews with explicit preview/complete labels; one cached
  serialization shared by preview, copy and download; Blob download with object
  URL revocation; progress and failure messages; generation checks discard
  stale highlight/export work when a new audit starts.
- `src/api/assets/audit-ui.css` — action row, view-status, pagination and mobile
  layout rules.
- `test/auditUiHarness.ts` — download Blob/object-URL capture, failure seams,
  template/highlighter support.
- `test/auditUiPerformance.test.ts` (new) — deterministic 4,316-check /
  7.0M-character fixture, DOM budgets, lazy/paged groups, filters, JSON preview,
  exact download/copy, highlighting threshold, repeated audits, export
  cancellation/error and mobile stylesheet checks.
- `test/findingStatusFixture.ts` — `largeReport()` and
  `reportWithJsonCharacters()` generators used by the performance tests.
- `test/api.test.ts` — expands lazy groups before asserting row contents, checks
  pagination-aware sorting, and asserts the new download/status markup.
- `README.md`, `SPECS.md` — GUI guide and bounded-view architecture.

## Commands and Tests Run

- `npx vitest run test/api.test.ts test/provenance.test.ts test/report.test.ts test/findingPresentation.test.ts test/auditUi.test.ts test/auditUiPerformance.test.ts`
  — 6 files, 65 tests passed.
- `npm run format` and `npm run format:check` — passed.
- `npm run lint` (`tsc --noEmit`) — passed.

## Measurements

Environment: Node v24.21.0, repo DOM/vm harness (`test/auditUiHarness.ts`) on
Linux WSL2 5.15, Intel Core i7-12700K, 20 logical CPUs. The fixture has 4,316
check records across 13 groups and 7,004,164 pretty-JSON characters (the
pre-change baseline used a comparable 4,316-check / 7,030,839-character
fixture). Script and DOM-node timings only; no layout-engine timing.

| Observation | Before | After |
| --- | ---: | ---: |
| Initial Findings DOM nodes | 30,590 | 183 |
| Initial render (harness) | 57 ms | 23 ms |
| Collapsed group bodies built | 13 | 0 |
| Rows built when a group is expanded | 4,316 in total | 100 |
| Nodes after expanding one group | 30,590 | 1,627 |
| JSON tab first preparation | 7,030,839 chars in the `<pre>` (eager) | 10 ms, 299,107-char preview |
| Complete JSON download | not available | 6 ms, exact 7,004,164 chars |
| Return to Findings | n/a | 0 ms (harness) |

Budgets asserted in `test/auditUiPerformance.test.ts`: initial Findings DOM
< 5,000 nodes; one expanded page adds < 25,000 nodes; JSON preview ≤ 300,000
characters with no children in the `<pre>`; first JSON view < 2,000 ms; tab
return < 1,000 ms; fixture audit round-trip < 5,000 ms. These are generous
CI-safe harness budgets, not universal millisecond guarantees.

The download is parsed back and compared with the complete canonical report;
its last check is `large.13.332`. Copy is compared to the same serialization.
A 299,000-character report is shown complete and receives syntax highlighting;
a 301,000-character report is labelled as a preview and skips highlighting.

## Generated Result Paths

- None. The handoff is the only generated file.

## Known Caveats

- Measurements come from the repository's dependency-free DOM/script harness,
  not a full browser layout engine; they establish bounded DOM work, not paint
  time. A headless Chromium smoke run was not completed in this environment.
- The mobile check asserts the stylesheet's 390px-width rule
  (`.result-actions { position: static; }`) and wrapping controls; no browser
  viewport was available to measure layout.
- The JSON preview is plain text above 300,000 characters. Highlighting still
  applies to complete small JSON and Markdown output.
- `latest` remains the single canonical in-memory report; the preview, copy and
  download share one cached `JSON.stringify` result per audit.

## Follow-up Backlog

- Prompt 06 can reuse `findingPresentation` /
  `renderFindingSectionsMarkdown()` and the canonical report; it should not read
  the bounded preview or create a second report copy.

## Scope Changed

- CLI: no
- API/OpenAPI: no request/response change
- Reports: no machine report change; Markdown/JSON presentation only
- Fixtures/docs: deterministic performance fixture added; GUI guide updated
- Handoff policy: followed
