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

### Named pilot profiles

Strict ETSI requirements, named pilot profiles, supplied evidence and unimplemented checks are separate results. The only named pilot profile currently implemented is `aptitude-pr135-1941b7f`, pinned to APTITUDE PR #135 head `1941b7f7bae424ca99fb7365ab771ef8eff367f7` (open draft). Selection is explicit; endpoint hostname, media type, MIME type and embedded `LoTEType` never select it.

A pilot result is reported beside, never in place of, the strict TS 119 602/119 612 findings for the same bytes. Its declared deviations include the absence of the Annex D-G/I self-pointer/archive arrangement, disabled LoTE pivots, `application/jwt` carriage, a custom EAA provider type, fixed OJA-supplied signer sets, and an unsigned, not independently authenticated OJA bootstrap assumption. A pilot match does not establish full Annex conformance, certificate-path validity, qualification or institutional EU authority.

The pilot trust context is not a single pass/fail. Signature integrity, signer authorisation, pointer consistency, runtime acceptance, service eligibility and institutional authority are separate axes. The OJA publication is explicitly unsigned and not independently authenticated: a matching configured certificate or a valid list signature does not change that label, and an HTTPS fetch is not treated as an authenticated Commission or Member State root. Changed OJA data is not accepted silently: the Inspector hashes a supplied OJA capture against the caller's pinned `publicationSha256` (`aptitude.trust.oja.publication`), and a mismatch fails signer authorisation for OJA-bootstrap signer sets, as does a signer set recorded as taken from a different OJA publication. A matching hash detects change only; it does not authenticate OJA. An index-child signer is trusted only through an authenticated parent pointer or an explicit caller policy; an internally consistent child under an untrusted parent is not trusted delegation. When the Inspector audits the index itself and fetches the child through it, the parent source, the parent's signature result (JAdES or XMLDSig, as verified by the Inspector) and signer, and whether the child was fetched from the pointer location without a redirect come from that audit; caller claims about them are replaced, and only the caller's delegated parent signer set and scope are kept.

The APTITUDE QEAA route selects an XML LOTL/TL pointer by the requested emulated territory and XML MIME qualifier and refuses a QEAA JSON LoTE fallback. A WE BUILD mixed index is not QEAA merely because it declares EUgeneric; exact current-service `http://uri.etsi.org/TrstSvc/Svctype/EAA` and `http://uri.etsi.org/TrstSvc/Svctype/EAA/Q` evidence is required, and EAA is not EAA/Q. LoTE pivots are disabled under the pilot, but LOTL archived pivots remain available for signer/location continuity and never substitute for a runtime-current list. The pilot EAA LoTEType `http://aptitude-consortium.github.io/LoTEType/EAAProvidersList` is not an EU registered provider-list type. The trust context reports it as a non-qualified route (`aptitude.trust.route.eaa_type`), and EAA/Q service evidence supplied under it fails service eligibility. With `qeaaRoute` evidence the trust context also runs this QEAA dispatch (`routing.qeaa`), reading APTITUDE entries from the audited index pointers when none are supplied.

### Aptitude runtime evidence and rollback

The named pilot profile does not turn the Inspector into a persistent trust cache. Runtime acceptance is evaluated only from caller-supplied evidence and remains separate from list authentication, profile validation, service eligibility and state commit. The pure evaluator requires a refresh when no accepted cache exists, 24 hours have elapsed or the accepted list's NextUpdate is reached, whichever comes first; exact-equality boundaries are deliberate. A required refresh is attempted before the cached candidate is rejected. Runtime use is refused after a failed required refresh, for an overdue or not-yet-valid current list, for a lower sequence, for the same sequence with different signed content, and when the state commit did not succeed. Authentication output is preserved through every refusal.

