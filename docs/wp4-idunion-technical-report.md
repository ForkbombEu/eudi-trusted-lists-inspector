# WE BUILD WP4 IDunion LoTE technical report

Generated: 2026-11-30T15:02:36.595Z
Observation: 20261130T150154Z (2026-11-30T15:01:54Z)
Evidence index schema: v1

## Scope and status

This report covers the five IDunion LoTE endpoints named by Trust Inspector issue #5 and the ordinary Credimi PID and Wallet publisher artifacts. It is generated offline from the saved evidence directory; the raw artifacts stay in the ignored collection directory and are identified here by path and SHA-256.

- The fresh observation is a new run with its own timestamps and hashes. It does not replace the earlier public records or the earlier attachment.
- Fresh IDunion conformance levels: PID: non_conformant; Wallet: non_conformant; WRPAC: non_conformant; WRPRC: non_conformant; PubEAA: non_conformant. Signature integrity and signer trust are reported separately.
- Pinned TS 119 602 XML Schema failures: PID, Wallet, WRPAC, WRPRC, PubEAA. Annex D-G permit only the scheme-explicit JSON binding; the Pub-EAA Annex H XML binding is permitted.
- No conclusion of complete conformance, approved-wallet status, or authorised trust is made. DSS was not run.

## Evidence provenance

- Tool: we-build-tl-audit 0.1.0
- Build revision: not available (unavailable)
- Assessment time: 2026-11-30T15:01:57.402Z
- Deployed trust-inspector.credimi.io revision: unknown. The deployed trust-inspector.credimi.io build was not identified. Its earlier /health response exposed only version 0.1.0, so no source revision is reported as a deployed identity.
- Reviewed Inspector source revision: 4302158a41762ada3f167191ad315f04cd59c677 (reviewed source revision cited by the task; not a deployed-build identity)
- Reviewed Publisher source revision: 54a1d914723715b699f3db00d575e6380fd494f4 (reviewed source revision cited by the task; not a deployed-build identity)
- Evidence manifest: `artifacts/reference-smoke/ts119602-idunion/20261130T150154Z/manifest.json`; SHA-256 `83240f49c7c741a18c86b514320fab13746c00d79ea354924d364a9511830950`
- ETSI TS 119 612 2.4.1 (etsi_ts_119_612); profiles: eudiRiTs119612, weBuildTs119612
  - XML schema `19612_xsd.xsd`; SHA-256 `0cb6ac0e96f9600934d216513f21e4cc5b41f8c8c28a8e42102a8135b24df3e1`; source https://forge.etsi.org/rep/esi/x19_612_trusted_lists v2.4.1 812fe781d37ead5b0ad562f2874ef5f67fc3a4dd
- ETSI TS 119 602 1.1.1 (etsi_ts_119_602); profiles: pid_providers, wallet_providers, wrpac_providers, wrprc_providers, pub_eaa_providers, registrars_and_registers
  - JSON schema `1960201_json_schema/1960201_json_schema.json`; SHA-256 `f16d60477359b936cefe0c74d5f1c598e3346daf84a6bad1846c712381ca36b4`; source https://forge.etsi.org/rep/esi/x19_60201_lists_of_trusted_entities v1.1.1 e84f427f0cde99513b574ef4b5a155ac4a38eab6
  - XML schema `1960201_xml_schema/1960201_xsd_schema.xsd`; SHA-256 `61def65d304ca5357d745f273c3db2efae8b00de8d857abbaba78725bf690d4e`; source https://forge.etsi.org/rep/esi/x19_60201_lists_of_trusted_entities v1.1.1 e84f427f0cde99513b574ef4b5a155ac4a38eab6

### Collected artifacts

| Artifact | Kind / profile | URL | Fetched | HTTP | Bytes | SHA-256 | Result |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| PID | idunion_lote / pid_providers | https://tl-api.dev.idunion.info/api/v1/xPnOSuTc/etsi/tl.xml | 2026-11-30T15:01:56Z | 200 | 43720 | cb0f4dc74265434d57427eb31811ad8507a89d497912c93ed19e628c93035f45 | PID/assessment/result.json |
| Wallet | idunion_lote / wallet_providers | https://tl-api.dev.idunion.info/api/v1/8djrdSZa/etsi/tl.xml | 2026-11-30T15:01:57Z | 200 | 85256 | 939a5eb35ddaf8646954e376129d614610160bc2055dc919d0e88cadd0109fce | Wallet/assessment/result.json |
| WRPAC | idunion_lote / wrpac_providers | https://tl-api.dev.idunion.info/api/v1/JZbSJAnT/etsi/tl.xml | 2026-11-30T15:01:57Z | 200 | 37831 | fe352b9a5827ec2831c35e41b80511c644f24bd532c003100724a01314819f63 | WRPAC/assessment/result.json |
| WRPRC | idunion_lote / wrprc_providers | https://tl-api.dev.idunion.info/api/v1/DblnEVuf/etsi/tl.xml | 2026-11-30T15:01:58Z | 200 | 17324 | bb442dff532dc6eddadfdf06b99adefbda3d29dea2c4a812239b732f0db617c5 | WRPRC/assessment/result.json |
| PubEAA | idunion_lote / pub_eaa_providers | https://tl-api.dev.idunion.info/api/v1/OsVKoh6j/etsi/tl.xml | 2026-11-30T15:01:58Z | 200 | 56542 | 43f9aa46c35933b59360fc4fcd8589e2c32fd129410e044ef8efddd74942184d | PubEAA/assessment/result.json |
| CredimiPID | credimi_publisher / pid_providers | https://lote.credimi.io/lists/eu_credimi_pid_trust_registry_infrastructur/latest/lote.jades | 2026-11-30T15:01:59Z | 200 | 7678 | 792b3e88c514d6bc42190881524684361874a35178d8767eda746df0c5e7ad11 | CredimiPID/assessment/result.json |
| CredimiWallet | credimi_publisher / wallet_providers | https://lote.credimi.io/lists/eu_credimi_wallet_trust_registry_infrastruc/latest/lote.jades | 2026-11-30T15:01:59Z | 200 | 10458 | 5be464d2e7310176cf4b6e2f79f9b0e29fec696d7f0807ac575708f3343fc57a | CredimiWallet/assessment/result.json |

