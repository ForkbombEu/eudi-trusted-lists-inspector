# Scoped JSON, Markdown and PDF exports and separate result axes

## Task

Add a shared export view model built from the saved inspection snapshot, a
server-side PDF renderer with bundled multilingual fonts, global and per-list
GUI exports, a CLI export path, and the prompt-05 PR #135 display update that
keeps pilot-profile, trust-context, TS 119 615 and runtime results separate
from the strict ETSI findings.

## Commit

`d40346a57c2eb609c74bf3a8d338621973c33342` — `feat(report): add scoped exports
and separate result axes` (prompt-05 axis display is inseparable because the
same axis mapping drives the GUI and every export format).

## Files Changed

- `src/report/exportModel.ts` — `buildExportModel`, `countFindings`,
  `toJsonExportDocument`, `renderExportMarkdown`, deterministic
  `exportFileName`, content types, scoped evidence appendix and limits.
- `src/report/pdfReport.ts` — `renderExportPdf` with bundled Inter/Source Code
  Pro TTFs, long-URL wrapping, repeated table headers, page numbers,
  selectable text, evidence appendix, and explicit check/evidence/output/time
  limits.
- `src/report/findingPresentation.ts` — one mapping entry per separate result
  axis: named pilot profile, APTITUDE trust context, TS 119 615 coverage and
  caller-supplied runtime evidence.
- `src/report/markdownReport.ts` — the pilot profile now renders through the
  shared axis mapping; bulky evidence is identified by SHA-256 instead of
  silent truncation; the detailed trust-context/615/runtime Markdown sections
  remain unchanged.
- `src/api/auditUi.ts`, `src/api/assets/audit-ui.css` — global PDF action,
  per-list JSON/Markdown/PDF actions immediately left of **Show checks**,
  export status/failure text, object-URL revocation, and separate axis groups
  excluded from the strict summary.
- `src/api/routes.ts`, `src/api/schemas.ts`,
  `openapi/we-build-tl-audit.openapi.yaml` —
  `POST /api/v1/report/export?format=...&scope=...&resultId=...`.
- `src/cli.ts` — `--pdf` full-analysis PDF and `--list-exports` per-list
  JSON/Markdown/PDF under `<out-dir>/lists/`.
- `test/exportModel.test.ts`, `test/pdfReport.test.ts`,
  `test/exportApi.test.ts`, `test/auditUiExport.test.ts`,
  `test/exportFixtures.ts` — scope/count/evidence/axis/API/UI/PDF coverage.
- `test/auditUiHarness.ts`, `test/api.test.ts` — export capture and route
  coverage.
- `README.md`, `SPECS.md` — GUI/CLI/API and export architecture/limits.
- `package.json`, `package-lock.json` — `pdfkit` runtime; `@types/pdfkit` and
  `pdfjs-dist` (test-only text extraction).

## Export View Model API

```ts
buildExportModel(
  snapshot: { report?: AuditReport; result?: TrustedListAuditResult },
  scope: { kind: "full" | "list" | "artifact"; resultId?: string },
): ExportModel
```

`ExportModel` exposes `scope`, `assessmentTime`, `tool`, `standards`, `input`,
`parentContext`, `artifacts` (identity, declared/parent context, fetch outcome,
input SHA-256, applicability, classification, verdicts, counts, full
`ExportCheck[]` inventory with explanations, `axisBlocks`, certificates,
coverage and limitations), aggregate `counts`, `axes` summaries,
`evidenceAppendix`, `limitations`, `nonRenderedRawMaterial` and `fileStem`.
`renderExportMarkdown`, `renderExportPdf`, `toJsonExportDocument`,
`exportFileName` and `exportContentType` are the format adapters.

## Commands and Tests Run

- `npm run build` — passed (revision reported unavailable without a build arg).
- `npx vitest run` — **64 files, 525/525 tests passed**.
- `npm run format`, `npm run format:check`, `npm run lint` — passed.
- Production API smoke: `PORT=3123 node dist/api/server.js`; full PDF export
  returned 200, `application/pdf`, attachment filename, 92,701 bytes,
  `file(1)` reported a 22-page PDF. Per-list Markdown returned 200 with
  `text/markdown`, one result ID and parent context.
- Docker: `docker build -t eudi-trust-inspector-export-test .` passed; the
  image contains both TTF fonts and served a 200 full-analysis PDF and a
  scoped per-list JSON with parent context from `/api/v1/report/export`.
- CLI: `node dist/cli.js --input test/fixtures/lotl.json --out-dir
  /tmp/export-cli --no-fetch --pdf --list-exports` wrote the full PDF and one
  JSON/Markdown/PDF set per index/child list with deterministic filenames.
- PDF text was extracted with `pdfjs-dist` in tests, asserting the first/last
  list and check, page numbering, repeated headers, Greek/Cyrillic names, long
  URLs and literal HTML-like names.
- Pages from the final PDF were rendered to PNG with the `minidocks/poppler`
  image (`pdftoppm`) and visually inspected for pagination, axis separation
  and table readability.

## Result and Data Contracts

`ExportModel.scope.kind` is `full`, `list` or `artifact`. A full scope includes
the index assessment and every child (including failed fetches); a list scope
includes exactly one result plus parent/declaration context and excludes
siblings; an artifact scope includes one standalone result. JSON preserves the
exact scoped `report` or `result` under an `export` header. Counts use
`findingPresentation.summarize`; Not applicable is separate from Unresolved.
Each artifact carries `axisBlocks` for the named pilot profile, APTITUDE trust
context, TS 119 615 coverage and runtime evidence; the pilot axis statement
explicitly says it is not official EU qualification, while the trust-context
axis states OJA is unsigned/unauthenticated and keeps PROCESS, path, credential,
runtime and pilot authority distinct.

## Known Caveats and Limitations

- The PDF is deliberately complete: the full fixture report is ~105 pages for
  three lists, approximately 400 KB. Default limits are 12,000 checks, 20 MiB
  evidence, 30 MiB output and 45 s; larger scopes return an explicit 413/504
  error, never a partial file.
- Generation is chunked with `setImmediate` yields rather than a worker thread:
  PDFKit is synchronous, the work is bounded, and buffering before the response
  preserves explicit errors. A worker would duplicate the font/model setup and
  add build complexity for no current requirement.
- `pdfjs-dist` is dev-only and used for deterministic text extraction. PNG
  visual inspection used the Docker `minidocks/poppler` image; the repository
  does not add Poppler to the runtime image.
- Raw fetched response bodies are not stored in the saved inspection snapshot;
  they are listed as non-rendered raw material with source/hash/byte identity,
  and the complete recorded result/evidence remains in the JSON export.
- No Aptitude OJA, live endpoint or consumer flow was fetched during export;
  the pilot-profile revision remains the pinned open draft
  `1941b7f7bae424ca99fb7365ab771ef8eff367f7`.

## Scope Changed

- CLI: yes (`--pdf`, `--list-exports`)
- API/OpenAPI: yes (`POST /api/v1/report/export`)
- Reports: new scoped JSON/Markdown/PDF; strict Markdown keeps its existing
  detailed trust-context/615/runtime sections and adds the pilot-profile axis
- GUI: global PDF, per-list exports on every artifact card, separate axis groups
- Dependencies: `pdfkit` runtime; `pdfjs-dist` dev-only
- Fixtures/docs: export fixtures and README/SPECS updates
- Handoff policy: followed