A LoTE signed-content digest is the SHA-256 of the exact JWS payload octets; the compact token or pretty-printed JSON is not hashed, so a re-signature with an identical payload is not a conflict. An XML digest is read only from a cryptographically validated reference whose transforms are the supported enveloped-signature + exclusive-c14n sequence and whose DigestMethod is SHA-256; otherwise the result is `unsupported` with an explicit limitation rather than a substitute hash. For an audited XML artifact, "validated" means the Inspector's own xmlsec1 verification of that document passed (`signature.cryptographic_verification_result`); runtime evidence naming a different signed-content digest is refused as an artifact mismatch. For an audited artifact, rollback and high-water comparisons use the Inspector's own digest, never an unconfirmed caller-supplied one (`aptitude.runtime.signed_content_digest`). Accepted high-water state is persisted only after the checks succeed and before runtime success. `RuntimeStateStore` is the optional caller-owned seam and must implement atomic compare-and-commit; the Inspector itself keeps no cross-request accepted state.

Logical scope is profile/type/territory/requested type/logical list identity, not the fetch location, so an authenticated location update keeps rollback protection. Archived LOTL pivots stay outside current freshness and high-water checks and never substitute for an operational list. Removal/withdrawal and missing predecessor evidence do not establish historical entitlement. The pinned draft's `LOTE_PROFILE_VIOLATION` versus `LOTE_NOT_YET_VALID` choice for a future issue time is recorded as an ambiguity; the chosen primary sub-status and the preserved cause are both visible.

Runtime evidence describes one artifact. It is attached only to the result whose source, location or final URL equals `candidate.artifactLocation`, and runtime use is refused (`RUNTIME_EVIDENCE_ARTIFACT_MISMATCH`) when the candidate's `artifactSha256` or JWS payload digest differs from the audited bytes. It is never copied onto sibling or child lists.

### ETSI TS 119 615 V1.4.1 consumption coverage

The `ts119615Coverage` result is edition-pinned to ETSI TS 119 615 V1.4.1 (01.04.01, 2026-05). A separately selected WE BUILD V1.3.1 contract is retained as its own edition identity and is not substituted for the ETSI edition. The machine-readable ledger lists each bounded requirement with its clause/procedure identifier, evidence scope, real test pointers and a dynamic `implemented`, `partial`, `missing_input` or `not_implemented` status. This is a bounded consumption assessment, not a complete TS 119 615 implementation or certification.

The ledger's clause and PRO numbers were checked against the published V1.4.1 PDF (`TS119615_STANDARD.url`): 4.1 authenticates the LOTL, 4.2 an EUMS trusted list, 4.3 obtains the listed services matching a certificate at a Date-time (direct identity or certification path, current information or the applicable Service history instance), and 4.12 determines a QEAA by setting the service type to EAA/Q, requiring `urn:etsi:esi:eaa:eu:qualified` in the EAA content and running the 4.6 qualification procedure. Under 4.1 an overdue LOTL fails authentication (`LOTL_NEXTUPDATE_PASSED`, PRO-4.1.4-13), while under 4.2 an overdue TL only adds `WARNING_EUTL_NEXTUPDATE_PASSED` (PRO-4.2.4-10).

Caller-supplied TS 119 615 evidence names the artifact it describes in `target.source` and is attached only to that result. When a pilot profile is selected, every other result receives the list-only ledger, never another list's evidence.

The evaluator keeps the source-defined LOTL/TL Status and Sub-Status separate from pilot runtime acceptance. `EUTL_VERIFICATION_PASSED` and `WARNING_EUTL_NEXTUPDATE_PASSED` may coexist with a pilot runtime refusal for an overdue current TL; the authentication outcome is not rewritten to make the combined result red. Certificate-to-service matching keeps a direct identity match separate from an issuing-CA path; CA anchor rules are not imposed on a direct list signer or non-CA identity. Service type/status is evaluated at the caller-supplied evaluation time. Only the exact `http://uri.etsi.org/TrstSvc/Svctype/EAA/Q` service type supports a QEAA determination; `EAA`, a generic declaration, a filename or a valid generic certificate path does not. A current `notified` status keeps the service eligible but is not Qualified: PRO-4.6.4-09 qualifies only a `granted` status at the evaluation time (`service_status_not_granted`).

A technical Qualified result also needs caller-supplied source-authorisation evidence (`serviceAuthorisation.present: true`): explicit evidence that the source is not authorised fails the determination, and absent evidence leaves it `not_checked`. A match through an issuing-CA path counts only when that path is reported valid; an invalid path fails the match and an unreported one leaves it inconclusive. When more than one supplied service entry of the selected type matches, no single certificate-to-service match is asserted.

