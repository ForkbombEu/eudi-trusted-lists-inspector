# Chapter-aware TS 119 612 current status starting time

## Task

Resolve prompt 03: replace the unconditional `StatusStartingTime >= ListIssueDateTime` assertion with the introducing-publication distinction required by ETSI TS 119 612 V2.4.1 clause 5.5.5. Keep presence and strict UTC syntax local; distinguish unchanged carry-over, a newly introduced backdated status, future dates and insufficient/contradictory predecessor evidence; never turn a missing predecessor into a pass or a failure.

## Commit

Pending in the prompt-03 commit (`fix(ts119612): judge status starting time by introducing publication`).

## Files Changed

- `src/xml/ts119612StatusChronology.ts` (new)
- `src/xml/ts119612TspServices.ts`
- `src/xml/ts119612Checks.ts`
- `src/audit.ts` (minimal wiring for supplied prior artifacts)
- `src/standards/ts119612Requirements.ts`
- `test/ts119612StatusChronology.test.ts` (new)
- `test/ts119612TspServices.test.ts`
- `test/ts119612Coverage.test.ts`
- `test/fixtures/ts119612-chronology-{eaa,qeaa}-sequence-{2,3}.xml` (copied from `evidence/current-review`; signature bytes retained but not relied on)
- `STANDARDS.md`
- `README.md`
- `artifacts/handoffs/20261202_03_status_start_context.md`

## Commands and Tests Run

- Official primary source read: ETSI TS 119 612 V2.4.1 (2025-08) PDF, clauses 5.3.14, 5.5.5, 5.5.10, 5.6.5 and Annex G.3 (`https://www.etsi.org/deliver/etsi_ts/119600_119699/119612/02.04.01_60/ts_119612v020401p.pdf`).
- Aptitude PR #135 topic:291 source read at pinned `1941b7f7bae424ca99fb7365ab771ef8eff367f7`; recorded as supporting pilot evidence only.
- `npm run format` and `npm run format:check` — passed.
- `npm run lint` — passed.
- `npx vitest run test/ts119612StatusChronology.test.ts test/ts119612TspServices.test.ts test/ts119612Coverage.test.ts test/ts119612Requirements.test.ts` — 32/32 passed after the review fix.
- `npx vitest run` at 15:32 — 56 files, 428/428 passed.
- A later full-suite rerun while concurrent UI edits were in flight reported 425/428; all three failures were in `test/api.test.ts` and `test/auditUi.test.ts` (the UiStatuses agent's area), not in these TS 119 612 tests.

## Implementation Notes

- Clause 5.5.5 forbids setting the date "associated to the new current status" before re-issuance. An unchanged status carried by a successor keeps its original effective date (Annex G.3 moves the previous current state to history only when the status changes), so the old unconditional comparator was overbroad.
- The new evaluator:
  - fails only mandatory absence or malformed UTC syntax locally;
  - passes a date equal to the current issue date; reports a later future date as `inconclusive` because the clause does not explicitly resolve scheduled future effective dates;
  - matches current and predecessor services by service type plus X.509 public-key hash, certificate-derived or explicit SKI, normalised X.509 subject DN or non-PKI `Other` identifier, so certificate, `X509SKI` and `X509SubjectName` forms of one identity are equivalent (clause 5.5.3);
  - only reports a new-service `fail` when every same-type predecessor service has a comparable identity and none matches; a same-type predecessor without comparable identity evidence is `inconclusive`, and unmatched services never borrow another service's `priorStatus`/`priorStatusStart`;
  - passes a backdated date only when a comparable immediate predecessor (consecutive `TSLSequenceNumber`) carries the same status and effective date;
  - fails when that immediate predecessor shows a different status, a changed effective date or a newly appearing service;
  - returns `not_checked` with the missing input when no comparable predecessor exists, and `inconclusive` when sequence/immediate-predecessor evidence is insufficient or contradictory;
  - records `statusTransitionHistoryChecked`, `predecessorRelation`, `priorStatus`, `priorStatusStart`, `priorSource`, `missingInput`, `futureEffectiveDate` or `contradictoryHistory` in evidence.
- Prior artifacts supplied through CLI `--prior-lote` or API `context.priorArtifacts` are extracted before the current assessment and also replace the previous coverage finding through the existing context pass.
- The ledger family `ts119612.service.status_start` keeps its stable check ID, moves from `local` to `mixed` evidence scope, cites clauses 5.3.14/5.5.5/5.5.10/5.6.5 and Annex G.3, and remains `partial`.
- The real Credimi sequence-2/sequence-3 fixtures prove the unchanged case: the country-only successor keeps `2026-09-18T14:03:25Z` (EAA) and `2026-09-18T14:12:07Z` (QEAA) while the sequence-3 issue date is `2026-12-02`.

## Known Caveats

- Signature-time consistency remains unchecked (`signingTimeConsistencyChecked: false`).
- The standard does not explicitly state a future-date prohibition; the Inspector reports it as inconclusive and documents the ambiguity in `STANDARDS.md`.
- Supplied prior artifacts without consecutive sequence numbers cannot establish the introducing publication; the result stays inconclusive rather than being inferred.
- The Aptitude topic:291 rule is pilot evidence for the same distinction, not a global replacement of the ETSI interpretation.

## Follow-up Backlog

- No remaining prompt-03 work. Later trust-context prompts may reuse the exported status snapshots, but must not treat an absent predecessor as a pass.
