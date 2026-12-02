# Versioned APTITUDE pilot profile and scoped external signer resolution

## Task

Add the explicit opt-in `aptitude-pr135-1941b7f` profile, strict compact-JWS
verification with thumbprint-only external signer material, the seven-type
pilot data/profile checks, and consistent URL/content API, CLI and GUI
selection. Keep the pilot result separate from strict ETSI findings and leave
the generic x5c JAdES path unchanged.

## Commit

Pending in the prompt-10 commit
(`feat(profiles): add versioned aptitude pilot signer resolution`).

## Source revisions

- PR URL: https://github.com/APTITUDE-Consortium/wp2-trust-specifications/pull/135
- Pinned head: `1941b7f7bae424ca99fb7365ab771ef8eff367f7`
- Base: `361a6705533b0b4b69cefd32e7da87c938db7fb3`
- State at implementation: OPEN, DRAFT, not merged.
- Drift check on 2026-12-02: PR metadata and `refactor-of-lote-val` head still
  `1941b7f7bae424ca99fb7365ab771ef8eff367f7`; no source drift from the pinned
  review.
- Pinned source SHA-256 observed: trusted-list topic
  `15d4e42a...`; trust-anchor validation `3ab6eaa5...`; LoTE OpenAPI
  `91a23ed5...`. These identities are recorded in the profile metadata and
  match the review-package capture hashes.

## Files Changed

- `src/profiles/aptitudePr135.ts` — versioned profile registry, declared
  deviations, limitations, standards and seven-type matrix.
- `src/profiles/aptitudePr135Jws.ts` — strict canonical compact parser,
  duplicate-member detection, bounded scoped material resolution and ES256
  verification over the original signing input.
- `src/profiles/aptitudePr135Checks.ts` — pilot topic/OpenAPI data/profile
  checks, including the custom EAA type, Wallet critical extension, PuB-EAA
  history by SKI, prohibited self-pointers/archive/pivots and absent-list
  semantics.
- `src/profiles/aptitudePr135Assessment.ts` — separate `aptitudeProfile`
  result block and PROCESS status/sub-status mapping.
- `src/types.ts` — profile selection, signer material and result contracts.
- `src/json/loteChecks.ts`, `src/audit.ts` — explicit profile plumbing; strict
  checks and default behaviour remain unchanged.
- `src/api/routes.ts`, `src/api/schemas.ts`,
  `openapi/we-build-tl-audit.openapi.yaml` — top-level `profile` request field
  and typed response schema.
- `src/cli.ts` — `--profile`, `--lote-type`, `--signer-material`.
- `src/api/auditUi.ts` — advanced-options profile/type/material controls and
  request field only.
- `src/report/markdownReport.ts` — separate profile Markdown section.
- `README.md`, `STANDARDS.md` — user-visible behaviour and pilot/strict
  separation.
- `test/aptitudePr135.test.ts`, `test/helpers/aptitudeFixtures.ts` — genuinely
  signed local fixtures generated from P-256/P-384 keys and self-signed DER
  certificates. No private keys or certificates are committed.

## Commands and Tests Run

- `npm run lint` — passed.
- `npm run format` and `npm run format:check` — passed.
- `npx vitest run test/aptitudePr135.test.ts` — **18/18 passed** at implementation, **21/21 passed** after review follow-up.
- Focused regression: `npx vitest run test/jades.test.ts
  test/loteChecks.test.ts test/audit.test.ts` — **29/29 passed**.
- API/report regression: `npx vitest run test/api.test.ts test/report.test.ts`
  — **28/28 passed**.
- Full suite: `npx vitest run` — **57 files, 457/457 tests passed**.

Covered cases include the generic x5c control, all seven valid pilot types,
valid thumbprint-only pilot, strict-vs-pilot side by side on identical bytes,
missing/malformed/wrong/ambiguous signer sets, same key under a different DER
certificate, wrong material/payload scope, expired signer, payload/header
tampering, duplicate header/payload members, forbidden `x5c`/`kid`/`x5u`/`jku`,
detached and unencoded payloads, unsupported critical headers, alg/key
mismatch, absent versus empty `TrustedEntitiesList`, unrecognized critical
service extensions, PuB-EAA SKI history and withdrawn current status, and the
artifact content API accepting/rejecting profile selection.

## Result and Data Contracts

`TrustedListAuditResult.aptitudeProfile?: AptitudeProfileAssessment` is a new
optional sibling of `ts119602`, `ts119612` and `extracted`. It never replaces or
modifies strict findings.

```ts
interface AptitudeProfileSelection {
  id: "aptitude-pr135-1941b7f";
  requestedLoteType: string;
  signerMaterial?: ExternalSignerCertificateSet;
}

interface ExternalSignerCertificateSet {
  profileId: "aptitude-pr135-1941b7f";
  requestedLoteType: string;
  source: string;                    // OJA publication URI
  origin: string;                    // provenance of the supplied set
  independentlyAuthenticated: boolean;
  certificates: string[];            // bounded Base64 DER material, max 64
}
```

`AptitudeProfileAssessment` exposes `profileRevision` (PR/head/base/state/
reviewedAt), `status` (`PROCESS_PASSED|PROCESS_FAILED|not_checked`),
`subStatus`, pilot `checks`, signer `certificates`, `signerResolution`
(`resolved|missing_material|wrong_scope|invalid_material|
invalid_reference_encoding|non_authorised_signer|ambiguous_signer|
expired_signer|key_mismatch|invalid_signature`), `bootstrap` (unsigned OJA
assumption), `payload` (`verified`, SHA-256, LoTEType), `deviations`,
`limitations` and versioned `standards`. Downstream provenance/export/runtime
work should consume these fields rather than re-parsing the artifact.

Registry exports for later prompts: `APTITUDE_PR135_PROFILE`,
`APTITUDE_PR135_LOTE_TYPES`, `APTITUDE_PR135_STANDARDS`,
`aptitudeLoteTypeProfileFor`, `aptitudeServiceTypeAllowed`.

## Review Follow-up

A reviewer reproduced pilot trust being derived from an invalid protected header:
signer resolution and ES256 verification ran even when parsing failed, so
`payload.verified` could be true for `alg:none`, unsupported `crit`, or duplicate
`LoTE` claims. The fix gates resolution and verification on a valid protected
header, requires `parsed.valid && headerValid && signatureVerified` before
marking the payload verified, and adds signed regression tests for those cases.
The pinned topic's TS 119 602 Clause 6.8.0 signer subject rule is now implemented
as pilot-policy checks: signer `countryName` must be `EU`, and a signer
`organizationName` must match a verified `SchemeOperatorName`.

## Known Caveats

- PR #135 is an open draft, not a released standard or proof of a deployed
  Aptitude service. No partner OJA or live endpoint was supplied or called.
- TS 119 605 V0.0.3 (2026-06) remains a draft reference. Its PDF could not be
  verified, so clause-level 605 coverage is explicitly unverified.
- Entity-to-certificate identity matching, trust-anchor selection from a
  caller-supplied Sign-Seal-Chain, runtime caching, sequence rollback and
  persistence belong to later prompts (08/09/11) and are not claimed here.
- The pilot result does not assert certificate-path validity, qualification or
  institutional EU authority.

## Scope Changed

- CLI: yes (explicit profile options)
- API: yes (top-level `profile` on audit and artifact requests)
- OpenAPI: yes (requests and result schema)
- Validators/schemas: yes (bounded signer material and profile selection)
- Reports: JSON result block and Markdown section
- Fixtures/docs: local signed test fixtures; README and STANDARDS updates
- Handoff policy: followed