The 4.12 attestation-content gate requires attestation evidence. A list-only input reports it as not assessed and must not simulate an attestation. Caller-supplied credential signature/path assertions are labelled as supplied evidence, never as Inspector-verified cryptography. The external credential-verifier contract and boundary fixture are `src/standards/ts119615Coverage.ts` (`TS119615_EXTERNAL_CREDENTIAL_VERIFIER_CONTRACT`) and `test/fixtures/ts119615-credential-boundary.json`.

Actor identity matching compares only an exact textual subject DN or an exact public-key digest for the same actor role. A relying-party leaf, an access-CA provider and a list operator are distinct actors; where the pinned pilot text does not define a mapping, the selection is reported unresolved with the source gap. Multiple purported equivalent anchors require role, subject and key equality, not a shared SKI or a similar display name. The trust context applies both rules to caller-supplied `actorIdentity` and `anchors` evidence (`aptitude.trust.actor_identity`, `aptitude.trust.anchor_equivalence`). Caller-supplied certificate-path or credential-validity assertions are labelled as supplied evidence, never as Inspector-verified cryptography.

The APTITUDE profile references ETSI TS 119 605 V0.0.3 (2026-06) as work in progress. Only rules expressly stated in the pinned pilot text are implemented as pilot policy. The profile records the pilot's own clause mapping (adopted: 4.1, 4.1.1 with Annex C, 4.1.2, 4.2, 4.5; modified: 4.4.4, 4.6 through PRO-4.6.4-08/-13/-14 only, Annex C media type; omitted: pivots, the 4.3 list-of-lists process, past validation). The draft itself is not openly published, so that mapping is not independently verified. The seven-type URI matrix, including the corrected WRPRC `StatusDeterminationApproach` `http://uri.etsi.org/19602/WRPRCProvidersList/StatusDetn/EU` rather than the TS 119 602 `WRPRCrovidersList` typo, was compared with the pinned PR head `1941b7f` and matches it. The profile's rules are not imported into default ETSI behaviour.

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

### Base model versus application-profile dispatch

TS 119 602 base validation and application-profile assessment are distinct scopes. Clauses 4.7, 6.3.0 and 6.3.3 make `LoTEType` an optional base-model element that identifies a profile registered by that profile's owner; Table 1 requires it for explicit scheme information. The inspector selects an Annex D–I profile only from an exact registered `LoTEType` URI. The `ts119602.profile.dispatch` finding records that selection decision and does not replace the base schema, syntax, semantic and signature findings, which keep running independently.

| Observed type evidence | `ts119602.profile.dispatch` | Meaning |
| --- | --- | --- |
| Exact URI of Annex D, E, F, G, H or I | `pass` | That Annex profile's binding, scheme-information, entity, service and signature findings are applied. |
| Valid absolute custom or unregistered URI | `unsupported` / warning | The base model still applies, but no Annex D–I profile is selected and application-profile conformance is not established. This is not an Annex D–I violation and is not a claim that the custom profile is conformant. |
| Absent in implicit scheme information | `not_applicable` | `LoTEType` is optional there; no application profile is claimed. |
| Absent in explicit scheme information | `fail` / critical | Table 1 requires `LoTEType`; the missing mandatory type is a real base-model failure. |
| Present but not an absolute URI | `fail` / critical | Clause 6.3.3 requires a URI indicator. |
| Embedded and declared profile evidence conflict | `fail` / critical | No profile is selected from contradictory declarations. |
| A caller-declared Annex D–I profile that the embedded type does not select | `fail` / critical | An explicit profile requirement is not silently downgraded to a custom type. |

There is no WE BUILD-specific allowlist. The WE BUILD `EUListOfTrustedLists` type is a valid custom/unregistered application type for Annex D–I purposes: the artifact receives the base checks it supports, the dispatch finding stays non-conclusive, and no QEAA, PID or Wallet profile is inferred from a generic pointer or qualifier. A strict Annex assessment and a separately selected named pilot profile are never substituted for this decision; the pilot selection is explicit and its own module.

### Annex D and Annex E service certificate roles

Verified against the authentic ETSI TS 119 602 V1.1.1 (2025-11) PDF fetched on 2026-11-30: Table D.3 (page 49), Table E.3 (page 53), and clause 6.6.3 (pages 33-34). The relevant normative text is:

