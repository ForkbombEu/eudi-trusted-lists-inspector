# Scoped trust-source context for direct artifacts and index children

## Task

Resolve prompt 08: report signature integrity, signer authorisation under the
supplied bootstrap evidence, pointer consistency, runtime acceptance, service
eligibility and institutional authority as separate axes for a direct artifact
and each index child. Keep the unsigned OJA assumption explicit, isolate
profile/type/territory scope and signer roles, test both Aptitude and WE BUILD
QEAA routes, and prevent pilot results from becoming path, credential or
institutional conclusions.

## Commit

Pending in the prompt-08 commit.

## Files Changed

- `src/profiles/aptitudeTrustContext.ts` (new) — trust-axis assessment, actor
  identity matching, anchor equivalence, QEAA dispatch, pivot policy, EAA-type
  classification.
- `src/types.ts` — `TrustedListContextOptions.aptitudeTrustContext`,
  `TrustedListAuditResult.aptitudeTrustContext`, CLI trust-context path.
- `src/audit.ts` — attach the separate result block when scoped evidence is
  supplied; strict/base results are untouched.
- `src/api/schemas.ts`, `openapi/we-build-tl-audit.openapi.yaml` — typed
  `context.aptitudeTrustContext` request seam and result description.
- `src/cli.ts` — `--trust-context <path>`.
- `src/report/markdownReport.ts` — separate Markdown axis section.
- `test/aptitudeTrustContext.test.ts` (new), `test/fixtures/aptitude-trust-context.json`.
- `README.md`, `STANDARDS.md`.

## Commands and Tests Run

- `npm run lint` — passed.
- `npx vitest run test/aptitudeTrustContext.test.ts test/aptitudePr135.test.ts test/audit.test.ts test/api.test.ts test/report.test.ts` — **70/70 passed**.

## Implementation Notes

- `assessAptitudeTrustContext` never reports OJA as authenticated. A matching
  signer set passes only with `authority: pilot_bootstrap_only` unless an
  authenticated parent or caller-authenticated material is supplied. Marking
  OJA `independentlyAuthenticated: true` fails the scope/signer axes.
- Index-child authorisation fails for a modified/missing pointer, a different
  declared type/territory, or an untrusted parent; an internally consistent
  child under an untrusted parent is not trusted delegation.
- Signer roles are checked before certificate matching; root signer, list
  signer and service identity cannot substitute for each other.
- `dispatchQeaaRoute` selects Aptitude XML TL pointers by territory + XML MIME
  and reports `loteFallback: refused`; WE BUILD requires exact EAA/Q service
  evidence and does not infer QEAA from EUgeneric.
- `matchActorIdentity` uses exact subject-DN or public-key equality only for
  the same actor role; cross-role selection returns an explicit source gap.
  `assessAnchorEquivalence` requires role, subject and key equality.
- `assessPivotPolicy` keeps LoTE pivots disabled while LOTL archived pivots
  remain available, and rejects archived pivots used as current lists.
- Integration tests prove direct and aggregate discovery keep equal
  TS 119 602 check IDs/statuses and that the axes are visible in Markdown.

## Known Caveats

- The OJA input is caller-supplied evidence; no partner OJA was available.
- Trust-context evidence is opt-in; without it the axes are not produced and
  default behaviour is unchanged.
- The GUI axis rendering is left to the later export/UI agent; this commit
  provides the JSON contract and Markdown output.
