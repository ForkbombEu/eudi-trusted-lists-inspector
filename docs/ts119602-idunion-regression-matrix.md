# IDunion LoTE regression matrix

This matrix records the reported IDunion defect set, the implemented rule that
observes each defect, and the offline test that protects it. The 30 November
2026 snapshot reported PID 14, Wallet 25, WRPAC 12, WRPRC 4 and PubEAA 17
services, all originally `non_conformant` with valid original XML signatures.
Those counts are a historical observation, not a test expectation and not a
conformance result. The small synthetic fixtures and the five-entry IDunion
fixture deliberately assert defect mechanics rather than reproduce a live
snapshot.

The offline suite keeps four results separate:

- diagnostic extraction (`extracted`, `xml_lote.services.*`);
- XML Schema validity (`ts119602.binding.xml_schema`);
- signature and profile conformance (`signature.*`, `ts119602.profile.*`);
- the overall `ts119602` verdict and its explicit coverage limits.

| Defect | Profile / binding | Rule ID | Expected status | Evidence path | Test |
| --- | --- | --- | --- | --- | --- |
| Root local name changed to `TrustedEntitiesList` with the correct namespace | Any XML | `xml_lote.structure.xml_binding` | `fail` (`unsupported`); XSD `fail` | `evidence.observedRootLocalName`, `evidence.observedRootNamespace`; diagnostics still extracted | `ts119602IdunionRegression.test.ts` local-name test |
| Root keeps `ListOfTrustedEntities` but has no namespace | Any XML | `xml_lote.structure.xml_binding` | `fail` (`unsupported`); XSD `fail` | root evidence; diagnostics still extracted from prefixed children | namespace-only test |
| Real IDunion unqualified `TrustedEntitiesList` wrapper | Any XML | `xml_lote.structure.xml_binding`, `ts119602.service.name` | binding `fail`; service-name `fail`; XSD `fail` | `test/fixtures/ts119602-idunion-unqualified-root.xml`; service counts 5/4/3/2 | real-wrapper test |
| `LOTETag` missing or empty | Any XML | `ts119602.structure.lote_tag` | `fail` (`uri.non_empty`); schema failure for the missing attribute | root `@LOTETag` | LOTETag test |
| Nested operator name | Any XML | `ts119602.syntax.language` | `fail` (`multilingual.nested_element`) | `.../SchemeOperatorName[1]/Name[1]` | nested-names table, operator row |
| Nested scheme name | Any XML | `ts119602.syntax.language`, `ts119602.scheme.name` | both `fail` | `.../SchemeName[1]/Name[1]` | nested-names table, scheme row |
| Nested entity name | Any XML | `ts119602.syntax.language`, `ts119602.entity.names` | both `fail` | `.../TEName[1]/Name[1]` | nested-names table, entity row |
| Nested service name | Any XML | `ts119602.syntax.language`, `ts119602.service.name` | both `fail` (`nestedNameCount`) | `.../ServiceName[1]/Name[1]` | nested-names table, service row; existing IDunion fixture |
| Empty name (direct or nested) | Any XML | `ts119602.syntax.language`; scope-specific name checks | `fail` (non-empty and/or nested diagnostics) | name parent group | nested-empty and direct-empty tests |
| Empty required URI | Any XML | `ts119602.syntax.uri`; profile `scheme_information` | URI `fail` (`uri.non_empty`); profile `fail` | `.../SchemeInformationURI[1]/URI[1]` | empty-URI test |
| Scheme-only contact URI (`mailto:`) | Any XML | `ts119602.syntax.uri`, `ts119602.scheme.operator_address` | both `fail` (`uri.mailto_address`) | `.../SchemeOperatorAddress[1]/ElectronicAddress[1]/URI[1]` | empty-URI test |
| Empty `X509SubjectName` and `X509SKI` beside a parseable certificate, in separate `DigitalId` entries or as siblings in the IDunion serializer's single `DigitalId` | Any XML | `ts119602.service.digital_identity` | `fail`; certificate evidence remains `parsed: true` | service identity result | empty-identity tests (both layouts) |
| Empty `ServiceSupplyPoint` | Any XML | `ts119602.service.supply_points`, `ts119602.syntax.uri` | both `fail`; a populated absolute URI `pass` | `.../ServiceSupplyPoints[1]/ServiceSupplyPoint[1]` | supply-point test |
| Mandatory self-pointer missing | Annex D-G | `ts119602.profile.<profile>.scheme_information` | `fail` (`pointers.valid: false`); XML binding also `fail` because D-G is JSON-only | `pointers.observed: 0` | self-pointer test; D-G/I binding table |
| Self-pointer present | Annex D-G | `ts119602.profile.<profile>.scheme_information` | `pass`; `ts119602.scheme.pointers.structure` `pass` | pointer result | self-pointer test |
| Pointer present although Annex H omits it | Pub-EAA (Annex H) | `ts119602.profile.pub_eaa_providers.scheme_information` | `fail` (`expected: absent`); pointer structure `pass` | pointer result | Pub-EAA pointer-omission test |
| Structurally valid XML under a JSON-only profile | Annex D, E, F, G, I | `ts119602.profile.<profile>.binding` | `fail` (`scheme_explicit_xml` not permitted); XSD `pass`; scheme/entity/service families `pass` | binding evidence | D-G/I XML-profile table |
| Correct Pub-EAA Annex H XML with a properly re-signed signature | Annex H | `signature.*`, `ts119602.profile.pub_eaa_providers.*` | Baseline B, Annex H.4, cryptographic result and all profile families `pass` | `test/fixtures/ts119602-pub-eaa-signed.xml` | signed positive test |
| Signer country differs from the scheme territory while the signature verifies | Annex H | `signature.signer_subject.country`; profile `scheme_information` | country `fail`; cryptographic result `pass`; scheme information `fail` | `test/fixtures/ts119602-pub-eaa-signed-territory-de.xml` | signer-country test |
| Signed bytes modified without re-signing | Annex H | `signature.cryptographic_verification_result`; profile `signature` | both `fail`; `signature.present` `pass` | tampered copy of the signed fixture | tamper test |
| Diagnostic extraction must survive an early binding failure | Any XML | `xml_lote.services.trusted_entity_count`, `ts119602.service.name` | extraction and name diagnostics remain present | IDunion fixture | real-wrapper test; existing `xmlLoteMetadata.test.ts` mock-runner test |

## Notes and limits

- XML Schema success is not profile conformance. Annex D-G and I permit only the
  scheme-explicit JSON binding, so a structurally valid XML artifact still fails
  `ts119602.profile.<profile>.binding`.
- A valid cryptographic signature is not signer trust and not profile
  conformance. The signed controls report signer trust as `not_checked` unless
  an explicit trusted fingerprint set is supplied.
- The shared country-role information URI remains an interoperability warning
  (`ts119602.entity.first_information_uri_sharing`), not an invented uniqueness
  rule.
- The optional live recheck is `npm run ts119602-idunion-recheck`; it records
  raw bytes, headers, timestamps, hashes, provenance and local reports under
  ignored `artifacts/reference-smoke/ts119602-idunion/`, then regenerates the
  WP4 report in `docs/wp4-idunion-technical-report.md` and its evidence index.
  It never runs from `npm test`.
