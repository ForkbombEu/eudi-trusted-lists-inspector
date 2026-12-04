# Development Specifications

## Runtime and tooling

- TypeScript on Node.js 20+.
- ESM package (`"type": "module"`) built with TypeScript using `NodeNext` module and resolution settings, ES2022 target, strict type checking, and output in `dist/`.
- npm is the package manager (`package-lock.json`).
- The CLI entry point is `dist/cli.js` (`we-build-tl-audit`).
- Fastify provides the HTTP API; its routes, schemas, OpenAPI serving, and UI are under `src/api/`. The OpenAPI UI uses Stoplight Elements. The browser UI highlights its JSON and Markdown output with Shiki 4.6.0 (Catppuccin Frappé, JavaScript regex engine), loaded on first use from `esm.sh`; output larger than 300,000 characters, or any output when the CDN is unreachable, stays plain text on the same surface. Collapsed result groups build their check tables on demand; tables paginate at 100 rows, except that a summary-card filter, which opens every matching group at once, starts each group at 10 rows. The JSON tab renders at most 300,000 characters while Download JSON exports the exact complete Blob.
- Key libraries include `@xmldom/xmldom`, `xpath`, `ajv`, `commander`, `yaml`, `dotenv`, `pdfkit` (server-side PDF generation) and `fontkit` (PDFKit's own font engine, declared directly so the PDF renderer can parse its fonts once and choose their shaping features). `pdfjs-dist` is a dev-only dependency used by tests to extract and inspect generated PDF text; it is not part of the runtime image.

Use explicit TypeScript types for public report objects, API request/response bodies, and durable schemas. Avoid `any` in new public interfaces except at a justified compatibility boundary.

## Architecture and source layout

Assessment functions are shared by the CLI and API; API code must reuse the core functions rather than shelling out to the CLI. API assessment operations are POST endpoints, are documented in OpenAPI, and use stable JSON schemas. API behaviour matches CLI behaviour unless explicitly documented otherwise.

The source tree is organized around:

- `src/input.ts`, `src/fetcher.ts`, `src/detect.ts`, and `src/lotl.ts` for input loading, bounded fetching, detection, and LoTL parsing;
- `src/xml/` for XML parsing, XPath, ETSI TS 119 612 checks, signatures, XAdES, XML Schema, and XML security helpers;
- `src/json/` for LoTE, JAdES, and ETSI TS 119 602 JSON-schema checks;
- `src/standards/` for ETSI TS 119 602 and ETSI TS 119 612 requirements, coverage, schemas, contexts, and semantic checks;
- `src/eudi/` for EUDI roles, Access CA/RPAC chains, and fixture readiness;
- `src/fcaf/` for FCAF `trusted_authorities` fixture readiness;
- `src/profiles/` for WE BUILD and TS 119 612 reference profiles;
- `src/report/` for JSON, Markdown and PDF rendering, including `findingPresentation.ts` (the single status-label, definition, filter, explanation and separate-result-axis model embedded in the browser script), `exportModel.ts` (the shared export view model), `humanReport.ts` (the human report plan rendered by both Markdown and PDF), `checkCatalogue.ts` (readable check titles, areas, rule sources and FCAF scenario labels), `humanText.ts` (dates, URL segments, heading anchors), `markdownReport.ts` and `pdfReport.ts`;
- `src/runs/` for the saved, shareable audit runs; and
- `src/api/` for the Fastify server, routes, schemas, OpenAPI, docs UI, and API assets.

The canonical output is an assessment result comprising a machine-readable JSON report, a human-readable Markdown report, optional fetched evidence artifacts, and optional API/OpenAPI responses.

## Saved runs

`POST /api/v1/runs` runs a LoTL or single-artifact audit from a URL or uploaded content and saves it; the stateless audit endpoints are unchanged. `src/runs/runStore.ts` keeps runs on the file system under `DATA_DIR`, with no database and no new dependency: `runs/<id>/report.json.gz` (the complete audit response), `content.gz` (the upload, so it can be downloaded and run again) and `run.json` (format version, request, summary and source keys), written last through a rename so a half-written run is never served. `sources/<sha256 of key>.jsonl` appends one summary line per run for each source key, `url:<url>` and `sha256:<content hash>`, so a URL run and an upload of the same bytes share one history. Run IDs are 128 random bits in base64url and are validated before any path is built; there is no endpoint listing runs. Runs are never deleted; `RUN_MAX_BYTES` rejects an oversized run with `413 run_too_large` before anything is written, and the server refuses to start when `DATA_DIR` is not writable. `RUN_FORMAT_VERSION` changes only together with a migration, so links keep working across deployments.

## Reports and exports

`POST /api/v1/report/export?format=<json|markdown|pdf>&scope=<full|list|artifact>[&runId=<id>]` accepts the exact saved `AuditReport` (full/list) or `TrustedListAuditResult` (artifact) returned by an audit. The request body is that JSON snapshot itself; scope selection is in the query string, so the browser can reuse the single cached pretty-JSON serialization instead of building a second multi-megabyte string. The endpoint never fetches, re-audits or authenticates a source. `runId` names the saved run the snapshot came from; the Markdown and PDF link to `/runs/<id>` (built from the request's base URL) only when the stored run holds the same assessment (same generation time, input source, input SHA-256 and assessment time; for an artifact run, same result ID, source, fetched SHA-256 and assessment time), so a stale or mismatched ID adds no link. The browser sends `runId` only while the shown result is the current run's. Saved-run responses (`POST /api/v1/runs`, `GET /api/v1/runs/:id`, rerun) present their Markdown by rendering the stored report again with its run link, so an older run whose cached Markdown was technical shows the current human report; the stored run is not changed.

`src/report/exportModel.ts` builds one view model for every format. It normalises artifact identity, parent pointer/declaration context, source URL, fetch outcome, input SHA-256, assessment time, build revision, applied standards/schema hashes, verdicts, status counts, the complete check inventory (explanations only for unresolved, not-applicable and unknown statuses, decided by `findingPresentation.explains` as on screen), limitations, TS 119 602 alternative-binding/reference-profile findings, and the separate result axes. The axis seam maps the named pilot profile, APTITUDE scoped trust context, TS 119 615 consumption coverage and caller-supplied runtime evidence; adding another result block means adding one mapping entry in `findingPresentation.ts`. Each axis keeps authentication, runtime acceptance, PROCESS result, path/credential evidence, pilot authority and status counts distinct. `Not applicable` is counted separately from the Unresolved aggregate. A full scope includes the index assessment, all children including failed fetches, and the report-level fixture-readiness, FCAF and negative-scenario groups; a list scope includes exactly one list plus parent/declaration context and excludes siblings; an artifact scope includes one standalone result. Those report-level groups come from `createReportFixtureGroups` in `findingPresentation.ts`, which the browser embeds too, so a full export's status summary counts exactly the checks the screen's summary cards count (everything except the separate result axes). The JSON export carries the complete scoped machine-readable data under `report` or `result` plus an `export` header; Markdown and PDF render the same model.

Each scope and artifact carries a display `identity` (`name`, `basis`, `basisLabel`) used by every title, the PDF metadata, headers and bookmarks, and the filename. A list is named by its own observed `extracted.schemeName`; the index/root may use the parsed LoTL scheme name; otherwise the observed or pointer-declared operator is shown together with the list's source, so two lists of one operator stay distinct. A territory alone, and the parent LoTL's name, never name a child list, and the basis says the name was observed, not authenticated. Older saved snapshots without extracted metadata fall back the same way, without a new audit.

The formats have separate evidence policies. JSON is the complete machine export: the scoped snapshot with every check ID, raw evidence, hashes and provenance, plus an `export` header whose `evidenceAppendix` indexes bulky check evidence and certificate summaries by stable ID and SHA-256. Markdown and PDF are one human report: `src/report/humanReport.ts` turns the export model into a plan that both render, so they carry the same content. It names each check by a title from `checkCatalogue.ts` (generalised by rule family; an unknown family takes its title from the recorded message and has no invented rule source) and prints no check, artifact, evidence or certificate IDs, wildcard rule namespaces, hashes, build revision, export-model version, serialized evidence or evidence appendix. Recorded text that names a check ID shows the check's title instead. Dates read like `04 Dec 2026, 14:50 UTC`. Providers and services are named by position and their first observed name (`Provider 5 “Name” · service 1 (EAA/Q)`). Markdown escapes untrusted text and writes URLs as autolinks; its heading anchors follow GitHub's slug rules, including repeated and non-Latin headings.

The human report order is: title and assessment facts (saved-run link or a note that none is associated, run input, scope, assessment time, standards, profile, software version); the status summary; contents, each list by name and page with its exact source URL on its own line; the main observed problems, linking to their first occurrence; one chapter per assessed list, starting on a new page in the PDF, with its URL under the heading and three contiguous sections: **Findings that need attention** (failed, warning and unresolved records grouped by rule and status, with the affected subjects, the observation, what is missing for unresolved records, the next step and the linked rule source; a passed record's severity is never shown), **Complete check inventory** (every record exactly once, grouped by area, one row per rule, status and message with its multiplicity) and **Assessment details** (list facts, requirement coverage, certificates, parent-list context, the separately reported pilot, trust-context, TS 119 615 and runtime results with their own findings and inventory, and limitations); run-level test-input readiness, with each FCAF scenario named separately and readiness never presented as an executed test; limitations and glossary. `src/report/pdfReport.ts` draws that plan with `pdfkit`; the contents are reserved after the status summary and filled in once page numbers are known, with name/page links to each chapter and the URL line linked to the list. Bookmarks nest each list's three sections and its detail blocks under the list.

`src/report/pdfTheme.ts` is the print adaptation of `DESIGN.md`. Colours are read at load time from the brand stylesheet's runtime copy (`api/assets/style.css`), never kept as a second palette; sizes and spacing are the brand's px tokens at 96 dpi (1 px = 0.75 pt). Page headers and footers sit outside an A4 content area with 48 pt side margins.

| Print role | Brand token | Use |
| --- | --- | --- |
| `ink`, `subtle`, `heading` | `--fg`, `--fg-subtle`, `--brand-primary` | Body text, captions and running header/footer, headings |
| `surface`, `tableHeader`, `rowAlt`, `rule` | `--brand-secondary`, `--brand-secondary-strong`, `--bg-muted`, `--border` | Summary band and callouts, table header band, alternate rows, hairlines |
| Failed | `--destructive` marker, `--destructive-bg` surface, `--fg` text | Crossed disc |
| Warning | `--warning` marker outlined in `--warning-fg`, `--warning-bg` surface, `--warning-fg` text | Triangle with a bar |
| Passed | `--success` marker, `--success-bg` surface, `--success-border` text | Ticked disc |
| Not applicable | `--fg-subtle` marker and text, `--bg-muted` surface | Hollow disc with a dash |
| Unresolved (Not checked, Inconclusive, Unsupported, unknown) | `--brand-primary` marker and text, `--brand-secondary` surface | Hollow diamond |
| Title, section, subsection, card title | `--fs-3xl`, `--fs-2xl`, `--fs-lg`, `--fs-md` | 22.5, 18, 13.5 and 12 pt, Inter Bold |
| Body, compact, label | `--fs-base`, `--fs-sm`, `--fs-xs` | 10.5 pt on 15 pt leading (narrative and finding text), 9.75 pt on 13.5 pt (inventory, tables), 9 pt (labels, chips, running header and footer) |
| Spacing | `--space-N` | 3, 6, 9, 12, 15, 18, 24 … pt |

Every status text is at least 4.5:1 on its surface and every marker outline at least 3:1 on white; the marker shape and the status word keep the meaning in grayscale. The status colours follow the machine status, never the severity: a passed critical requirement is a pass. Eyebrows and table headers are uppercase semibold without the web's letter spacing, so their words extract and search as words.

Fonts are genuine instances of the bundled `InterVariable.ttf` (Greek/Cyrillic-capable): Regular 400, Medium 500, SemiBold 600 and Bold 700, each a fontkit variation at its named instance's `wght` value and embedded under that instance's PostScript name. Identifiers, URLs, dates, hashes and versions use Inter Regular or SemiBold with the brand data features (`tnum`, `zero`, `ss02`), fixed per font instance so PDFKit keeps its per-word layout cache. The report contains no code, so it embeds no Source Code Pro. The fonts are parsed once per process and shaped without contextual alternates (`calt`), which took about half of the render time on identifier-heavy report text; kerning, ligatures, composition and mark positioning still apply. Every text block is measured with the exact font, size, width and leading it is drawn with, once per layout decision: a block that does not fit moves to the next page, and a block taller than the room left (a long record list or inventory row) is split between lines, never clipped, with a "continued" title, table header or status repeated on the next page. Headings keep their first lines with them. Text that contains an HTTP(S) URL is laid out by the renderer's own line breaker: a URL breaks only after its own separators, never inside `scheme://`, and no character is inserted; each line of a URL is drawn as exactly the characters it holds, underlined in the link colour, with a URI annotation to the complete URL. Every page except the first carries a running header with the list's name and scope; every page has a footer with the tool version, assessment time and page number. Text is selectable. No URL, image, font or conversion service is fetched. Limits are 12,000 check records, 20 MiB of check evidence and a 30 MiB output PDF within 45 seconds; exceeding a limit returns an explicit 413/504 error and never a partial document. Generation is chunked with `setImmediate` yields rather than a worker thread: PDFKit is synchronous, the work is bounded, the font/model stays in one process, and buffering before the response preserves explicit errors instead of streaming a truncated file. The CLI writes the full-analysis PDF with `--pdf` and one JSON/Markdown/PDF set per list (including the index) under `<out-dir>/lists/` with `--list-exports`; with `--artifact`, `--list-exports` writes the single artifact's set. A CLI or stateless export belongs to no saved run and says so.

## Commands and validation

```bash
npm test
npm run build
npm run dev:api
npm run api
```

Additional optional/manual reference workflows are exposed as `npm run reference-smoke`, `npm run eudi-ri-tlp-fixture-readiness`, `npm run reference-smoke-run`, and `npm run package-reference-smoke`. Live-network checks remain outside the normal test suite.

Keep automated tests deterministic and use mocked network failures where applicable. Maintain focused coverage for input loading, LoTL pointers, artifact detection, XML and JSON/LoTE checks, WE BUILD and EUDI fixtures, certificate chains, report rendering, API routes, OpenAPI contracts, invalid input, and network failures.

`npm test` gives each test 30 seconds instead of Vitest's 5-second default: the PDF rendering and server-level audit tests take 2–4 seconds alone on a fast machine and exceed 5 seconds on CI runners when test files run in parallel.

`npm run lint` type-checks `src/` and, through `tsconfig.test.json`, `test/` too. Vitest strips types without checking them, so without this step a test can import a name its module does not export, or build an object its type no longer allows, and still run.

## Production and Docker execution

`Dockerfile` builds a two-stage image on `node:24.13.0-bookworm-slim` (the `.mise.toml` Node version): the build stage runs `npm ci`, then declares the `BUILD_REVISION` and `SOURCE_COMMIT` build arguments (after `npm ci`, so a new commit only invalidates the build layer) and runs `npm run build`, whose last step `src/build/embed-build-revision.mjs` writes the commit from either argument into `dist/build-revision.json`, refuses non-hexadecimal or conflicting values, and removes a stale file when neither is set; the runtime stage installs production dependencies only, `xmlsec1` and `libxml2-utils` (the XML signature and XML Schema backends), and copies `dist/`, `openapi/`, and `schemas/`, which the server reads relative to `dist/`. It runs `node dist/api/server.js` as the unprivileged `node` user, listens on `0.0.0.0:3000`, and reports health from `/healthz` through a Node-based `HEALTHCHECK`; the health body carries the same build, schema and application-profile identities (`deployedIdentity` in `src/provenance.ts`) as report provenance. `.dockerignore` keeps the build context to package files, `src/`, `openapi/`, and `schemas/`. Runtime configuration is the environment variables in `.env-example`, except that report provenance reads only the allow-listed optional `BUILD_REVISION` (7–64 hexadecimal characters) and never serializes other environment variables; `dist/build-revision.json` takes precedence over it, an absent or invalid configured value is reported as `revision: null` with `revisionSource: "unavailable"`, and Coolify's runtime-only `SOURCE_COMMIT` is not read. Local source-mode and compiled runs use the same provider without `.git`; no git command runs per request. Behind a reverse proxy, `PUBLIC_BASE_URL` pins the OpenAPI server URL, otherwise it follows the `Host` and `X-Forwarded-Proto` headers.

Releases follow Semantic Versioning from Conventional Commits. `.github/workflows/release.yml` checks every push to `main` (format, lint, tests, build), then runs `npm run release`: semantic-release 25 with `@semantic-release/git` and the `conventionalcommits` preset, fetched with exact versions through `npx` so they stay out of the application's dependency tree and Docker image. `.releaserc.json` writes the version into `package.json` and `package-lock.json` (no npm publish), commits them as `chore(release): X.Y.Z [skip ci]`, tags `vX.Y.Z` and creates the GitHub Release. The deploy job pins the Coolify application's `git_commit_sha` to that release commit through the Coolify API and starts a deployment, so Coolify builds only released commits; its `production` environment holds `COOLIFY_URL`, `COOLIFY_APP_UUID` and the `COOLIFY_TOKEN` secret.

## Design assets

The web UI and the API documentation follow `DESIGN.md`, the Credimi Extras design specification vendored from [`ForkbombEu/credimi-extras-template`](https://github.com/ForkbombEu/credimi-extras-template). `brand/` holds the canonical assets; `src/api/assets/` holds their byte-identical runtime copies, served by Fastify under `/assets/` and copied to `dist/api/assets/` by `npm run build`. `fonts/` stays a sibling of `style.css` so its relative `@font-face` URLs resolve.

| Canonical asset | Runtime copy | SHA-256 |
| --- | --- | --- |
| `brand/style.css` | `src/api/assets/style.css` | `85daea5233603f12edbd6b0f40cc4b17c45c9434db7986df9ec8130dd81b8870` |
| `brand/logos/credimi_logo.svg` | `src/api/assets/credimi_logo.svg` | `031885760a9165e9d8d49eab45baca30ba5ed8dd1fbf0b4699fba2de5dc4feac` |
| `brand/logos/credimi_logo_negative.svg` | `src/api/assets/credimi_logo_negative.svg` | `32df33f9f5ffa696d452e1f65f5d6738b920415c5114db4b010af1f997a8cb3a` |
| `brand/logos/credimi_logo-transp.svg` | `src/api/assets/credimi_logo-transp.svg` | `8407a3ed0beddc137599f71498f1ca8e68766a2684dba80093ea25e17173eef7` |
| `brand/logos/credimi_logo-transp_white.svg` | `src/api/assets/credimi_logo-transp_white.svg` | `196017744fca7d3836720995aca8c55c8531908e8dcdafc5ca5e7b48ef8f7e10` |
| `brand/fonts/InterVariable.ttf` | `src/api/assets/fonts/InterVariable.ttf` | `29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031` |
| `brand/fonts/SourceCodeProVariable.ttf` | `src/api/assets/fonts/SourceCodeProVariable.ttf` | `b400fc584e10aff25d0e775ce181b4fc1c5ea1b5dc37b81aeb2084375b945790` |

Every HTML page (`/` and `/docs`) loads `style.css` first and the application stylesheet `src/api/assets/audit-ui.css` after it; the shared page chrome (Credimi Extras strips, topbar, footer) lives in `src/api/chrome.ts`. Logo use: the mark is the topbar home link (32px, beside the project title), the favicon (`/favicon.svg`) and the top Credimi Extras strip's glyph; the negative mark sits in the indigo footer; the white wordmark closes the footer's Credimi Extras strip. To move the brand, replace the `brand/` asset and its runtime copy together; `test/api.test.ts` checks byte equality, the logo pins, and that every `var()` reference is defined.

## Repository constraints

- Use small deterministic fixtures in `test/fixtures/`; do not commit large live Trusted List snapshots unless intentionally curated as small test fixtures.
- Generated audit outputs, fetched live artifacts, `dist/`, `node_modules/`, caches, local `.env` files, secrets, and temporary debugging files are not source artifacts.
- Use `artifacts/` for reviewable repository-local generated artifacts rather than `/tmp`.
- New durable commands belong in `package.json` scripts. Shell scripts use `set -euo pipefail`.
