# Standards and Conformance Profile

## Scope and reference inputs

This repository is an evidence-oriented assessment utility for trust-list structure, signatures, profiles, trust anchors, certificate chains, and machine-readable audit output. It is not a general-purpose PKI stack, a legal conformance authority, or an ETSI replacement.

The assessment scope includes:

- ETSI TS 119 612 XML Trusted Lists / LoTLs;
- ETSI TS 119 602-style JSON/XML LoTE artifacts, where applicable;
- WE BUILD WP4 LoTL/LoTE profiles;
- EUDI Reference Implementation trusted-list fixtures; and
- Wallet / Verifier trust-chain test-readiness checks for FCAF-style wallet testing.

First-class reference and testing inputs are:

- EUDI RI Trusted List Provider hosted list service: `https://trustedlist.serviceproviders.eudiw.dev/`
- EUDI RI RP Registration Service / guide: `https://registry.serviceproviders.eudiw.dev/guide`
- WE BUILD WP4 LoTL JSON: `https://webuild-consortium.github.io/wp4-trust-group/list_of_trusted_lists.json`
- WE BUILD WP4 LoTL XML: `https://webuild-consortium.github.io/wp4-trust-group/list_of_trusted_lists.xml`

The hosted EUDI RI Trusted List Provider is a reference/testing input, not a production trust source unless explicitly configured as such. Live checks against these URLs are optional/manual; normal tests must not depend on live network access.

## Normative compatibility requirements

### Artifact applicability

- Classify an artifact before applying conformance checks; do not assess every artifact as ETSI TS 119 612.
- XML `TrustServiceStatusList` artifacts may receive ETSI TS 119 612-style checks.
- JSON LoTE/LoTL artifacts are not ETSI TS 119 612 XML artifacts and must report `not_applicable` for TS 119 612.
- Assess JSON LoTE/LoTL under JSON LoTE, ETSI TS 119 602, or WE BUILD profile checks only when those checks are explicitly implemented.
- Plain XMLDSig presence is not full XAdES or ETSI-profile conformance.
- Keep schema, signature, semantic, profile, certificate-validity, and trust-chain-usability results separate.
- Do not report “fully conformant” unless every relevant implemented check passes and the report states the limits of implemented checks.

### EUDI trust model

Do not confuse relying-party end-entity certificates with trusted-list trust anchors. The expected EUDI relying-party authentication chain is:

```text
LoTL / common trust infrastructure
  -> Trusted List or LoTE for Access Certificate Authorities
      -> Access CA trust anchor
          -> Relying Party Instance access certificate / RPAC / WRPAC
              -> OpenID4VP or ISO mdoc request signed by the Relying Party Instance
```

- A Relying Party Instance access certificate is normally carried in the presentation request with intermediates up to, but excluding, the trust anchor.
- Obtain the trust anchor used to validate that chain from the relevant Trusted List or LoTE.
- Do not assume that individual Relying Party end-entity certificates are directly listed as trust anchors, except in an explicitly modelled experimental or negative fixture.
- Classify Access CA, Registration Certificate Provider, Wallet Provider, PID Provider, and Attestation Provider anchors by role/list type before validation.
- Registration certificates and access certificates are distinct: access certificates authenticate the technical party or instance; registration certificates or registrar data describe registered attributes, intended uses, and policy or entitlement information.

For Relying Party / Verifier assessment, represent the chain explicitly:

```text
RPAC / WRPAC end-entity certificate
  -> optional intermediate CA certificates
      -> Access CA trust anchor from TL/LoTE
```

### Annex D and Annex E service certificate roles

Verified against the authentic ETSI TS 119 602 V1.1.1 (2025-11) PDF fetched on 2026-11-30: Table D.3 (page 49), Table E.3 (page 53), and clause 6.6.3 (pages 33-34). The relevant normative text is:

- Table D.3, Service digital identity: "The ServiceDigitalIdentity component shall contain one or more X.509 certificates that can be used to verify the signature or seal created by the provider of person identification data on the person identification data it provides, and for which the certified identity data include the name, and where applicable, the registration number of the person identification data provider, as specified in the TEName and TETradeName components respectively."
- Table E.3, Service digital identity: "The ServiceDigitalIdentity component shall contain one or more X.509 certificates that can be used to authenticate and validate the components of the wallet unit the wallet provider provides under the wallet solution identified through the ServiceName component, and for which the certified identity data includes the name, and where applicable, the registration number of the wallet provider, as specified in the TEName and TETradeName components respectively."
- Clause 6.6.3: "When using PKI public-key technology, this component shall contain at least: one X509Certificate element or an X509SKI element." The organizationName should match the TE name; the Inspector reports that as a separate identity-match finding.

Neither table prescribes a KeyUsage combination, a certificate-policy OID, a PKIX certification path, or whether a listed certificate is the direct signer. The table below records the Inspector's local policy. KeyUsage mappings are local policy, not additional normative requirements; absence of KeyUsage is reported as inconclusive rather than as proof of suitability. Certificate-name and registration-number matching remain separate conclusions.

**Extension consistency comes first (RFC 5280, not local policy).** Before any row below is applied, the certificate's own extensions are checked against RFC 5280 section 4.2.1.9 (restated in 4.2.1.3): if the BasicConstraints `cA` boolean is not asserted — `CA:FALSE` or no BasicConstraints extension at all — the `keyCertSign` bit MUST NOT be asserted. A certificate that breaks this rule is **incompatible** for both Annex D and Annex E, with role `inconsistent_extensions` and the rule in `violatedRule`, even when it also asserts `digitalSignature` or `nonRepudiation`: a direct-signing bit never hides the contradiction. A malformed BasicConstraints or KeyUsage extension is likewise incompatible and is reported as present-but-malformed, never as absent. When several certificates are published for one service, every incompatible member remains in the structured observations and the service message names each failing certificate, so a valid sibling cannot hide it. `CA:TRUE` with `digitalSignature` and `keyCertSign` is consistent and is evaluated by the table (direct role, compatible).