The SHA-256 column is recomputed from the saved bytes and compared with the collection record. A mismatch or a missing file marks the artifact as missing rather than reusing the recorded value.

## Cryptographic verification

| Artifact | Signature present | Cryptographic result | Signer country | Signer trust | Profile signature |
| --- | --- | --- | --- | --- | --- |
| PID | pass | pass | fail | not_checked | not_checked |
| Wallet | pass | pass | fail | not_checked | not_checked |
| WRPAC | pass | pass | fail | not_checked | not_checked |
| WRPRC | pass | pass | fail | not_checked | not_checked |
| PubEAA | pass | pass | fail | not_checked | fail |

Signature integrity is reported separately from certificate-chain and signer trust. The fresh XML signature evidence records xmlsec1 1.2.39 and a self-signed signer certificate whose chain is not trusted; `signature.signer_trust` remains `not_checked` because no explicit trusted signer set was supplied. A valid signature therefore does not establish that the signer is authorised to publish the list.

### Ordinary Credimi publisher artifacts

| Artifact | JAdES cryptographic result | Signer trust | Conformance |
| --- | --- | --- | --- |
| CredimiPID | pass | not_checked | inconclusive |
| CredimiWallet | pass | not_checked | not_checked |

The JAdES signatures verify cryptographically, but signer trust is not established. The `/latest/` publisher URLs can change and are identified by the captured hash, not by a permanent version.

## Structure, schema and profile validation

| Artifact | Services | Blank / nested names | XML Schema | LOTETag | Profile binding | Self-pointer | Conformance |
| --- | ---: | --- | --- | --- | --- | --- | --- |
| PID | 14 | 14 / 14 invalid (14 blank, 0 nested) | fail | fail | fail | 0 observed | non_conformant |
| Wallet | 25 | 0 / 25 invalid (0 blank, 0 nested) | fail | fail | fail | 0 observed | non_conformant |
| WRPAC | 11 | 11 / 11 invalid (11 blank, 0 nested) | fail | fail | fail | 0 observed | non_conformant |
| WRPRC | 4 | 4 / 4 invalid (4 blank, 0 nested) | fail | fail | fail | 0 observed | non_conformant |
| PubEAA | 17 | 17 / 17 invalid (17 blank, 0 nested) | fail | fail | pass | 0 observed | non_conformant |

Fresh root-binding results: PID pass, Wallet pass, WRPAC pass, WRPRC pass, PubEAA pass. The unqualified-root defect reported by WP4 #165 is not reproduced where the binding rule passes.
Fresh ServiceName results: PID fail, Wallet pass, WRPAC fail, WRPRC fail, PubEAA fail. Fresh profile-binding results: PID fail, Wallet fail, WRPAC fail, WRPRC fail, PubEAA pass. Fresh LOTETag results: PID fail, Wallet fail, WRPAC fail, WRPRC fail, PubEAA fail.
The pinned schema failures and the Annex D-G binding failures are separate from signature integrity. The Pub-EAA Annex H XML binding is permitted, but the Pub-EAA entity and service findings can still fail.
WP4 #165's empty X509SubjectName/X509SKI and empty ServiceSupplyPoint defects are detected by ts119602.service.digital_identity and ts119602.service.supply_points respectively (both also fail the pinned XML Schema); the offline regression matrix covers them. Their fresh results are in the findings table; the earlier raw-element counts remain attributed historical observations, not fresh Inspector claims.

## DSS parsing (attributed only)

DSS was not executed by this report; `dssExecuted` is false. The earlier supplied analysis reported DSS 6.5.1 tests. This implementation did not run or rerun DSS, has no pinned DSS version command or parser output, and preserves the DSS conclusions only as attributed findings from that earlier report.

Attributed version: DSS 6.5.1. Attributed report: LoTE_WEBUILD_EN.docx (earlier supplied attachment; not available locally). No DSS version command, parser output, or signature log is available here, so those conclusions must not be read as this implementation's parser results.

## Trust and authorisation (not established)

No trusted signer certificate set or explicit trust anchor was supplied for the fresh observation. All service and list certificates are evidence, not trusted anchors. The report makes no finding of approved-wallet status, registrar authority, relying-party authorisation, or legal conformance.

The ETSI TS 119 612 EAA and QEAA roles stay distinct. A generic WE BUILD pointer does not declare QEAA, and this report does not infer one.

## Findings and required corrective actions