- Table D.3, Service digital identity: "The ServiceDigitalIdentity component shall contain one or more X.509 certificates that can be used to verify the signature or seal created by the provider of person identification data on the person identification data it provides, and for which the certified identity data include the name, and where applicable, the registration number of the person identification data provider, as specified in the TEName and TETradeName components respectively."
- Table E.3, Service digital identity: "The ServiceDigitalIdentity component shall contain one or more X.509 certificates that can be used to authenticate and validate the components of the wallet unit the wallet provider provides under the wallet solution identified through the ServiceName component, and for which the certified identity data includes the name, and where applicable, the registration number of the wallet provider, as specified in the TEName and TETradeName components respectively."
- Clause 6.6.3: "When using PKI public-key technology, this component shall contain at least: one X509Certificate element or an X509SKI element." The organizationName should match the TE name; the Inspector reports that as a separate identity-match finding.

Neither table prescribes a KeyUsage combination, a certificate-policy OID, a PKIX certification path, or whether a listed certificate is the direct signer. The table below records the Inspector's local policy. KeyUsage mappings are local policy, not additional normative requirements; absence of KeyUsage is reported as inconclusive rather than as proof of suitability. Certificate-name and registration-number matching remain separate conclusions.

**Extension consistency comes first (RFC 5280, not local policy).** Before any row below is applied, and before the generic Annex F–I certificate-role logic, the certificate's own extensions are checked against RFC 5280 section 4.2.1.9 (restated in 4.2.1.3): if the BasicConstraints `cA` boolean is not asserted — `CA:FALSE` or no BasicConstraints extension at all — the `keyCertSign` bit MUST NOT be asserted. A certificate that breaks this rule is **incompatible** for every selected service-certificate role, Annex D through I, with role `inconsistent_extensions` and the rule in `violatedRule`, even when it also asserts `digitalSignature` or `nonRepudiation`: a direct-signing bit never hides the contradiction. A malformed BasicConstraints or KeyUsage extension is likewise incompatible and is reported as present-but-malformed, never as absent. When several certificates are published for one service, every incompatible member remains in the structured observations and the service message names each failing certificate, so a valid sibling cannot hide it. `CA:TRUE` with `digitalSignature` and `keyCertSign` is consistent and is evaluated by the table (direct role, compatible).

The parity fixtures are the public certificates `test/fixtures/test-service-{direct,nonrepudiation}-keycertsign-{not-ca,no-bc}.pem`, `test-service-direct-keycertsign-ca.pem`, `test-service-malformed-keyusage.pem` and `test-service-malformed-basicconstraints.pem`; the focused suite exercises them through both the Annex D/E policies and the generic Annex F–I paths. They are copied from the Publisher's equivalent preflight repair; the two tools are expected to reach the same per-certificate outcome for each of them, but neither tool's result substitutes for the other's independent verification. The contract is documented here and in both repositories' fixtures, not shared through an imported module or a new service.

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

### TS 119 612 current-status starting time and re-issuance (clause 5.5.5)

Verified against the official ETSI TS 119 612 V2.4.1 (2025-08) PDF at `https://www.etsi.org/deliver/etsi_ts/119600_119699/119612/02.04.01_60/ts_119612v020401p.pdf` on 2026-12-02. Read clauses 5.3.14, 5.5.5, 5.5.10, 5.6.5 and Annex G.3 together:

- Clause 5.5.5 defines `StatusStartingTime` as "the date and time on which the current approval status became effective". Its prohibition is specific: the date "associated to the new current status" "shall not be set before the date of (re)issuance of the trusted list", because a retroactive status change would alter previous validations.
- Clause 5.3.14 requires `ListIssueDateTime` and explicitly refers re-issuance/status-update consistency to clause 5.5.5.
- Annex G.3 requires a status change to re-issue the TL, move the previous current status into `ServiceHistory`, and retain every historical status. Clauses 5.5.10 and 5.6.5 keep those previous statuses with their own effective dates.
- An unchanged status carried into a later publication therefore keeps its original effective date. That date legitimately predates the later `ListIssueDateTime`; clause 5.5.5's prohibition is not engaged because the later publication did not introduce a new current status.

