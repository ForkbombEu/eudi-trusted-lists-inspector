# Certificate extension consistency before Annex D/E roles

## Task

Repair the Inspector follow-up of issue #2: reject a certificate whose KeyUsage
asserts `keyCertSign` while BasicConstraints is absent or `CA:FALSE`, before a
direct-signing bit can select a PID or Wallet service-certificate role. Keep
malformed extensions distinct from absent ones and keep every invalid
certificate in a multi-certificate service visible.

## Commit

Pending in the prompt-01 commit (`fix(ts119602): reject keycertsign without ca
before choosing a service role`).

## Files Changed

- `src/standards/ts119602Profiles.ts`
- `test/ts119602Profiles.test.ts`
- `test/fixtures/test-service-{direct,nonrepudiation}-keycertsign-{not-ca,no-bc}.pem`
- `test/fixtures/test-service-direct-keycertsign-ca.pem`
- `test/fixtures/test-service-malformed-{keyusage,basicconstraints}.pem`
- `test/fixtures/test-service-keycertsign-not-ca.pem`
- `test/fixtures/test-service-no-keyusage.pem`
- `STANDARDS.md`
- `README.md`
- `artifacts/handoffs/20261202_01_certificate_consistency.md`

## Commands and Tests Run

- Primary RFC text read: RFC 5280 section 4.2.1.9 (and 4.2.1.3), which says
  `keyCertSign` MUST NOT be asserted when `cA` is not asserted.
- Publisher parity commit read: `git -C ../eudi-trusted-list-publisher show
  bcf2883`; the public PEM fixtures named above are copied from it, with no
  runtime or source import from that repository.
- `npm run lint` — passed.
- `npx vitest run test/ts119602Profiles.test.ts` — 33/33 passed.

## Implementation Notes

- Added a direct DER extension reader for KeyUsage and BasicConstraints so the
  certificate evidence distinguishes `present=false`, `present=true, malformed=false`
  and `present=true, malformed=true`.
- Intrinsic consistency now runs before the PID/Wallet role table. A
  `keyCertSign` + non-CA certificate is `incompatible`, role
  `inconsistent_extensions`, with `violatedRule` set to the RFC 5280 4.2.1.9
  rule, asserted usages, the CA state (`CA=false` or BasicConstraints absent),
  the role interpretation and the applicable Annex D/E rule in the reason.
- A malformed KeyUsage or BasicConstraints is incompatible and the message says
  "present but malformed"; it is never rendered as "no KeyUsage extension".
- `CA:TRUE` with `digitalSignature` + `keyCertSign` is consistent and remains a
  compatible `direct_signing_and_issuing_ca` role under both Annex D and E.
- Invalid certificates remain individual observations; aggregated service
  findings fail if any observation is incompatible, and the service message
  names each failing common name even when a valid sibling exists.
- No list-signing certificate, PKIX path, revocation, signer authorisation or
  private-key claim was added.

## Known Caveats

- The extension reader covers the two extensions the role policy depends on.
  It does not claim complete RFC 5280 extension processing.
- The parity outcome with the Publisher is fixture-level contract alignment, not
  a shared implementation or independent validation of either tool.

## Follow-up Backlog

- None for this prompt. Annex F/G/H/I certificate policy is unchanged.

## Reviewer follow-up

- The intrinsic RFC 5280 check now also runs before the generic Annex F–I
  certificate-role logic. Malformed KeyUsage/BasicConstraints and
  `keyCertSign` without `CA=true` are incompatible there too, with
  `violatedRule`; well-formed F–I certificates keep their previous outcomes.
- Added focused F–I tests for the parity fixtures and an end-to-end audit test
  that asserts the Markdown diagnostic contains the RFC 5280 4.2.1.9 reason and
  the certificate CN, and that the TS 119 602 conformance level is
  `non_conformant`.