| Finding | Rule ID | Fresh status | Evidence | Corrective action | Limitation |
| --- | --- | --- | --- | --- | --- |
| PID: Empty or nested ServiceName values | ts119602.service.name | fail | PID/assessment/result.json#result.ts119602.checks[ts119602.service.name] | Emit direct-text ServiceName values, or omit the service consistently with the profile. | The rule detects blank and incorrectly nested ServiceName content. It does not judge whether the remaining name is accurate. |
| Wallet: Empty or nested ServiceName values | ts119602.service.name | pass | Wallet/assessment/result.json#result.ts119602.checks[ts119602.service.name] | Emit direct-text ServiceName values, or omit the service consistently with the profile. | The rule detects blank and incorrectly nested ServiceName content. It does not judge whether the remaining name is accurate. |
| WRPAC: Empty or nested ServiceName values | ts119602.service.name | fail | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.service.name] | Emit direct-text ServiceName values, or omit the service consistently with the profile. | The rule detects blank and incorrectly nested ServiceName content. It does not judge whether the remaining name is accurate. |
| WRPRC: Empty or nested ServiceName values | ts119602.service.name | fail | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.service.name] | Emit direct-text ServiceName values, or omit the service consistently with the profile. | The rule detects blank and incorrectly nested ServiceName content. It does not judge whether the remaining name is accurate. |
| PubEAA: Empty or nested ServiceName values | ts119602.service.name | fail | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.service.name] | Emit direct-text ServiceName values, or omit the service consistently with the profile. | The rule detects blank and incorrectly nested ServiceName content. It does not judge whether the remaining name is accurate. |
| PID: Shared first TEInformationURI | ts119602.entity.first_information_uri_sharing | warn | PID/assessment/result.json#result.ts119602.checks[ts119602.entity.first_information_uri_sharing] | Give each entity its own first information URI where the operator can do so. | The warning is an interoperability observation about a shared first TEInformationURI. It is not a normative uniqueness requirement. |
| Wallet: Shared first TEInformationURI | ts119602.entity.first_information_uri_sharing | warn | Wallet/assessment/result.json#result.ts119602.checks[ts119602.entity.first_information_uri_sharing] | Give each entity its own first information URI where the operator can do so. | The warning is an interoperability observation about a shared first TEInformationURI. It is not a normative uniqueness requirement. |
| WRPAC: Shared first TEInformationURI | ts119602.entity.first_information_uri_sharing | warn | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.entity.first_information_uri_sharing] | Give each entity its own first information URI where the operator can do so. | The warning is an interoperability observation about a shared first TEInformationURI. It is not a normative uniqueness requirement. |
| WRPRC: Shared first TEInformationURI | ts119602.entity.first_information_uri_sharing | warn | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.entity.first_information_uri_sharing] | Give each entity its own first information URI where the operator can do so. | The warning is an interoperability observation about a shared first TEInformationURI. It is not a normative uniqueness requirement. |
| PubEAA: Shared first TEInformationURI | ts119602.entity.first_information_uri_sharing | warn | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.entity.first_information_uri_sharing] | Give each entity its own first information URI where the operator can do so. | The warning is an interoperability observation about a shared first TEInformationURI. It is not a normative uniqueness requirement. |
| PID: Root XML binding | xml_lote.structure.xml_binding | pass | PID/assessment/result.json#result.ts119602.checks[xml_lote.structure.xml_binding] | Keep the qualified ListOfTrustedEntities root where the rule passes. | The rule observes the root element and namespace. A warning can reflect a WE BUILD compatibility mode rather than normative conformance. |
| Wallet: Root XML binding | xml_lote.structure.xml_binding | pass | Wallet/assessment/result.json#result.ts119602.checks[xml_lote.structure.xml_binding] | Keep the qualified ListOfTrustedEntities root where the rule passes. | The rule observes the root element and namespace. A warning can reflect a WE BUILD compatibility mode rather than normative conformance. |
| WRPAC: Root XML binding | xml_lote.structure.xml_binding | pass | WRPAC/assessment/result.json#result.ts119602.checks[xml_lote.structure.xml_binding] | Keep the qualified ListOfTrustedEntities root where the rule passes. | The rule observes the root element and namespace. A warning can reflect a WE BUILD compatibility mode rather than normative conformance. |
| WRPRC: Root XML binding | xml_lote.structure.xml_binding | pass | WRPRC/assessment/result.json#result.ts119602.checks[xml_lote.structure.xml_binding] | Keep the qualified ListOfTrustedEntities root where the rule passes. | The rule observes the root element and namespace. A warning can reflect a WE BUILD compatibility mode rather than normative conformance. |
| PubEAA: Root XML binding | xml_lote.structure.xml_binding | pass | PubEAA/assessment/result.json#result.ts119602.checks[xml_lote.structure.xml_binding] | Keep the qualified ListOfTrustedEntities root where the rule passes. | The rule observes the root element and namespace. A warning can reflect a WE BUILD compatibility mode rather than normative conformance. |
| PID: Pinned XML Schema failure | ts119602.binding.xml_schema | fail | PID/assessment/result.json#result.ts119602.checks[ts119602.binding.xml_schema] | Remove empty required-value elements and correct the serialized values until the pinned schema validates. | Schema validity is separate from profile conformance and from signature verification; document text can prevail over a schema diagnostic. |
| Wallet: Pinned XML Schema failure | ts119602.binding.xml_schema | fail | Wallet/assessment/result.json#result.ts119602.checks[ts119602.binding.xml_schema] | Remove empty required-value elements and correct the serialized values until the pinned schema validates. | Schema validity is separate from profile conformance and from signature verification; document text can prevail over a schema diagnostic. |
| WRPAC: Pinned XML Schema failure | ts119602.binding.xml_schema | fail | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.binding.xml_schema] | Remove empty required-value elements and correct the serialized values until the pinned schema validates. | Schema validity is separate from profile conformance and from signature verification; document text can prevail over a schema diagnostic. |
| WRPRC: Pinned XML Schema failure | ts119602.binding.xml_schema | fail | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.binding.xml_schema] | Remove empty required-value elements and correct the serialized values until the pinned schema validates. | Schema validity is separate from profile conformance and from signature verification; document text can prevail over a schema diagnostic. |
| PubEAA: Pinned XML Schema failure | ts119602.binding.xml_schema | fail | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.binding.xml_schema] | Remove empty required-value elements and correct the serialized values until the pinned schema validates. | Schema validity is separate from profile conformance and from signature verification; document text can prevail over a schema diagnostic. |
| PID: Empty LOTETag | ts119602.structure.lote_tag | fail | PID/assessment/result.json#result.ts119602.checks[ts119602.structure.lote_tag] | Populate LOTETag with the registered absolute URI. | The rule checks presence and absolute-URI syntax of LOTETag, not the registration authority. |
| Wallet: Empty LOTETag | ts119602.structure.lote_tag | fail | Wallet/assessment/result.json#result.ts119602.checks[ts119602.structure.lote_tag] | Populate LOTETag with the registered absolute URI. | The rule checks presence and absolute-URI syntax of LOTETag, not the registration authority. |
| WRPAC: Empty LOTETag | ts119602.structure.lote_tag | fail | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.structure.lote_tag] | Populate LOTETag with the registered absolute URI. | The rule checks presence and absolute-URI syntax of LOTETag, not the registration authority. |
| WRPRC: Empty LOTETag | ts119602.structure.lote_tag | fail | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.structure.lote_tag] | Populate LOTETag with the registered absolute URI. | The rule checks presence and absolute-URI syntax of LOTETag, not the registration authority. |
| PubEAA: Empty LOTETag | ts119602.structure.lote_tag | fail | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.structure.lote_tag] | Populate LOTETag with the registered absolute URI. | The rule checks presence and absolute-URI syntax of LOTETag, not the registration authority. |
| PID: Digital identity content | ts119602.service.digital_identity | pass | PID/assessment/result.json#result.ts119602.checks[ts119602.service.digital_identity] | Keep parseable certificates and omit empty optional identity siblings. | The rule fails empty X509SubjectName or X509SKI values beside a parseable certificate (offline regression test). It does not establish certificate trust or issuer authority. |
| Wallet: Digital identity content | ts119602.service.digital_identity | pass | Wallet/assessment/result.json#result.ts119602.checks[ts119602.service.digital_identity] | Keep parseable certificates and omit empty optional identity siblings. | The rule fails empty X509SubjectName or X509SKI values beside a parseable certificate (offline regression test). It does not establish certificate trust or issuer authority. |
| WRPAC: Digital identity content | ts119602.service.digital_identity | pass | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.service.digital_identity] | Keep parseable certificates and omit empty optional identity siblings. | The rule fails empty X509SubjectName or X509SKI values beside a parseable certificate (offline regression test). It does not establish certificate trust or issuer authority. |
| WRPRC: Digital identity content | ts119602.service.digital_identity | pass | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.service.digital_identity] | Keep parseable certificates and omit empty optional identity siblings. | The rule fails empty X509SubjectName or X509SKI values beside a parseable certificate (offline regression test). It does not establish certificate trust or issuer authority. |
| PubEAA: Digital identity content | ts119602.service.digital_identity | pass | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.service.digital_identity] | Keep parseable certificates and omit empty optional identity siblings. | The rule fails empty X509SubjectName or X509SKI values beside a parseable certificate (offline regression test). It does not establish certificate trust or issuer authority. |
| PID: Service supply points | ts119602.service.supply_points | not_applicable | PID/assessment/result.json#result.ts119602.checks[ts119602.service.supply_points] | Omit an empty container or populate it with an absolute URI. An absent container is not_applicable. | The rule fails an empty ServiceSupplyPoint (offline regression test). An absent container is reported not_applicable. |
| Wallet: Service supply points | ts119602.service.supply_points | pass | Wallet/assessment/result.json#result.ts119602.checks[ts119602.service.supply_points] | Omit an empty container or populate it with an absolute URI. An absent container is not_applicable. | The rule fails an empty ServiceSupplyPoint (offline regression test). An absent container is reported not_applicable. |
| WRPAC: Service supply points | ts119602.service.supply_points | not_applicable | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.service.supply_points] | Omit an empty container or populate it with an absolute URI. An absent container is not_applicable. | The rule fails an empty ServiceSupplyPoint (offline regression test). An absent container is reported not_applicable. |
| WRPRC: Service supply points | ts119602.service.supply_points | not_applicable | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.service.supply_points] | Omit an empty container or populate it with an absolute URI. An absent container is not_applicable. | The rule fails an empty ServiceSupplyPoint (offline regression test). An absent container is reported not_applicable. |
| PubEAA: Service supply points | ts119602.service.supply_points | not_applicable | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.service.supply_points] | Omit an empty container or populate it with an absolute URI. An absent container is not_applicable. | The rule fails an empty ServiceSupplyPoint (offline regression test). An absent container is reported not_applicable. |
| PID: Address content and scheme-only mailto | ts119602.entity.address | fail | PID/assessment/result.json#result.ts119602.checks[ts119602.entity.address] | Provide a complete postal address and a non-empty mailto addr-spec plus an HTTP(S) URI. | The rule applies local postal/electronic address checks. It is not a complete TS 119 602 profile conclusion. |
| Wallet: Address content and scheme-only mailto | ts119602.entity.address | fail | Wallet/assessment/result.json#result.ts119602.checks[ts119602.entity.address] | Provide a complete postal address and a non-empty mailto addr-spec plus an HTTP(S) URI. | The rule applies local postal/electronic address checks. It is not a complete TS 119 602 profile conclusion. |
| WRPAC: Address content and scheme-only mailto | ts119602.entity.address | fail | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.entity.address] | Provide a complete postal address and a non-empty mailto addr-spec plus an HTTP(S) URI. | The rule applies local postal/electronic address checks. It is not a complete TS 119 602 profile conclusion. |
| WRPRC: Address content and scheme-only mailto | ts119602.entity.address | fail | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.entity.address] | Provide a complete postal address and a non-empty mailto addr-spec plus an HTTP(S) URI. | The rule applies local postal/electronic address checks. It is not a complete TS 119 602 profile conclusion. |
| PubEAA: Address content and scheme-only mailto | ts119602.entity.address | fail | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.entity.address] | Provide a complete postal address and a non-empty mailto addr-spec plus an HTTP(S) URI. | The rule applies local postal/electronic address checks. It is not a complete TS 119 602 profile conclusion. |
| PID: Annex D-G XML binding and missing self-pointer | ts119602.scheme.pointers.structure<br>ts119602.profile.pid_providers.binding<br>ts119602.profile.pid_providers.scheme_information | not_applicable, fail, fail | PID/assessment/result.json#result.ts119602.checks[ts119602.scheme.pointers.structure]<br>PID/assessment/result.json#result.ts119602.checks[ts119602.profile.pid_providers.binding]<br>PID/assessment/result.json#result.ts119602.checks[ts119602.profile.pid_providers.scheme_information] | Publish the permitted scheme-explicit JSON binding and include the self-pointer where the annex requires it. | An absent pointer container is reported not_applicable; profile-specific pointer expectations are separate. |
| Wallet: Annex D-G XML binding and missing self-pointer | ts119602.scheme.pointers.structure<br>ts119602.profile.wallet_providers.binding<br>ts119602.profile.wallet_providers.scheme_information | not_applicable, fail, fail | Wallet/assessment/result.json#result.ts119602.checks[ts119602.scheme.pointers.structure]<br>Wallet/assessment/result.json#result.ts119602.checks[ts119602.profile.wallet_providers.binding]<br>Wallet/assessment/result.json#result.ts119602.checks[ts119602.profile.wallet_providers.scheme_information] | Publish the permitted scheme-explicit JSON binding and include the self-pointer where the annex requires it. | An absent pointer container is reported not_applicable; profile-specific pointer expectations are separate. |
| WRPAC: Annex D-G XML binding and missing self-pointer | ts119602.scheme.pointers.structure<br>ts119602.profile.wrpac_providers.binding<br>ts119602.profile.wrpac_providers.scheme_information | not_applicable, fail, fail | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.scheme.pointers.structure]<br>WRPAC/assessment/result.json#result.ts119602.checks[ts119602.profile.wrpac_providers.binding]<br>WRPAC/assessment/result.json#result.ts119602.checks[ts119602.profile.wrpac_providers.scheme_information] | Publish the permitted scheme-explicit JSON binding and include the self-pointer where the annex requires it. | An absent pointer container is reported not_applicable; profile-specific pointer expectations are separate. |
| WRPRC: Annex D-G XML binding and missing self-pointer | ts119602.scheme.pointers.structure<br>ts119602.profile.wrprc_providers.binding<br>ts119602.profile.wrprc_providers.scheme_information | not_applicable, fail, fail | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.scheme.pointers.structure]<br>WRPRC/assessment/result.json#result.ts119602.checks[ts119602.profile.wrprc_providers.binding]<br>WRPRC/assessment/result.json#result.ts119602.checks[ts119602.profile.wrprc_providers.scheme_information] | Publish the permitted scheme-explicit JSON binding and include the self-pointer where the annex requires it. | An absent pointer container is reported not_applicable; profile-specific pointer expectations are separate. |
| PubEAA: Annex H XML binding and pointer omission | ts119602.scheme.pointers.structure<br>ts119602.profile.pub_eaa_providers.binding<br>ts119602.profile.pub_eaa_providers.scheme_information | not_applicable, pass, pass | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.scheme.pointers.structure]<br>PubEAA/assessment/result.json#result.ts119602.checks[ts119602.profile.pub_eaa_providers.binding]<br>PubEAA/assessment/result.json#result.ts119602.checks[ts119602.profile.pub_eaa_providers.scheme_information] | Keep the permitted Annex H XML binding; Annex H does not require the self-pointer used by Annex D-G. | An absent pointer container is reported not_applicable; profile-specific pointer expectations are separate. |
| PID: Profile service and history rules | ts119602.profile.pid_providers.service<br>ts119602.profile.pid_providers.signature | fail, not_checked | PID/assessment/result.json#result.ts119602.checks[ts119602.profile.pid_providers.service]<br>PID/assessment/result.json#result.ts119602.checks[ts119602.profile.pid_providers.signature] | Resolve the locally decidable service/history findings; certificate purpose remains local policy. | The rule evaluates a locally decidable subset of service and history rules. Certificate-purpose policy is local Inspector policy. |
| Wallet: Profile service and history rules | ts119602.profile.wallet_providers.service<br>ts119602.profile.wallet_providers.signature | fail, not_checked | Wallet/assessment/result.json#result.ts119602.checks[ts119602.profile.wallet_providers.service]<br>Wallet/assessment/result.json#result.ts119602.checks[ts119602.profile.wallet_providers.signature] | Resolve the locally decidable service/history findings; certificate purpose remains local policy. | The rule evaluates a locally decidable subset of service and history rules. Certificate-purpose policy is local Inspector policy. |
| WRPAC: Profile service and history rules | ts119602.profile.wrpac_providers.service<br>ts119602.profile.wrpac_providers.signature | fail, not_checked | WRPAC/assessment/result.json#result.ts119602.checks[ts119602.profile.wrpac_providers.service]<br>WRPAC/assessment/result.json#result.ts119602.checks[ts119602.profile.wrpac_providers.signature] | Resolve the locally decidable service/history findings; certificate purpose remains local policy. | The rule evaluates a locally decidable subset of service and history rules. Certificate-purpose policy is local Inspector policy. |
| WRPRC: Profile service and history rules | ts119602.profile.wrprc_providers.service<br>ts119602.profile.wrprc_providers.signature | fail, not_checked | WRPRC/assessment/result.json#result.ts119602.checks[ts119602.profile.wrprc_providers.service]<br>WRPRC/assessment/result.json#result.ts119602.checks[ts119602.profile.wrprc_providers.signature] | Resolve the locally decidable service/history findings; certificate purpose remains local policy. | The rule evaluates a locally decidable subset of service and history rules. Certificate-purpose policy is local Inspector policy. |
| PubEAA: Profile service and history rules | ts119602.profile.pub_eaa_providers.service<br>ts119602.profile.pub_eaa_providers.signature | fail, fail | PubEAA/assessment/result.json#result.ts119602.checks[ts119602.profile.pub_eaa_providers.service]<br>PubEAA/assessment/result.json#result.ts119602.checks[ts119602.profile.pub_eaa_providers.signature] | Resolve the locally decidable service/history findings; certificate purpose remains local policy. | The rule evaluates a locally decidable subset of service and history rules. Certificate-purpose policy is local Inspector policy. |
| PID: Signer country mismatch | signature.signer_subject.country | fail | PID/assessment/result.json#result.ts119602.checks[signature.signer_subject.country] | Align the signer subject country with scheme metadata, or document the scheme's accepted signer identity. | The rule compares the signer subject country with scheme metadata. It does not establish trust or authorisation. |
| Wallet: Signer country mismatch | signature.signer_subject.country | fail | Wallet/assessment/result.json#result.ts119602.checks[signature.signer_subject.country] | Align the signer subject country with scheme metadata, or document the scheme's accepted signer identity. | The rule compares the signer subject country with scheme metadata. It does not establish trust or authorisation. |
| WRPAC: Signer country mismatch | signature.signer_subject.country | fail | WRPAC/assessment/result.json#result.ts119602.checks[signature.signer_subject.country] | Align the signer subject country with scheme metadata, or document the scheme's accepted signer identity. | The rule compares the signer subject country with scheme metadata. It does not establish trust or authorisation. |
| WRPRC: Signer country mismatch | signature.signer_subject.country | fail | WRPRC/assessment/result.json#result.ts119602.checks[signature.signer_subject.country] | Align the signer subject country with scheme metadata, or document the scheme's accepted signer identity. | The rule compares the signer subject country with scheme metadata. It does not establish trust or authorisation. |
| PubEAA: Signer country mismatch | signature.signer_subject.country | fail | PubEAA/assessment/result.json#result.ts119602.checks[signature.signer_subject.country] | Align the signer subject country with scheme metadata, or document the scheme's accepted signer identity. | The rule compares the signer subject country with scheme metadata. It does not establish trust or authorisation. |
| CredimiPID: Certificate purpose policy | ts119602.profile.pid_providers.service#certificatePurpose | inconclusive | CredimiPID/assessment/result.json#result.ts119602.checks[ts119602.profile.pid_providers.service].evidence.results[*].certificatePurpose | PID: list a direct PID signing certificate, or document the CA certification-path architecture and accept the bounded inconclusive result. Wallet: an issuing CA with keyCertSign and CA=true passes. Do not replace certificates only to obtain a pass. | The certificate-role mapping is local Inspector policy documented in STANDARDS.md (Annex D and Annex E service certificate roles); it does not establish a PKIX path, signer authorisation, approved-wallet status or private-key possession. |
| CredimiWallet: Certificate purpose policy | ts119602.profile.wallet_providers.service#certificatePurpose | pass | CredimiWallet/assessment/result.json#result.ts119602.checks[ts119602.profile.wallet_providers.service].evidence.results[*].certificatePurpose | PID: list a direct PID signing certificate, or document the CA certification-path architecture and accept the bounded inconclusive result. Wallet: an issuing CA with keyCertSign and CA=true passes. Do not replace certificates only to obtain a pass. | The certificate-role mapping is local Inspector policy documented in STANDARDS.md (Annex D and Annex E service certificate roles); it does not establish a PKIX path, signer authorisation, approved-wallet status or private-key possession. |

