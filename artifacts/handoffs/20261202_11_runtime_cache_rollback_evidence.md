# Deterministic Aptitude runtime freshness and rollback evidence

## Task

Resolve prompt 11: add bounded typed runtime evidence and a pure deterministic
transition evaluator with a controllable clock; test refresh/freshness,
rollback/content conflicts, exact LoTE payload digests, validated XML
reference digests, persistence-before-acceptance, scope separation, archived
pivots, removal/history and the source sub-status ambiguity. Keep Inspector
stateless across requests and document the external consumer/persistence
contract.

## Commit

Pending in the prompt-11 commit.

## Files Changed

- `src/profiles/aptitudeRuntime.ts` (new) — evidence types, pure transition
  evaluator, JWS/XML digest helpers, `runtimeScopeKey`, optional
  `RuntimeStateStore` seam.
- `src/types.ts` — `TrustListContextOptions.runtime`,
  `TrustedListAuditResult.aptitudeRuntime`, CLI evidence path.
- `src/audit.ts` — attach the runtime result when runtime evidence and an
  explicit pilot profile are supplied.
- `src/api/schemas.ts`, `openapi/we-build-tl-audit.openapi.yaml` — optional
  `context.runtime` seam and result description.
- `src/cli.ts` — `--runtime-evidence <path>`.
- `src/report/markdownReport.ts` — separate runtime section.
- `test/aptitudeRuntime.test.ts` (new),
  `test/fixtures/aptitude-runtime-evidence.json`.
- `README.md`, `STANDARDS.md`.

## Commands and Tests Run

- `npm run lint` — passed after concurrent export files compiled.
- `npx vitest run test/aptitudeRuntime.test.ts` — **15/15 passed**.
- Focused regression set (08/09/11 plus aptitude/audit/api/report/context) —
  **113/113 passed**.

## Implementation Notes

- `assessAptitudeRuntimeTransition(evidence, now)` is pure and consults no
  module-global state or wall clock beyond the supplied clock.
- Refresh is required for no accepted cache, `>= 24h` since last successful
  retrieval, or `>=` accepted NextUpdate; exact equality is tested on both.
  A required refresh that failed or was not attempted refuses runtime use
  before candidate rollback, preserving authentication.
- Candidate `ListIssueDateTime > evaluation` is refused as
  `LOTE_PROFILE_VIOLATION` with `notYetValid: true`, an `ambiguities` entry and
  the alternate `LOTE_NOT_YET_VALID` preserved. Candidate `NextUpdate <
  evaluation` is overdue; exact equality remains current.
- Rollback: lower sequence refused, same sequence with different digest
  refused, unchanged same sequence accepted, higher sequence accepted.
  Non-comparable/unsupported digests refuse rather than assume equality.
- LoTE digest = SHA-256 of exact JWS payload octets. A re-signature with the
  same payload has the same digest; the compact token is never hashed.
- XML digest is read only from a whole-document reference with enveloped +
  exclusive-c14n transforms and SHA-256 DigestMethod, and only when the caller
  states the reference was cryptographically validated. Otherwise the result
  is `unsupported` with an explicit limitation; no string replacement or
  reserialization hash is used.
- `applyAptitudeRuntimeTransition` reads/commits through a caller-owned
  `RuntimeStateStore`; a failed/conflicting commit refuses runtime success.
  Tests inject failed commit, restart restoration and a concurrent race.
- Scope key uses logical list identity/profile/type/territory/requested type,
  not location, so authenticated location updates retain rollback protection.
  Archived LOTL pivots are `not_applicable` and non-operational.
- Membership withdrawal/removal is refused; authenticated history yields only
  `HISTORICAL_ENTITLEMENT_ONLY`, never a current operational list.

## Known Caveats

- Caller-supplied evidence is not proof that a real wallet performed these
  operations; an integration harness must identify independently observed
  traces separately.
- The Inspector does not persist accepted state itself. The external consumer
  must provide atomic compare-and-commit storage; the requirement is documented
  in `RuntimeStateStore` and the README.
- The XML digest path exposes a cryptographically validated reference digest;
  it does not implement a standalone c14n engine.
- GUI/PDF presentation is left to the export agent; JSON and Markdown are
  produced here.
