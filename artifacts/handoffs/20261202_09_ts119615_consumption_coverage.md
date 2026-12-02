# Edition-pinned TS 119 615 consumption coverage

## Task

Resolve prompt 09: add an explicit consumption-coverage section and a
standards-to-tests matrix for ETSI TS 119 615 V1.4.1, with clause/procedure
IDs, real test pointers, dynamic implemented/partial/missing-input/
not-implemented status, and separate authentication/runtime/QEAA/credential/
pilot-authority axes. Preserve the 4.12 gate as not assessed for list-only
input and label caller-supplied credential evidence.

## Commit

Pending in the prompt-09 commit.

## Files Changed

- `src/standards/ts119615Coverage.ts` (new) — edition pin, requirement
  catalogue and test pointers, bounded evidence evaluator, external
  credential-verifier contract.
- `src/types.ts` — `TrustListContextOptions.ts119615`,
  `TrustedListAuditResult.ts119615Coverage`, CLI evidence path.
- `src/audit.ts` — attach the separate result when evidence is supplied or an
  Aptitude profile is selected; list-only defaults to 4.12 not assessed.
- `src/api/schemas.ts`, `openapi/we-build-tl-audit.openapi.yaml` — typed
  `context.ts119615` request seam and result description.
- `src/cli.ts` — `--ts119615-evidence <path>`.
- `src/report/markdownReport.ts` — separate coverage section with ledger table.
- `test/ts119615Coverage.test.ts` (new),
  `test/fixtures/ts119615-credential-boundary.json`.
- `README.md`, `STANDARDS.md`.

## Commands and Tests Run

- `npm run lint` — passed after concurrent export files compiled.
- `npx vitest run test/ts119615Coverage.test.ts` — **12/12 passed**.
- Focused regression set (08/09/11 plus aptitude/audit/api/report/context) —
  **113/113 passed**.

## Implementation Notes

- The standard object pins ETSI TS 119 615 V1.4.1 (01.04.01, 2026-05). The
  WE BUILD V1.3.1 contract is a separate edition identity with
  `substitution: "none"`.
- Requirement IDs cite clauses 4.3, 4.6 and 4.12 and the selected procedures;
  every entry carries concrete test pointers. Status is dynamic: missing
  evidence becomes `missing_input`, bounded consumed evidence is `partial` or
  `implemented`.
- Authentication keeps source LOTL/TL Status/Sub-Status and warnings verbatim.
  Runtime refusal is a separate axis and never rewrites authentication.
- Service matching keeps direct identity and issuing-CA path separate.
  Matching failure/conflict prevents a QEAA pass.
- Only exact `Svctype/EAA/Q` supports QEAA. `EAA` is explicitly not qualified.
- List-only input reports 4.12 `not_checked`; the boundary fixture proves no
  attestation is simulated.
- Caller-supplied credential validation is labelled `caller_supplied` and its
  detail says it is not Inspector-verified.
- Withdrawal is refused for current QEAA status; authenticated history is
  surfaced as historical entitlement only.

## Known Caveats

- This is bounded consumption coverage, not a complete TS 119 615
  implementation or certification. Credential signature/path verification is
  external to Inspector.
- Exact clause numbers beyond the 4.3/4.6/4.12 references supplied by the
  pinned task were not independently reread from a verified 615 PDF copy.
- GUI/PDF presentation is left to the export agent; JSON and Markdown are
  produced here.