The Inspector therefore applies this decision table to a current `StatusStartingTime` that predates the assessed `ListIssueDateTime`:

| Evidence | Result |
| --- | --- |
| Effective date equals the current list issue date | `pass`; locally decidable that this snapshot does not assert a retroactive status change. |
| Comparable immediate-predecessor TL evidence shows the same status and effective date | `pass`; unchanged carried-over status. |
| No immediate predecessor, but the latest earlier supplied version shows the same status and effective date and this list's own `ServiceHistory` records no state effective at or after that date | `pass` (`predecessorRelation: earlier_predecessor`); a status that changed and returned in between would leave that later state in `ServiceHistory` (Annex G.3). Otherwise `inconclusive`. |
| Comparable immediate-predecessor evidence shows a different status, a changed effective date, or a newly appearing service | `fail`; the assessed publication introduces a new backdated current status. `historyCorroboratesChange` records whether this list's own `ServiceHistory` holds the predecessor's state (Annex G.3). |
| The list's own `ServiceHistory` contradicts that predecessor: it lacks the predecessor's status and effective date, or records earlier states for a service the predecessor lacks | `inconclusive`; the predecessor and the list disagree, so no introducing publication is invented. |
| No comparable predecessor evidence | `not_checked`; the finding names the missing prior TL input. It is not a pass or a failure. |
| Predecessor evidence is contradictory, or does not establish which publication introduced the status | `inconclusive`; no introducing publication is invented. |
| Malformed or absent date | `fail`; strict UTC syntax and presence remain locally decidable. |
| Effective date later than the list issue date | `inconclusive`; see the recorded ambiguity below. |

Interpretation limits:

- The standard does not explicitly resolve a scheduled future effective date for a "current" status. Clause 5.5.5 describes a status that "became effective", but the Inspector does not convert that wording into an invented prohibition on future dates; it reports the future date as `inconclusive` and records `futureEffectiveDate`.
- Signature-time consistency required by clause 5.5.5 is not evaluated by this finding; it remains `signingTimeConsistencyChecked: false`.
- Supplied prior artifacts may omit sequence numbers or may not be the immediate predecessor. The Inspector treats a consecutive `TSLSequenceNumber` as sufficient evidence. For the unchanged case it also accepts an earlier version, or the latest supplied predecessor when sequence numbers are absent, only when the list's own `ServiceHistory` excludes an intermediate state; otherwise the result stays `inconclusive`. This relies on Annex G.3 history retention, which a single list cannot prove.
- A supplied artifact is a predecessor only when it is an earlier version of the same list: the same `TSLType` and `SchemeTerritory`, and a shared `DistributionPoints` URI (or, when either side declares none, the same `SchemeOperatorName`). Several lists can share a type and territory, such as one operator's EAA and QEAA lists; a sibling list is never treated as the predecessor, so a prior artifact passed to every list of an index audit only affects the list it belongs to.
- The Aptitude PR #135 topic:291 pilot rule (`StatusStartingTime` must not precede the `ListIssueDateTime` of the LoTE that introduces the status) is supporting pilot evidence for the same new-versus-unchanged distinction. It is not independent proof that every prior chronology finding was false, and it is not applied as a global substitute for the ETSI analysis above. The pilot check applies it on its own terms: an earlier date in `LoTESequenceNumber` 1 fails, because that LoTE introduces every status; otherwise it passes only when the supplied pilot LoTE with the immediately preceding sequence lists the same service type and certificate with the same status and date, fails when that LoTE lacks the service or differs, is `not_checked` without an earlier pilot LoTE, and is `inconclusive` when the predecessor is missing, not earlier, unmatched by certificate or contradictory. Predecessor LoTEs are caller-supplied evidence and their signatures are not verified.

## Implementation notes

- Keep fetched network activity bounded: respect configured timeout and concurrency; capture HTTP status, final URL, content type, byte length, hash, and error details; and do not make hidden secondary calls other than documented schema/signature dependencies.
- Preserve sufficient original evidence to explain each finding. Report-schema stability is required; round-tripping is not.
- The OpenAPI document is source, not generated decoration, and must stay aligned with implementation and tests when API functionality changes.