## Historical observations and snapshot drift

| Record | Measure | PID | Wallet | WRPAC | WRPRC | PubEAA | Raw hash |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Earlier Inspector API run recorded in the Trust Inspector #5 prompt | services | 14 | 25 | 12 | 4 | 17 | unavailable (historical) |
| pseudobun, WP4 issue #165 (opened 2026-11-23T10:50:22Z) | empty_x509_subject_or_ski | 14 | not reported | 12 | 4 | 16 | unavailable (historical) |
| Earlier supplied attachment named LoTE_WEBUILD_EN.docx | services | not reported | not reported | not reported | not reported | 16 | unavailable (historical) |
| Fresh observation 20261130T150154Z | services | 14 | 25 | 11 | 4 | 17 | verified per artifact above |

The differences are snapshot drift, not a contradiction: the records were captured at different times and the earlier raw bytes are not retained here. Fresh counts: WRPAC 11 services against the earlier 12; Pub-EAA 17 services against the attachment's 16. Fresh ServiceName results are reported above; a pass and a failure can coexist in different lists in the same snapshot.
The WP4 #165 empty-element counts are retained as attributed historical records and are not restated as fresh Inspector findings; the fresh ts119602.service.digital_identity and ts119602.service.supply_points results in the findings table show whether the current snapshot still carries those defects.

