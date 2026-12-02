# EUDI Trust Inspector

## Intro

EUDI Trust Inspector is a deterministic CLI, API, and browser UI for assessing EUDI and WE BUILD trusted-list inputs, including JSON, enveloping compact JWS, and ETSI TS 119 612 XML Lists of Trusted Lists. It helps operators distinguish parsed facts, implemented technical checks, evidence limits, and unsupported claims without presenting itself as a legal conformance authority.

## Technical specs

TypeScript on Node.js with Fastify for the HTTP adapter. The assessment core is reused by the CLI and API; OpenAPI 3.1 is authored in YAML and served as YAML or derived JSON. XML, JSON LoTE/LoTL, JAdES, certificate-chain, and fixture-readiness checks remain explicit assessment domains. The browser UI and API documentation follow [DESIGN.md](DESIGN.md), the Credimi Extras design specification vendored from [`ForkbombEu/credimi-extras-template`](https://github.com/ForkbombEu/credimi-extras-template); `brand/` holds the self-hosted stylesheet, Inter and Source Code Pro fonts, and logos (see [SPECS.md](SPECS.md#design-assets)).

## HOW to run

```sh
npm ci
npm test
npm run build
npm run api
```

The API listens on `http://127.0.0.1:3000` by default. Use `npm run dev:api` for source-mode development. Copy `.env-example` to `.env` to set `HOST`, `PORT`, `PUBLIC_BASE_URL`, CORS, and audit defaults.

### Docker and Coolify

```sh
docker build --build-arg BUILD_REVISION="$(git rev-parse HEAD)" -t eudi-trust-inspector .
docker run --rm -p 3000:3000 eudi-trust-inspector
```

The image embeds the `BUILD_REVISION` build argument in `dist/build-revision.json`; `/health`, `/healthz`, reports, and exports expose it as the deployed revision with `revisionSource: embedded_build`. An empty build argument leaves the revision unavailable (`revision: null`, `revisionSource: unavailable`) instead of guessing, while a non-hexadecimal argument fails the image build rather than embedding an unverifiable value. A source-mode or locally compiled run can set the allow-listed `BUILD_REVISION` environment variable instead (see `.env-example`); an invalid runtime value is reported as unavailable. No git command or `.git` directory is read at runtime. A source checkout revision is reported only when explicitly configured and is never conflated with a deployed build identity.

On Coolify, create an application from this repository with the **Dockerfile** build pack and set **Ports Exposes** to `3000`. Coolify picks up the image health check on `/healthz`. Set the variables from `.env-example` in the application's environment; `PUBLIC_BASE_URL` (for example `https://inspector.example.org`) is optional, since the OpenAPI server URL otherwise follows the proxy's `Host` and `X-Forwarded-Proto` headers.

## Quick GUI guide

Every page opens with the Credimi Extras strip and a topbar linking Home, API docs (`/docs`), the raw OpenAPI document, and the repository, and closes with a footer whose note states that results are technical evidence only, not a legal conformance or production trust decision. The homepage's indigo hero names the task; below it, **Run an audit** lists in five points what the tool assesses and tests (input formats, pinned ETSI schemas and TS 119 602 profiles, signatures and signer trust, service certificates, LoTL pointers and reported evidence), then offers two tabs, **LoTL** and **TrustedList XML/JSON** (mouse or arrow keys). **Advanced options** sets the timeout, strict mode, JSON LoTE checks and, for LoTL audits, pointer fetching and concurrency. **Run audit** sends the request; a failure appears in a dismissible alert in the bottom-right corner.

After an audit, **Assessment result** shows a **Findings** total plus one filter card for each present status (Failed, Warning, Passed, Not applicable, Not checked, Inconclusive, Unsupported) and an **Unresolved** aggregate that excludes Not applicable, a **Report provenance** strip naming the software version, deployed build revision with its source, assessment time and the pinned standard schema provenance, and three tabs: **Findings** lists each assessed list as a row with its title, a one-line description, and pills counting each present status; clicking a card or pill filters the findings to that status and expands the groups that contain matching checks, including groups that were collapsed. **Show checks** at the end of a row opens its table (a single TrustedList opens directly); non-final and not-applicable rows explain what the rule tests, why the result occurred, whose action or evidence is needed, the standard, policy or coverage source, whether the rule is implemented, and show the recorded evidence. Click the table's **Status** header to sort failures first, then passes first, then back to the original order. **JSON** shows a bounded preview, prepared when the tab is opened and syntax-highlighted for small results; **Download JSON** exports the exact complete report and the copy button copies that same complete text. **Markdown** shows the LoTL report with an explicit preview label when large. Expanding a group builds one page of 100 rows and **Show more checks** extends it, so large lists stay responsive.

### LoTL

Provide a JSON, enveloping compact JWS, or ETSI TS 119 612 XML LoTL URL, or upload a local XML, JSON, or JWS file. The **LoTL assessment** group assesses the root's own schema, structure, and signature evidence independently of child results and counters. XML child-list locations are read only from `PointersToOtherTSL/OtherTSLPointer/TSLLocation`; `DistributionPoints` describe publication locations for the current list and are not traversed as child lists. The result groups findings by fetched TrustedList and shows Failed, Warning, Passed, Not applicable, Not checked, Inconclusive and Unsupported as separate statuses. The Unresolved total is Not checked + Inconclusive + Unsupported + unrecognised statuses; it excludes Not applicable, Passed, Failed and Warning, and counts check records rather than independent defects.

WE BUILD generic pointers do not declare QEAA status. Exact current-service `Svctype/EAA` and `Svctype/EAA/Q` values produce separate observed EAA and QEAA roles only when fetched XML evidence is available. A mixed list contributes one pointer count to each observed role, regardless of how many matching services it contains. Each child's `we_build.pointer.observed_roles` finding records the declared role, observed roles and exact current-service types: it passes when observations exist and agree, warns on a declared/observed mismatch or when a fetched list shows no EUDI role, and stays `not_checked` when the target was not fetched, failed or is not a recognized TS 119 612 TL. Declared `roleCounts` and `observedRoleCounts` are reported separately. Pointer identity, qualifier-set and pointer-certificate counts, and fixture-readiness candidate anchors, come from the same parsed pointer evidence for JSON and XML LoTLs, so equivalent lists report the same values in either binding. A parseable pointer certificate is only a candidate anchor; it never establishes signer trust. A JSON LoTL must declare a list-of-lists `LoTEType` and a non-empty pointer array; a pointer row without a usable `LoTELocation` rejects the request with its one-based row number instead of producing a partial audit.

### TrustedList XML/JSON

Provide a TrustedList URL, upload XML/JSON/JWS, or paste content. The UI renders findings, a bounded JSON preview with an exact complete download or copy, and available Markdown. An XML LoTE passes the `xml_lote.structure.xml_binding` check only with the ETSI TS 119 602 `ListOfTrustedEntities` root in the `http://uri.etsi.org/019602/v1#` namespace; any other root, including `TrustedEntitiesList`, fails it, while entity and service diagnostics are still extracted. A `mailto:` URI must carry one e-mail address: a bare `mailto:` fails `ts119602.syntax.uri` (`uri.mailto_address`), because clauses 6.3.5.2 and 6.5.3.2 require an e-mail address even though the RFC 2368 grammar admits an empty one; the interpretation is recorded as `ts119602-v1.1.1-mailto-address` in `src/standards/ts119602Interpretations.ts`. TS 119 602 findings identify blank, incorrectly nested, or forbidden-control-character scheme-operator, scheme, entity, and current/historical service names, and warn when distinct entities share their first information URI; the URI warning is an interoperability observation, not a schema or trust failure. The regression matrix for the reported IDunion defect set is in [docs/ts119602-idunion-regression-matrix.md](docs/ts119602-idunion-regression-matrix.md); the bounded live recheck is `npm run ts119602-idunion-recheck`.

For signed LoTL/LoTE inputs, the embedded `ds:KeyInfo` signing certificate is compared with every applicable `ServiceDigitalIdentity` certificate. The exact-certificate check passes when any candidate matches; certificate ordering does not affect the result.

TS 119 602 base validation and application-profile assessment are separate. `ts119602.profile.dispatch` passes only when the exact embedded `LoTEType` selects an Annex D–I profile; a well-formed custom or unregistered type is reported `unsupported` with `applicationProfileConformance: not_established` and no Annex D–I violation. An absent type is `not_applicable` in implicit scheme information and a critical failure in explicit scheme information (Table 1); an invalid type URI, an embedded/declared conflict, or a caller-declared D–I profile that the embedded type does not select remains a critical failure. There is no WE BUILD-specific allowlist, and a generic pointer never implies QEAA, PID or Wallet.

TS 119 602 Annex D and Annex E service certificates use separate role rules documented in [STANDARDS.md](STANDARDS.md#annex-d-and-annex-e-service-certificate-roles). PID requires direct signing usage (`digitalSignature` or `nonRepudiation`); a `keyCertSign`-only issuing CA is reported as bounded `inconclusive` evidence for a possible certification path, not as a pass or a failure, and a listed direct signing certificate still passes the PID service. Wallet accepts either direct component authentication or an issuing CA with `keyCertSign` and `BasicConstraints CA=true`. Before either role is chosen, the certificate extensions must be internally consistent under RFC 5280 section 4.2.1.9: `keyCertSign` with `CA:FALSE` or no BasicConstraints is rejected as `inconsistent_extensions` even when `digitalSignature` or `nonRepudiation` is also set, and a malformed KeyUsage or BasicConstraints is reported as malformed rather than absent. Every invalid certificate in a multi-certificate service remains visible. Missing KeyUsage makes the service finding `inconclusive`, and the service message names the certificate and constraint. These role results do not assert list-signing validity, PKIX trust, revocation, approved-wallet status, signer authorisation, or private-key possession.

TS 119 612 current-status starting times are compared with list issuance using the introducing-publication distinction in [STANDARDS.md](STANDARDS.md#ts-119-612-current-status-starting-time-and-re-issuance-clause-555). Supply predecessor evidence through `--prior-lote` or the API `context.priorArtifacts`: an unchanged status carried into a successor passes, a newly introduced backdated status fails clause 5.5.5, and a single snapshot without a comparable predecessor reports `not_checked` with the missing input instead of a fabricated chronology verdict.

### APTITUDE PR #135 pilot profile (explicit opt-in)

The named profile `aptitude-pr135-1941b7f` is pinned to the open draft head `1941b7f7bae424ca99fb7365ab771ef8eff367f7` of [APTITUDE PR #135](https://github.com/APTITUDE-Consortium/wp2-trust-specifications/pull/135). It is never selected from an endpoint hostname, media type, familiar EU LoTEType or any other artifact property: the caller must pass the profile ID and the requested type, and supply scoped signer certificate material (DER certificates, not fingerprints) obtained from the fixed OJA publication. The OJA is unsigned and not independently authenticated; accepting its locations and certificate sets is an explicit pilot bootstrap assumption, not a trust conclusion.

Under this profile, a compact JWS LoTE must use canonical Base64url with an attached encoded payload, no duplicate JSON members, `alg=ES256`, an integer protected `iat`, and a protected `x5t#S256`; `x5c`, `kid`, `x5u`, `jku` and unsupported critical headers are rejected. The verifier resolves exactly one scoped certificate by exact DER SHA-256, checks signer validity at assessment time (`iat` remains claimed only), verifies ES256 over the original `protected.payload` bytes, and only then validates the private `LoTE` claim and the seven-type pilot matrix from the pinned topic/OpenAPI. LoTE pivots are disabled. The pilot result is reported in the separate `aptitudeProfile` JSON block and Markdown section; it never replaces or waives the strict ETSI TS 119 602/119 612 findings for the same bytes, including the strict Annex self-pointer deviation. TS 119 605 V0.0.3 (2026-06) is recorded as a draft reference; clause-level 605 coverage remains unverified.

The pilot trust context is reported as independent axes in the separate `aptitudeTrustContext` JSON block and Markdown section: signature integrity, signer authorisation under the supplied bootstrap evidence, pointer consistency, runtime acceptance, service eligibility and institutional authority. A direct artifact and each index child get their own assessment. The OJA publication is always reported as not independently authenticated, even when a configured certificate matches a valid list signature; the signer axis can pass only under the explicit pilot bootstrap assumption. An index child signer is authorised only through an authenticated parent pointer or an explicit caller policy. `PROCESS_PASSED`, caller-supplied certificate-path evidence, credential validity and pilot/institutional authority stay separate fields, and a successful signature or PROCESS result never becomes an institutional qualification.

QEAA dispatch follows the source shape: the APTITUDE route selects an XML LOTL/TL pointer by the requested emulated territory **and** XML MIME qualifier, uses that pointer's scoped signer set, and refuses a JSON LoTE fallback. A WE BUILD mixed index is assessed from exact current-service `Svctype/EAA` versus `Svctype/EAA/Q` evidence; a generic EUgeneric declaration does not prove a QEAA role. LoTE pivots are disabled while LOTL archived pivots remain available for signer/location continuity; an archived pivot never substitutes for a runtime-current list. The pilot EAA type `http://aptitude-consortium.github.io/LoTEType/EAAProvidersList` is neither an EU registered provider-list type nor a QEAA route.

Pass local trust-context evidence with `--trust-context <json>` (CLI) or `context.aptitudeTrustContext` (API). The checked-in example is `test/fixtures/aptitude-trust-context.json`; it contains no production OJA endpoint, private key or certificate. Actor identity matching uses only exact subject-DN or public-key equality for the same actor role; a relying-party leaf is not silently matched to an access-CA provider or list operator, and multiple anchors are equivalent only when their roles, subjects and keys agree.

### ETSI TS 119 615 V1.4.1 consumption coverage

The Inspector publishes a separate `ts119615Coverage` result for the bounded TS 119 615 V1.4.1 procedures it actually consumes: LOTL/TL authentication, certificate-to-service matching, service type/status at the supplied evaluation time, QEAA determination and the 4.12 attestation-content gate. The result contains a machine-readable requirements ledger with clause/procedure IDs, real test pointers and one of `implemented`, `partial`, `missing_input` or `not_implemented`. The WE BUILD V1.3.1 contract is retained as a separate edition identity; it is never substituted for the ETSI edition.

Source-defined LOTL/TL Status and Sub-Status are preserved verbatim. Authentication and pilot runtime acceptance are separate axes: `EUTL_VERIFICATION_PASSED` plus `WARNING_EUTL_NEXTUPDATE_PASSED` can coexist with a pilot runtime refusal for an overdue current TL, and the refusal does not rewrite the authentication outcome. A list-only input reports the 4.12 attestation-content gate as not assessed and cannot yield a QEAA pass. A caller-supplied credential-validation assertion is labelled as supplied evidence, not Inspector-verified cryptography. The external credential-verifier input/output contract and the boundary fixture are documented in `src/standards/ts119615Coverage.ts` and `test/fixtures/ts119615-credential-boundary.json`.

Supply the optional evidence with `--ts119615-evidence <json>` (CLI) or `context.ts119615` (API).

### Aptitude runtime freshness and rollback evidence

A one-shot Inspector audit does not become a trust cache. The optional `aptitudeRuntime` result evaluates a caller-supplied transition trace deterministically: evaluation time, last successful retrieval, prior accepted list identity/profile/type/territory, accepted sequence and signed-content digest, candidate artifact/hash, refresh outcome and state-commit outcome. The Inspector keeps no accepted state across requests. A required refresh is due when no cache exists, 24 hours have elapsed or the accepted list's NextUpdate is reached, whichever comes first; exact-equality boundaries are tested. Runtime use is refused after a failed required refresh, for an overdue or not-yet-valid current list, for a lower sequence, for the same sequence with different signed content, and when persistence did not succeed. A LoTE digest is the SHA-256 of the exact JWS payload octets, so a re-signature with an identical payload is not a conflict. An XML digest is taken only from a validated reference with the supported enveloped + exclusive-c14n transforms; otherwise the result reports an explicit unsupported limitation instead of inventing a comparable digest.

Archived LOTL pivots stay outside current freshness/high-water checks and never substitute for a current operational list. Removal/withdrawal is separate from authenticated historical evidence. The draft's `LOTE_PROFILE_VIOLATION` versus `LOTE_NOT_YET_VALID` precedence ambiguity is recorded in `ambiguities` with the underlying future-issue cause preserved. Supply local evidence with `--runtime-evidence <json>` (CLI) or `context.runtime` (API); the checked-in example is `test/fixtures/aptitude-runtime-evidence.json`. The optional persistence seam is documented in `src/profiles/aptitudeRuntime.ts` (`RuntimeStateStore`); any store is caller-owned and must provide atomic compare-and-commit semantics.


The GUI exposes the same selection and signer-material input under **Advanced options → Named profile**. The CLI accepts `--profile`, `--lote-type` and `--signer-material <json>`; the API accepts the same `profile` object on the audit and artifact request bodies.

## WP4 IDunion technical report

The reproducible WP4 report is [docs/wp4-idunion-technical-report.md](docs/wp4-idunion-technical-report.md), with the schema-versioned machine-readable index in [docs/wp4-idunion-evidence-index.json](docs/wp4-idunion-evidence-index.json). The report separates cryptographic verification, structure/schema/profile validation, attributed DSS parsing and trust/authorisation. Every fresh status and count is tied to a saved result, a raw artifact and its SHA-256. It records the fresh IDunion service counts next to the historical observations, the ordinary Credimi PID and Wallet publisher results, and the Annex D-G JSON migration boundary. The deployed `trust-inspector.credimi.io` revision is written as unknown, DSS 6.5.1 is attributed only to the earlier supplied report, and parser or signature success is never presented as complete conformance or authorised trust.

One bounded command collects the five IDunion lists and both ordinary Credimi publisher artifacts, records build and pinned-standard provenance, writes the ignored evidence manifest, and regenerates the committed report and index:

```sh
npm run ts119602-idunion-recheck
```

To regenerate offline from a saved evidence directory:

```sh
npm run wp4-report -- --evidence artifacts/reference-smoke/ts119602-idunion/<timestamp>
```

Raw XML/JAdES bytes, headers and per-artifact results stay under ignored `artifacts/`; only the report and evidence index are committed. `docs/` holds durable reviewed documentation, while `artifacts/handoffs/` is reserved for session handoffs, so the report lives in `docs/`. Locally modified fixtures are labelled as controls and are never presented as IDunion artifacts.

## CLI Examples

| Function                     | Example                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Audit local LoTL             | `node dist/cli.js --input ./list_of_trusted_lists.json --out-dir ./audit-output --concurrency 4 --timeout-ms 15000`                 |
| Audit ETSI XML LoTL          | `node dist/cli.js --input ./eu-lotl.xml --out-dir ./audit-output --concurrency 4 --timeout-ms 15000`                                |
| Audit compact JWS LoTL       | `node dist/cli.js --input ./lotl.jws --out-dir ./audit-output --concurrency 4 --timeout-ms 15000`                                  |
| Audit a URL                  | `node dist/cli.js --input https://webuild-consortium.github.io/wp4-trust-group/list_of_trusted_lists.json --out-dir ./audit-output` |
| Use a named reference source | `node dist/cli.js --reference-source we-build-lotl-json --out-dir ./audit-output`                                                   |
| Assess an explicit Aptitude pilot LoTE | `node dist/cli.js --input ./lote.jwt --profile aptitude-pr135-1941b7f --lote-type http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList --signer-material ./signers.json --out-dir ./audit-output` |
| Supply local pilot trust-context evidence | `node dist/cli.js --input ./lote.jwt --profile aptitude-pr135-1941b7f --lote-type http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList --signer-material ./signers.json --trust-context ./test/fixtures/aptitude-trust-context.json --out-dir ./audit-output` |
| Supply TS 119 615 consumption evidence | `node dist/cli.js --input ./lote.jwt --profile aptitude-pr135-1941b7f --lote-type http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList --signer-material ./signers.json --ts119615-evidence ./test/fixtures/ts119615-credential-boundary.json --out-dir ./audit-output` |
| Supply Aptitude runtime evidence | `node dist/cli.js --input ./lote.jwt --profile aptitude-pr135-1941b7f --lote-type http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList --signer-material ./signers.json --runtime-evidence ./test/fixtures/aptitude-runtime-evidence.json --out-dir ./audit-output` |

## API Examples

| Function                 | Example                                                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health                   | `curl http://127.0.0.1:3000/healthz` (`/health` is an alias)                                                                                                                                                     |
| Audit a LoTL URL         | `curl -X POST http://127.0.0.1:3000/api/v1/audit/url -H 'content-type: application/json' -d '{"url":"https://webuild-consortium.github.io/wp4-trust-group/list_of_trusted_lists.json"}'` |
| Audit ETSI XML LoTL URL  | `curl -X POST http://127.0.0.1:3000/api/v1/audit/url -H 'content-type: application/json' -d '{"url":"https://ec.europa.eu/tools/lotl/eu-lotl.xml","options":{"fetch":false}}'`        |
| Assess a TrustedList URL | `curl -X POST http://127.0.0.1:3000/api/v1/artifact/assess-url -H 'content-type: application/json' -d '{"url":"https://example.org/trusted-list.xml"}'`                                  |
| Parse a LoTL             | `curl -X POST http://127.0.0.1:3000/api/v1/lotl/parse -H 'content-type: application/json' -d '{"lotl":{"LoTE":{"ListAndSchemeInformation":{"LoTEType":"http://uri.etsi.org/19602/LoTLType/EUListOfTrustedLists","PointersToOtherLoTE":[{"LoTELocation":"https://example.test/tl.xml"}]}}}}'` |
| Assess an explicit Aptitude pilot LoTE | `curl -X POST http://127.0.0.1:3000/api/audit/artifact -H 'content-type: application/json' -d '{"content":"<compact-jwt>","contentType":"application/jwt","profile":{"id":"aptitude-pr135-1941b7f","requestedLoteType":"http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList","signerMaterial":{"profileId":"aptitude-pr135-1941b7f","requestedLoteType":"http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList","source":"https://oja.example/publications/pid-providers","origin":"local OJA capture","independentlyAuthenticated":false,"certificates":["<base64 DER>"]}}}'` |
| Supply local pilot trust-context evidence | `curl -X POST http://127.0.0.1:3000/api/audit/artifact -H 'content-type: application/json' -d '{"content":"<compact-jwt>","contentType":"application/jwt","context":{"aptitudeTrustContext":<payload from test/fixtures/aptitude-trust-context.json>}}'` |
| Supply TS 119 615 consumption evidence | `curl -X POST http://127.0.0.1:3000/api/audit/artifact -H 'content-type: application/json' -d '{"content":"<trusted-list-xml>","contentType":"application/xml","context":{"ts119615":<payload from test/fixtures/ts119615-credential-boundary.json>}}'` |
| Supply Aptitude runtime evidence | `curl -X POST http://127.0.0.1:3000/api/audit/artifact -H 'content-type: application/json' -d '{"content":"<compact-jwt>","contentType":"application/jwt","profile":{"id":"aptitude-pr135-1941b7f","requestedLoteType":"http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList"},"context":{"runtime":<payload from test/fixtures/aptitude-runtime-evidence.json>}}'` |

For canonical TS 119 612 V2.4.1 TLs and LoTLs, the root must carry the unqualified `TSLTag="http://uri.etsi.org/19612/TSLTag"`; schema validation and the exact registered-value check are reported independently. Detached compact JWS LoTL input is rejected because its payload is unavailable.

Interactive documentation is at `/docs`; `/openapi.yaml` is the authoritative machine-readable document and `/openapi.json` is derived from it.
