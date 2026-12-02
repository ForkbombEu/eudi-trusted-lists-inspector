# Base TS 119 602 validation versus application-profile dispatch

## Task

Stop reporting a valid custom/unknown absolute `LoTEType` URI as a critical
Annex D–I violation. Keep base TS 119 602 validation independent, report
application-profile conformance as not established, and preserve real
missing-type, malformed-type, conflict, unsupported-binding, forbidden-binding
and caller-demanded-profile failures. Do not infer a pilot profile or a
QEAA/PID/Wallet role from a generic pointer.

## Commit

Pending in the prompt-02 commit (`fix(ts119602): separate base validation from
application profile dispatch`).

## Files Changed

- `src/standards/ts119602Profiles.ts`
- `src/json/loteChecks.ts` (declared-profile option only)
- `src/xml/loteMetadata.ts`, `src/standards/ts119602AlternativeXml.ts`,
  `src/audit.ts` (pass the classified declared profile)
- `test/ts119602Profiles.test.ts`
- `test/loteChecks.test.ts`
- `test/audit.test.ts` (WE BUILD live regression expectation)
- `STANDARDS.md`
- `README.md`
- `artifacts/handoffs/20261202_02_base_vs_profile_dispatch.md`

## Commands and Tests Run

- Primary text read: ETSI TS 119 602 V1.1.1 clauses 4.7, 6.3.0, 6.3.3 and
  Table 1 from the official PDF (`ts_119602v010101p.pdf`). `LoTEType` is
  optional in the base model and mandatory only for explicit scheme
  information; Annex D–I are additional profile constraints.
- `npm run lint` — passed.
- `npx vitest run test/ts119602Profiles.test.ts test/loteChecks.test.ts
  test/audit.test.ts test/ts119602AlternativeXml.test.ts
  test/ts119602IdunionRegression.test.ts test/ts119602Context.test.ts
  test/ts119602Coverage.test.ts` — 7 files, 99/99 tests passed.

## Dispatch Behaviour

| Evidence | Finding |
| --- | --- |
| Exact Annex D–I URI | `pass`; the Annex family findings run. |
| Valid absolute custom/unregistered URI | `unsupported` (warning); base checks continue and `applicationProfileConformance: not_established`. Not a violation, not a conformance claim. |
| Type absent in implicit mode | `not_applicable` (info). |
| Type absent in explicit mode | `fail` (critical), Table 1. |
| Type present but not an absolute URI | `fail` (critical), clause 6.3.3. |
| Embedded/declared conflict | `fail` (critical). |
| Caller-declared Annex D–I profile not selected by the embedded type | `fail` (critical). |
| Known Annex profile with a forbidden/unsupported binding | The profile binding finding still fails (critical). |

No WE BUILD allowlist or hostname/pointer heuristic was added. The classified
`declaredProfile` (for example a LoTL pointer qualifier) is plumbed to the
dispatch so a demanded profile is not silently accepted as a custom one.

## Live WE BUILD index reruns

Before (`artifacts/reference-smoke/we-build-index/baseline-20261202T150000Z/`)
and after (`.../after-20261202T153000Z/`), using the built CLI with
`--no-fetch`, timeout 20 s and concurrency 1. TLS/HTTP inputs were fetched
successfully; only the index artifact was assessed.

| Representation | Before | After | Other findings |
| --- | --- | --- | --- |
| `.jws` | `ts119602.profile.dispatch` fail/critical | `unsupported`/warning | Unchanged: `json_lote.signature.jades_signer_subject.organization` fail, `ts119602.structure.scheme_information_presence` fail, `ts119602.scheme.policy_or_legal_notice` fail. |
| `.json` | `ts119602.profile.dispatch` fail/critical | `unsupported`/warning | Unchanged: JSON schema fail, missing compact JAdES fail, JAdES Baseline B fail, scheme-information-presence fail, policy/legal-notice fail. |
| `.xml` | No `ts119602.profile.dispatch` | No `ts119602.profile.dispatch` | Unchanged; the artifact remains a TS 119 612 alternative-XML candidate with `ts119602.conformanceLevel: not_applicable`. |

A machine diff of `id/status/severity` pairs shows exactly one changed line per
JSON representation (the dispatch finding) and no changes for XML. The index is
still reported non-conformant for its remaining concrete failures; the repair
does not suppress them.

## Data Contracts Added

- `Ts119602ProfileAssessmentInput.declaredProfile?: Ts119602Profile` — the
  caller-demanded profile, normally taken from
  `ts119602Classification.evidence.declaredProfile`.
- `ts119602.profile.dispatch` evidence now includes `embeddedType`,
  `declaredProfile`, `profileSelectionStatus`, `schemeMode`, `typePresent`,
  `registryVersion`, `registeredTypes`, and one of `applicationProfile`
  (`custom_or_unregistered`), `applicationProfileConformance`
  (`not_established`, `not_applicable`, `conflict`) or
  `applicationProfileConformance: assessed_by_annex_findings` for a selected
  Annex profile. `typeValidation` is included for malformed type URIs.

## Known Caveats

- The inspector does not assess conformance to the custom profile itself; the
  `unsupported` status is deliberate and must not be read as conformance.
- No pilot-profile selection is inferred from `LoTEType`; a later explicit
  opt-in pilot module must keep its result separate from this dispatch and from
  strict Annex findings.
- Base coverage remains partial; the change neither completes it nor changes
  its blockers.