### Historical attribution details

- **Earlier Inspector API run recorded in the Trust Inspector #5 prompt** (2026-11-30 (time of day not retained in this repository); Trust Inspector issue #5 evidence context)
  - All five lists reported non_conformant.
  - Original XML signatures reported as cryptographically valid for all five lists.
  - The earlier raw API responses and hashes were not retained in this repository.
  - These counts are historical observations, not assertions about the fresh snapshot.
  - Missing hashes are recorded as unavailable rather than reconstructed.
- **pseudobun, WP4 issue #165 (opened 2026-11-23T10:50:22Z)** (2026-11-23T10:50:22Z; https://github.com/webuild-consortium/wp4-trust-group/issues/165)
  - Reported empty X509SubjectName/X509SKI siblings beside certificates; Wallet was not among the four lists inspected.
  - The issue did not assert signature verification results.
  - The issue covers PID, PubEAA, WRPAC and WRPRC, not Wallet.
  - These are counts of DigitalId entries with empty X509 siblings, not service counts; they are not comparable with the service-count rows.
  - The issue body is public record, but its original fetched bytes are not retained here.
- **Earlier supplied attachment named LoTE_WEBUILD_EN.docx** (Date not recorded in this repository; LoTE_WEBUILD_EN.docx (not available locally))
  - The attachment described DSS 6.5.1 parsing tests: wrong root prevented parsing, correcting the wrapper let entries load, direct-text names restored names, and original signatures were separately checked.
  - The attachment reported separate signature checks; the details are not retained.
  - The attachment is not available in this repository and was not independently re-read.
  - Its PubEAA service count was 16.
  - No DSS command, parser version output or log is available from that report here.

