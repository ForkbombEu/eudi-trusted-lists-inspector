# Deployed build provenance at the deployment boundary

- Task: Prompt 04 (`trust-inspector/04-repair-deployed-provenance-issue-4.md`), tracking issue #4. Preserve e9cbff2; wire the real deployment path and keep unknown provenance honest.
- Commit: pending (this handoff is written before the task commit).

## Root cause

The live `https://trust-inspector.credimi.io/health` returned `revision: null, revisionSource: unavailable` on 2026-12-02. The Dockerfile only read a `BUILD_REVISION` build argument that defaults to empty, and the deployment uses Coolify's Dockerfile build pack, which never sets `BUILD_REVISION`. Coolify provides the selected commit as `SOURCE_COMMIT`, but by default only at runtime ("Source commit availability: Runtime only (preserves cache)"); see <https://coolify.io/docs/applications/configuration/advanced>. `npm run build` also never ran the embedding helper, so a local `dist/` could keep a stale `build-revision.json`.

## Files Changed

- `Dockerfile` — declares `BUILD_REVISION` and `SOURCE_COMMIT` after `npm ci` and runs `npm run build`.
- `package.json` — `build` ends with `node src/build/embed-build-revision.mjs`.
- `src/build/embed-build-revision.mjs` — accepts `BUILD_REVISION` or `SOURCE_COMMIT`; refuses non-hex or two different commits; removes a stale file when neither is set; optional output path for tests.
- `src/provenance.ts` — `AuditProvenance.applicationProfiles` (installed opt-in profiles with their pinned specification revision), `appliedStandardsFor` (available vs applied), `deployedIdentity` (health body).
- `src/api/routes.ts` — `/health` and `/healthz` return the build, schema and application-profile identities.
- `src/report/exportModel.ts`, `src/report/pdfReport.ts` — "available" bundles/profiles section; per-artifact applied standards and applied profile (with its source revision). Previously every artifact listed all schemas as "applied".
- `src/report/markdownReport.ts`, `src/api/auditUi.ts` — provenance labels say "available" and list the installed application profile.
- `src/report/wp4EvidenceReport.ts` — older manifests read as having no application profiles.
- `openapi/we-build-tl-audit.openapi.yaml` — `HealthResponse`, `AuditProvenance`, `ApplicationProfileProvenance`.
- `test/provenance.test.ts`, `test/api.test.ts` — behaviour tests replace the old Dockerfile source-text test.
- `README.md`, `SPECS.md`.

## Commands and Tests Run

- `npm run lint` — pass. `npm run format` / `npm run format:check` — pass.
- `npx vitest run` — 65 files, 552/552 pass.
- `docker build --build-arg SOURCE_COMMIT=<sha>` (Coolify path) → `/health` `revision=<sha>`, `revisionSource=embedded_build`, three schema SHA-256 values, profile `aptitude-pr135-1941b7f@1941b7f…`; the same revision and schema hashes appeared in a single-artifact assessment, a LoTL audit, its Markdown, and the full-scope Markdown and PDF exports (PDF text extracted with `pdftotext`).
- `docker build` without arguments → `revision: null`, `revisionSource: unavailable`.
- `npm run build` locally without arguments → no `dist/build-revision.json`; CLI Markdown says "not available".

## Outstanding deployment action (live verification not possible from this session)

No Coolify access is available here. To finish issue #4 on `trust-inspector.credimi.io`:

1. In the Coolify application: **Advanced → Build → Source commit availability → Available during build**. (Alternative: add a build variable `BUILD_REVISION=<commit sha>`; do not set it as a runtime-only variable.)
2. Redeploy from the commit that contains this change.
3. Check `curl https://trust-inspector.credimi.io/health`: `revision` must equal the deployed commit and `revisionSource` must be `embedded_build`; compare `standards[].schemas[].sha256` with a report's `provenance.standards`.

Until then the live health endpoint still reports `revision: null`, which is the honest value for the current image.

## Known Caveats

- The dated 2026-11-30 WP4 report (`docs/wp4-idunion-technical-report.md`) is a historical snapshot and was not edited. A new dated evidence bundle should only be produced after the deployed revision is identified and rerun.
- TS 119 605 V0.0.3 clause-level coverage remains unverified (recorded in the profile limitations); the provenance reports the profile's draft status rather than a published-standard verdict.

## Scope Changed

- CLI: no new flags (output provenance only)
- API: `/health` body extended; `provenance.applicationProfiles` added
- OpenAPI: yes
- Validators/schemas: no
- Reports: provenance and applied-standards labelling
- Fixtures/docs: README, SPECS, handoff
- Handoff policy: followed