The parity fixtures are the public certificates `test/fixtures/test-service-{direct,nonrepudiation}-keycertsign-{not-ca,no-bc}.pem`, `test-service-direct-keycertsign-ca.pem`, `test-service-malformed-keyusage.pem` and `test-service-malformed-basicconstraints.pem`. They are copied from the Publisher's equivalent preflight repair; the two tools are expected to reach the same per-certificate outcome for each of them, but neither tool's result substitutes for the other's independent verification. The contract is documented here and in both repositories' fixtures, not shared through an imported module or a new service.

| Profile | Certificate role | Supported usage/constraints | Source clause | Observable evidence | Unknowns | Basis |
| --- | --- | --- | --- | --- | --- | --- |
| Both (Annex D/E) | Intrinsic extension consistency | `keyCertSign` requires `BasicConstraints CA=true`; malformed KeyUsage or BasicConstraints is incompatible | RFC 5280 4.2.1.9, 4.2.1.3 | `KeyUsage`, `BasicConstraints`, extension presence/malformation | None for the consistency conclusion | Normative PKI rule, checked before any role |
| PID (Annex D) | Direct PID signature/seal certificate | KeyUsage includes `digitalSignature` or `nonRepudiation` (contentCommitment) | Table D.3; clause 6.6.3 | Parsed X.509 in `ServiceDigitalIdentity`, KeyUsage, subject, issuer, serial | Private-key possession, actual use, signature verification, authority | Normative role text; local KeyUsage mapping |
| PID (Annex D) | Issuing CA / possible certification path | `keyCertSign` with `BasicConstraints CA=true` is a possible certification path. With no direct signing certificate, the profile service finding is `inconclusive` (not pass, not fail) because the artifact cannot establish that this CA issues the PID signing certificates. A CA flag without `keyCertSign`, or incompatible usage, fails. | Table D.3; clause 6.6.3 | `BasicConstraints CA=true`, `keyCertSign`, absence of a listed signing certificate or signature evidence | Whether this CA issued the PID signing certificate; the path; revocation | Local policy; Table D.3 says certificates "can be used to verify" but does not resolve direct signer versus certification path |
| PID (Annex D) | KeyUsage absent | No positive role evidence; profile service finding is `inconclusive` | Table D.3 | `keyUsagePresent=false` | Intended use and role | Local policy; RFC 5280 absence imposes no restriction but does not prove this profile role |
| Wallet (Annex E) | Direct component authentication/validation certificate | KeyUsage includes `digitalSignature` or `nonRepudiation` | Table E.3; clause 6.6.3 | Parsed X.509 in `ServiceDigitalIdentity`, KeyUsage | Which component, private-key possession, actual use | Normative "authenticate and validate" role; local KeyUsage mapping |
| Wallet (Annex E) | Issuing CA validating component certificates | `keyCertSign` and `BasicConstraints CA=true`. A CA flag without `keyCertSign` is not accepted. | Table E.3; clause 6.6.3 | `BasicConstraints CA=true`, `keyCertSign` | Which component certificates, path, revocation | Local policy; Annex E says "authenticate and validate", not only direct signing |
| Wallet (Annex E) | KeyUsage absent | No positive role evidence; profile service finding is `inconclusive` | Table E.3 | `keyUsagePresent=false` | Intended use and role | Local policy |
| Wallet (Annex E) | Incompatible usage | KeyUsage present but contains none of `digitalSignature`, `nonRepudiation`, or `keyCertSign` | Table E.3 | KeyUsage bits | None for the role conclusion | Local policy derived from the role text |

Annex F/G/H/I behaviour is unchanged: WRPAC/WRPRC service certificates remain issuing-CA certificates, the Pub-EAA rule remains attestation-signature or issuing-CA, and the Registrar rule remains direct signing. No certificate-role result asserts list-signing validity, PKIX trust, revocation, approved-wallet status, signer authorisation, or private-key possession.

### Findings and evidence

Every finding includes a stable check ID, category, status, severity, message, evidence when available, and artifact applicability where relevant. The JSON report is the primary integration surface; Markdown renders the same assessment data and must not add Markdown-only findings.

Use these distinct statuses: `pass`, `fail`, `warn`, `not_applicable`, `not_checked`, `unsupported`, and `inconclusive`.

Signature and certificate findings report presence, parseability, subject, issuer, serial, validity period, SHA-256 fingerprint when available, whether cryptographic verification was attempted, and its result or reason it was not checked. An embedded signing certificate is not inherently trusted unless the implemented trust model validates it against an explicit anchor or trust list.

When a standard or profile is ambiguous, report that ambiguity rather than inventing normative behaviour. If a check is unimplemented, report `not_checked`; if outside the artifact type, report `not_applicable`; and if blocked by unsupported library behaviour, report the precise limitation.

## Implementation notes

- Keep fetched network activity bounded: respect configured timeout and concurrency; capture HTTP status, final URL, content type, byte length, hash, and error details; and do not make hidden secondary calls other than documented schema/signature dependencies.
- Preserve sufficient original evidence to explain each finding. Report-schema stability is required; round-tripping is not.
- The OpenAPI document is source, not generated decoration, and must stay aligned with implementation and tests when API functionality changes.