## Binding and migration requirements

| Annex / role | Required binding | Note |
| --- | --- | --- |
| Annex D (PID providers); Annex E (Wallet providers); Annex F (WRPAC providers); Annex G (WRPRC providers) | The scheme-explicit JSON binding with a JAdES signature remains required even if the XML serialization is repaired. | Annex D-G permit scheme_explicit_json only. A valid XML schema result cannot substitute for the permitted binding. |
| Annex I (Registrars and registers) | The scheme-explicit JSON binding with a JAdES signature is required. | This report does not assess a registrar list; the requirement is recorded to keep the Annex D-G/I binding boundary clear. |
| Annex H (Pub-EAA providers) | The JSON binding, the scheme-explicit XML binding, or the ETSI TS 119 612 alternative XML binding is permitted. | PubEAA XML is permitted, but XML permission does not establish profile conformance, schema validity or authorised trust. |
| ETSI TS 119 612 EAA and QEAA roles | Keep the EAA and QEAA roles distinct; do not infer QEAA from a generic pointer. | The Inspector reports exact current-service EAA and EAA/Q observations separately when fetched XML evidence is available. |

Repairing the XML serialization does not remove the signed JSON migration requirement for Annex D, E, F and G. Pub-EAA XML remains permitted under Annex H, but permission is not conformance.

## Certificate-purpose limitation

Source: Trust Inspector #2, documented in STANDARDS.md (Annex D and Annex E service certificate roles).

KeyUsage role mapping is local Inspector policy, not an additional ETSI text requirement. Annex D/E tables require certificates that can verify signatures or authenticate/validate wallet components; they do not prescribe a KeyUsage combination, certificate-policy OID or direct-signer-versus-certification-path choice.

- PID direct signing certificate with digitalSignature or nonRepudiation: pass.
- PID CA-only certificate (CA=true and keyCertSign) with no direct signing certificate: inconclusive, with bounded evidence that a certification path is possible but not established by the artifact.
- Wallet direct component-authentication certificate with digitalSignature or nonRepudiation: pass.
- Wallet issuing CA with keyCertSign and CA=true: pass.
- Missing KeyUsage: inconclusive rather than a positive role finding.

- CredimiPID: observed `inconclusive`.
  - C=IT, ST=Lazio, L=Roma, O=Istituto Poligrafico e Zecca dello Stato S.P.A., OU=IT, CN=pid-ca.wallet.ipzs.it, organizationIdentifier=NTRIT-00399810589, emailAddress=protocollo@pec.ipzs.it: role `issuing_ca`, outcome `insufficient_evidence`. KeyUsage asserts keyCertSign and BasicConstraints CA is true; this is a possible certification path, but the ServiceDigitalIdentity lists no signing certificate or signature evidence, so the artifact cannot establish that this CA issues the PID signing certificates.
- CredimiWallet: observed `pass`.
  - C=IT, ST=Lazio, L=Roma, O=Istituto Poligrafico e Zecca dello Stato S.P.A., OU=IT, CN=pid-ca.wallet.ipzs.it, organizationIdentifier=NTRIT-00399810589, emailAddress=protocollo@pec.ipzs.it: role `issuing_ca`, outcome `compatible`. KeyUsage asserts keyCertSign and BasicConstraints CA is true; the issuing CA can validate wallet-unit component certificates.
  - C=IT, ST=Lazio, L=Roma, O=Istituto Poligrafico e Zecca dello Stato S.P.A., OU=IT, CN=pid-ca.wallet.ipzs.it, organizationIdentifier=NTRIT-00399810589, emailAddress=protocollo@pec.ipzs.it: role `issuing_ca`, outcome `compatible`. KeyUsage asserts keyCertSign and BasicConstraints CA is true; the issuing CA can validate wallet-unit component certificates.

## Public communication record

| Record | Date | Author | Scope | Limitation |
| --- | --- | --- | --- | --- |
| [wp4-154](https://github.com/webuild-consortium/wp4-trust-group/issues/154) | 2026-11-05T10:30:29Z | leifj | Opened as 'IDunion-generated LoTE lists have empty ServiceName values'. | The issue was not opened by Forkbomb. |
| [wp4-154-comment](https://github.com/webuild-consortium/wp4-trust-group/issues/154#issuecomment-6850150689) | 2026-11-13T10:18:55Z | andrea-dintino | Comment text: 'Our Trust Inspector detects the issue, see screenshot'. | The record is a screenshot comment, not a written rule identifier, evidence index or conformance statement. |
| [wp4-155](https://github.com/webuild-consortium/wp4-trust-group/issues/155) | 2026-11-05T10:30:30Z | leifj | Opened as 'TEInformationURI[0] is a per-country scheme URI shared by all entities of a country'. | The issue was not opened by Forkbomb. |
| [wp4-155-comment](https://github.com/webuild-consortium/wp4-trust-group/issues/155#issuecomment-6850172788) | 2026-11-13T10:20:29Z | andrea-dintino | Comment text: the Inspector 'detects the issue and marks it as "Warning"'. | The record is a screenshot comment. It establishes a warning observation, not a normative failure or complete conformance. |
| [wp4-165](https://github.com/webuild-consortium/wp4-trust-group/issues/165) | 2026-11-23T10:50:22Z | pseudobun | Opened as '[BUG] IDunion LoTE XML: unqualified root, empty X509/supply-point elements, no self-pointer' for PID, PubEAA, WRPAC and WRPRC. | This record belongs to pseudobun. The Inspector's later observation is independent and may differ because the snapshots differ. |
| [wp4-164](https://github.com/webuild-consortium/wp4-trust-group/issues/164) | 2026-11-23T10:35:29Z | pseudobun | Opened for the list sequence number not being incremented. | The Inspector does not currently report a sequence-monotonicity rule; this report does not assess that defect. |
| [wp4-173](https://github.com/webuild-consortium/wp4-trust-group/pull/173) | 2026-11-30T11:53:22Z | peppelinux | Open, unmerged WP4 CI pull request adding LoTE XML root/namespace, non-empty LOTETag, Name-structure and pinned-XSD checks, and JSON + JAdES binding gating for Annex D/E/F/G/I participant lists. | Its state was observed on 2026-11-30; merge status may change and is not part of this report's evidence. |

The #154 and #155 issues were opened by leifj, not by Forkbomb. The two Inspector comments by Andrea dated 13 November 2026 are screenshot comments and establish only that the Inspector displayed an observation. The broader XML issue #165 was opened by pseudobun. Other communication history is unknown and is not claimed.

## Local controls

| Control | Path | SHA-256 | Label |
| --- | --- | --- | --- |
| local-idunion-unqualified-root | `test/fixtures/ts119602-idunion-unqualified-root.xml` | 932b4716d70c73ee60aac320a8a624c7f54efc76bc55e8db8bdc18a489e98bfc | Local control only: a small synthetic/derived fixture. It is not an IDunion republished artifact and must not be cited as one. |
| local-pub-eaa-signed | `test/fixtures/ts119602-pub-eaa-signed.xml` | b38c938db3449c080c1a061bcf9d121710a0806a89ec513cc9b4361b478d1c33 | Local signed control only: a synthetic fixture re-signed with throwaway test key material. It is not an IDunion republished artifact. |
| local-pub-eaa-signed-territory-de | `test/fixtures/ts119602-pub-eaa-signed-territory-de.xml` | 0e33db982652ce801427a74ffcd376fa5f1eb0d462af31ec0dd66cb88c2a530d | Local negative control only: a synthetic fixture with a signer country mismatch. It is not an IDunion republished artifact. |

These fixtures are local controls. They are not IDunion republished artifacts and are not used to assert any live IDunion fact.

## Reproduction

One command collects a new timestamped observation, records provenance, writes the manifest, and regenerates this report and index:

```sh
npm run ts119602-idunion-recheck
```

The evidence directory is `artifacts/reference-smoke/ts119602-idunion/20261130T150154Z/`. To regenerate offline from that saved directory:

```sh
npm run wp4-report -- --evidence artifacts/reference-smoke/ts119602-idunion/20261130T150154Z
```

The generator makes no network request. Raw XML/JAdES bytes, headers and per-artifact results remain under the ignored `artifacts/` tree; only this report and its schema-versioned index are committed.

## Claims and limits

| Claim | Value |
| --- | --- |
| Complete normative conformance | not claimed |
| Authorised trust | not claimed |
| DSS executed here | no |
| Note | Parser, schema and signature success do not establish complete normative conformance. |
| Note | A valid signature does not establish signer trust, certificate-chain trust or authorisation. |
| Note | DSS conclusions are attributed only; DSS was not run or rerun here. |
| Note | Locally modified controls are not IDunion artifacts and are not evidence about IDunion. |

