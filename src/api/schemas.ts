import type { FastifySchema } from "fastify";
import { APTITUDE_PR135_LOTE_TYPES, APTITUDE_PR135_PROFILE_ID } from "../profiles/aptitudePr135.js";
import type { ApiRuntimeConfig } from "./config.js";

export type AuditOptionDefaults = ApiRuntimeConfig["auditDefaults"];

const auditOptions = {
  type: "object",
  additionalProperties: false,
  properties: {
    concurrency: { type: "integer", minimum: 1, default: 4 },
    timeoutMs: { type: "integer", minimum: 1, default: 15000 },
    strict: { type: "boolean", default: false },
    includeJsonLoteChecks: { type: "boolean", default: false },
    fetch: { type: "boolean", default: true },
  },
} as const;

const artifactOptions = {
  type: "object",
  additionalProperties: false,
  properties: {
    timeoutMs: { type: "integer", minimum: 1, default: 15000 },
    strict: { type: "boolean", default: false },
    includeJsonLoteChecks: { type: "boolean", default: false },
  },
} as const;

const declaredPointer = {
  type: "object",
  additionalProperties: false,
  properties: {
    mimeType: { type: "string" },
    loteType: { type: "string" },
    schemeOperatorName: { type: "string" },
    schemeTerritory: { type: "string" },
    pointerCertificateFingerprintsSha256: {
      type: "array",
      items: { type: "string" },
      default: [],
    },
  },
} as const;

const aptitudeLoteTypeUris = APTITUDE_PR135_LOTE_TYPES.map((profile) => profile.loteType);

const aptitudeSignerMaterial = {
  type: "object",
  required: ["profileId", "requestedLoteType", "source", "origin", "independentlyAuthenticated", "certificates"],
  additionalProperties: false,
  properties: {
    profileId: { type: "string", const: APTITUDE_PR135_PROFILE_ID },
    requestedLoteType: { type: "string", enum: aptitudeLoteTypeUris },
    source: { type: "string", minLength: 1 },
    origin: { type: "string", minLength: 1 },
    independentlyAuthenticated: { type: "boolean" },
    certificates: {
      type: "array",
      minItems: 1,
      maxItems: 64,
      items: { type: "string", minLength: 1, maxLength: 16384 },
    },
  },
} as const;

const aptitudeProfileSelection = {
  type: "object",
  required: ["id", "requestedLoteType"],
  additionalProperties: false,
  properties: {
    id: { type: "string", const: APTITUDE_PR135_PROFILE_ID },
    requestedLoteType: { type: "string", enum: aptitudeLoteTypeUris },
    signerMaterial: aptitudeSignerMaterial,
  },
} as const;

const contextArtifact = {
  type: "object",
  required: ["content"],
  additionalProperties: false,
  properties: {
    content: { type: "string", minLength: 1 },
    source: { type: "string" },
    contentType: { type: "string" },
  },
} as const;

const ts119612SignerEvidence = {
  type: "object",
  additionalProperties: false,
  properties: {
    intermediateCertificates: { type: "array", items: { type: "string", minLength: 1 }, maxItems: 16 },
    trustAnchors: { type: "array", items: { type: "string", minLength: 1 }, maxItems: 16 },
    revocation: {
      type: "object",
      required: ["status", "source", "checkedAt", "signerFingerprintSha256"],
      additionalProperties: false,
      properties: {
        status: { type: "string", enum: ["good", "revoked", "unknown"] },
        source: { type: "string", minLength: 1 },
        checkedAt: { type: "string", format: "date-time" },
        nextUpdate: { type: "string", format: "date-time" },
        signerFingerprintSha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
      },
    },
  },
} as const;

const pointerSignerEvidence = {
  ...ts119612SignerEvidence,
  required: ["location"],
  properties: {
    location: { type: "string", format: "uri" },
    ...ts119612SignerEvidence.properties,
  },
} as const;

const ts119602ResourceAssertions = [
  "scheme_scope_and_context",
  "approval_scheme",
  "operator_approval_process",
  "entity_approval_process",
  "approval_criteria",
  "assessor_selection_and_rules",
  "separate_body_responsibilities_and_liabilities",
  "scheme_contact_information",
  "scheme_policy_and_rules",
  "list_usage_and_interpretation",
  "policy_or_legal_notice",
] as const;

const ts119602PostalAddressEvidence = {
  type: "object",
  required: ["streetAddress", "country"],
  additionalProperties: false,
  properties: {
    streetAddress: { type: "string", minLength: 1 },
    country: { type: "string", minLength: 2 },
  },
} as const;

const ts119602AuthoritativeIdentityEvidence = {
  type: "object",
  required: ["source", "checkedAt", "names", "postalAddresses", "electronicAddresses"],
  additionalProperties: false,
  properties: {
    source: { type: "string", minLength: 1 },
    checkedAt: { type: "string", format: "date-time" },
    names: { type: "array", minItems: 1, maxItems: 64, items: { type: "string", minLength: 1 } },
    registrationIdentifiers: { type: "array", maxItems: 64, items: { type: "string", minLength: 1 } },
    postalAddresses: { type: "array", maxItems: 64, items: ts119602PostalAddressEvidence },
    electronicAddresses: { type: "array", maxItems: 64, items: { type: "string", format: "uri" } },
    associatedBodies: { type: "array", maxItems: 64, items: { type: "string", minLength: 1 } },
  },
} as const;

const ts119602ContextualEvidence = {
  type: "object",
  additionalProperties: false,
  properties: {
    resources: {
      type: "array",
      maxItems: 32,
      items: {
        type: "object",
        required: ["location", "sha256", "assertions", "source", "checkedAt"],
        additionalProperties: false,
        properties: {
          location: { type: "string", format: "uri" },
          sha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
          assertions: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", enum: ts119602ResourceAssertions } },
          source: { type: "string", minLength: 1 },
          checkedAt: { type: "string", format: "date-time" },
        },
      },
    },
    authoritative: {
      type: "object",
      additionalProperties: false,
      properties: {
        schemeOperator: ts119602AuthoritativeIdentityEvidence,
        entities: {
          type: "array",
          maxItems: 256,
          items: {
            ...ts119602AuthoritativeIdentityEvidence,
            required: ["entityPath", ...ts119602AuthoritativeIdentityEvidence.required],
            properties: { entityPath: { type: "string", minLength: 1 }, ...ts119602AuthoritativeIdentityEvidence.properties },
          },
        },
      },
    },
    expiredServiceStatusUris: { type: "array", maxItems: 64, items: { type: "string", format: "uri" } },
  },
} as const;

const trustSignerIdentity = {
  type: "object",
  required: ["role", "subject"],
  additionalProperties: false,
  properties: {
    role: { type: "string", enum: ["root_signer", "list_signer", "service_identity", "pointer_parent", "archived_pivot"] },
    subject: { type: "string", minLength: 1 },
    certificateFingerprintSha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
    publicKeySha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
  },
} as const;

const trustScope = {
  type: "object",
  required: ["profileId", "requestedLoteType", "territory", "source"],
  additionalProperties: false,
  properties: {
    profileId: { type: "string", const: APTITUDE_PR135_PROFILE_ID },
    requestedLoteType: { type: "string", enum: aptitudeLoteTypeUris },
    territory: { type: "string", minLength: 2 },
    source: { type: "string", minLength: 1 },
  },
} as const;

const trustServiceEvidence = {
  type: "object",
  required: ["serviceTypeIdentifier", "serviceTypeRole"],
  additionalProperties: false,
  properties: {
    serviceTypeIdentifier: { type: "string", format: "uri" },
    serviceTypeRole: { type: "string", enum: ["eaa", "eaa_q", "other"] },
    status: { type: "string" },
    evaluatedAt: { type: "string", format: "date-time" },
    directIdentityMatched: { type: "boolean" },
    certificatePathDomain: { type: "string", enum: ["issuing_ca", "direct_list_signer", "none"] },
    sourceReference: { type: "string" },
  },
} as const;

const trustActorCertificate = {
  type: "object",
  required: ["role", "subject"],
  additionalProperties: false,
  properties: {
    role: { type: "string", enum: ["relying_party", "access_ca_provider", "list_operator", "service_provider"] },
    subject: { type: "string", minLength: 1 },
    publicKeySha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
    certificateFingerprintSha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
    issuerSubject: { type: "string" },
  },
} as const;

const trustAuthorisedSignerSet = {
  type: "object",
  required: ["scope", "role", "signers", "materialSource", "materialIndependentlyAuthenticated", "origin"],
  additionalProperties: false,
  properties: {
    scope: trustScope,
    role: { type: "string", enum: ["list_signer", "pointer_parent"] },
    signers: { type: "array", minItems: 1, maxItems: 64, items: trustSignerIdentity },
    materialSource: { type: "string", minLength: 1 },
    materialIndependentlyAuthenticated: { type: "boolean" },
    origin: { type: "string", minLength: 1 },
    publicationSha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
  },
} as const;

const aptitudeTrustContextEvidence = {
  type: "object",
  required: ["target", "discovery", "signature", "oja", "authorisedSigners"],
  additionalProperties: false,
  properties: {
    target: trustScope,
    discovery: { type: "string", enum: ["direct", "index_child"] },
    signature: {
      type: "object",
      required: ["integrity"],
      additionalProperties: false,
      properties: {
        integrity: { type: "string", enum: ["valid", "invalid", "missing", "not_checked"] },
        signer: trustSignerIdentity,
        algorithm: { type: "string" },
        signedContentSha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
      },
    },
    oja: {
      type: "object",
      required: ["assumption", "source", "origin", "independentlyAuthenticated"],
      additionalProperties: false,
      properties: {
        assumption: { type: "string", const: "unsigned_oja_discovery" },
        source: { type: "string", minLength: 1 },
        origin: { type: "string", minLength: 1 },
        independentlyAuthenticated: { type: "boolean", const: false },
        publicationSha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
        publicationBase64: { type: "string", minLength: 1, pattern: "^[A-Za-z0-9+/]+={0,2}$" },
      },
    },
    authorisedSigners: {
      type: "array",
      maxItems: 32,
      items: trustAuthorisedSignerSet,
    },
    pointer: {
      type: "object",
      required: ["discovery"],
      additionalProperties: false,
      properties: {
        discovery: { type: "string", enum: ["direct", "index_child"] },
        parentSource: { type: "string" },
        parentSignature: {
          type: "object",
          required: ["integrity"],
          additionalProperties: false,
          properties: {
            integrity: { type: "string", enum: ["valid", "invalid", "missing", "not_checked"] },
            signer: trustSignerIdentity,
          },
        },
        parentAuthorisedSignerSet: trustAuthorisedSignerSet,
        locationMatchesParent: { type: "boolean" },
        parentTypeMatchesRequest: { type: "boolean" },
        declaredScope: trustScope,
      },
    },
    runtime: {
      type: "object",
      required: ["outcome"],
      additionalProperties: false,
      properties: {
        outcome: { type: "string", enum: ["accepted", "refused", "not_checked"] },
        reason: { type: "string" },
        sourceStatus: {
          type: "object",
          additionalProperties: false,
          properties: {
            lotlStatus: { type: "string" },
            lotlSubStatus: { type: "string" },
            tlStatus: { type: "string" },
            tlSubStatus: { type: "string" },
            warnings: { type: "array", items: { type: "string" } },
          },
        },
      },
    },
    service: trustServiceEvidence,
    pathValidation: {
      type: "object",
      required: ["outcome", "source"],
      additionalProperties: false,
      properties: {
        outcome: { type: "string", enum: ["valid", "invalid", "not_checked"] },
        source: { type: "string", const: "caller_supplied" },
        detail: { type: "string" },
      },
    },
    credentialValidation: {
      type: "object",
      required: ["outcome", "source"],
      additionalProperties: false,
      properties: {
        outcome: { type: "string", enum: ["valid", "invalid", "not_checked"] },
        source: { type: "string", const: "caller_supplied" },
        detail: { type: "string" },
      },
    },
    institutionalAuthority: {
      type: "object",
      required: ["outcome"],
      additionalProperties: false,
      properties: {
        outcome: { type: "string", enum: ["not_established", "caller_supplied_reference"] },
        source: { type: "string" },
        detail: { type: "string" },
      },
    },
    processResult: {
      type: "object",
      required: ["status"],
      additionalProperties: false,
      properties: {
        status: { type: "string", enum: ["PROCESS_PASSED", "PROCESS_FAILED", "not_checked"] },
        subStatus: { type: "string" },
      },
    },
    pivots: {
      type: "object",
      additionalProperties: false,
      properties: {
        lotePivotRequested: { type: "boolean" },
        lotlArchivedPivotRequested: { type: "boolean" },
        archivedUsedAsCurrent: { type: "boolean" },
      },
    },
    qeaaRoute: {
      type: "object",
      required: ["indexKind", "requestedTerritory"],
      additionalProperties: false,
      properties: {
        indexKind: { type: "string", enum: ["aptitude", "we_build"] },
        requestedTerritory: { type: "string", minLength: 2 },
        entries: {
          type: "array",
          maxItems: 256,
          items: {
            type: "object",
            required: ["location"],
            additionalProperties: false,
            properties: {
              location: { type: "string", minLength: 1 },
              territory: { type: "string" },
              mimeType: { type: "string" },
              declaredLoteType: { type: "string" },
              declaredEuGeneric: { type: "boolean" },
              signers: { type: "array", maxItems: 64, items: trustSignerIdentity },
              services: { type: "array", maxItems: 256, items: trustServiceEvidence },
              authenticatedParent: { type: "boolean" },
            },
          },
        },
      },
    },
    actorIdentity: {
      type: "object",
      required: ["certificate", "entity"],
      additionalProperties: false,
      properties: {
        certificate: trustActorCertificate,
        entity: {
          type: "object",
          required: ["role", "names"],
          additionalProperties: false,
          properties: {
            role: trustActorCertificate.properties.role,
            names: { type: "array", maxItems: 64, items: { type: "string", minLength: 1 } },
            subjects: { type: "array", maxItems: 64, items: { type: "string", minLength: 1 } },
            publicKeySha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
            registrationIdentifiers: { type: "array", maxItems: 64, items: { type: "string", minLength: 1 } },
          },
        },
      },
    },
    anchors: { type: "array", maxItems: 32, items: trustActorCertificate },
  },
} as const;

const ts119615SourceStatus = {
  type: "object",
  additionalProperties: false,
  properties: {
    status: { type: "string" },
    subStatus: { type: "string" },
    nextUpdate: { type: "string", format: "date-time" },
    warnings: { type: "array", maxItems: 64, items: { type: "string" } },
  },
} as const;

const ts119615ServiceEvidence = {
  type: "object",
  required: ["serviceTypeIdentifier"],
  additionalProperties: false,
  properties: {
    serviceTypeIdentifier: { type: "string", format: "uri" },
    serviceStatus: { type: "string" },
    statusStartingTime: { type: "string", format: "date-time" },
    evaluationTime: { type: "string", format: "date-time" },
    currentAtEvaluation: { type: "boolean" },
    withdrawnAt: { type: "string", format: "date-time" },
    matching: {
      type: "object",
      required: ["outcome", "mode"],
      additionalProperties: false,
      properties: {
        outcome: { type: "string", enum: ["matched", "unmatched", "ambiguous", "not_checked"] },
        mode: { type: "string", enum: ["direct_identity", "issuing_ca_path", "none"] },
        subjectMatched: { type: "boolean" },
        keyMatched: { type: "boolean" },
        conflictingEntries: { type: "integer", minimum: 0 },
        detail: { type: "string" },
      },
    },
    issuingCaPath: {
      type: "object",
      required: ["outcome", "source"],
      additionalProperties: false,
      properties: {
        outcome: { type: "string", enum: ["valid", "invalid", "not_checked"] },
        source: { type: "string", const: "caller_supplied" },
        detail: { type: "string" },
      },
    },
    history: {
      type: "object",
      required: ["authenticated", "statuses"],
      additionalProperties: false,
      properties: {
        authenticated: { type: "boolean" },
        statuses: { type: "array", maxItems: 64, items: { type: "string" } },
        source: { type: "string" },
      },
    },
  },
} as const;

const ts119615CredentialAssertion = {
  type: "object",
  required: ["source", "outcome"],
  additionalProperties: false,
  properties: {
    source: { type: "string", const: "caller_supplied" },
    outcome: { type: "string", enum: ["valid", "invalid", "not_checked"] },
    signatureValid: { type: "boolean" },
    pathValid: { type: "boolean" },
    qualifiedTypeIndication: { type: "boolean" },
    detail: { type: "string" },
  },
} as const;

const ts119615ConsumptionEvidence = {
  type: "object",
  required: ["target"],
  additionalProperties: false,
  properties: {
    target: {
      type: "object",
      required: ["source"],
      additionalProperties: false,
      properties: { source: { type: "string", minLength: 1, maxLength: 2000 } },
    },
    listOnly: { type: "boolean" },
    evaluationTime: { type: "string", format: "date-time" },
    requestedServiceType: { type: "string", enum: ["EAA", "EAA/Q"] },
    authentication: {
      type: "object",
      additionalProperties: false,
      properties: {
        lotl: ts119615SourceStatus,
        tl: ts119615SourceStatus,
        runtime: {
          type: "object",
          required: ["outcome"],
          additionalProperties: false,
          properties: {
            outcome: { type: "string", enum: ["accepted", "refused", "not_checked"] },
            reason: { type: "string" },
            currentAtEvaluation: { type: "boolean" },
            notYetValid: { type: "boolean" },
            overdue: { type: "boolean" },
          },
        },
        callerPath: {
          type: "object",
          required: ["outcome", "source"],
          additionalProperties: false,
          properties: {
            outcome: { type: "string", enum: ["valid", "invalid", "not_checked"] },
            source: { type: "string", const: "caller_supplied" },
            detail: { type: "string" },
          },
        },
      },
    },
    services: { type: "array", maxItems: 64, items: ts119615ServiceEvidence },
    history: {
      type: "object",
      required: ["required", "supplied", "authenticated"],
      additionalProperties: false,
      properties: {
        required: { type: "boolean" },
        supplied: { type: "boolean" },
        authenticated: { type: "boolean" },
        establishesWithdrawalEntitlement: { type: "boolean" },
        source: { type: "string" },
      },
    },
    attestation: {
      type: "object",
      required: ["assessed"],
      additionalProperties: false,
      properties: {
        assessed: { type: "boolean" },
        typeIndication: { type: "string" },
        requiredQualifiedTypeIndication: { type: "boolean" },
        hasRequiredQualifiedTypeIndication: { type: "boolean" },
        credential: ts119615CredentialAssertion,
        source: { type: "string" },
      },
    },
    serviceAuthorisation: {
      type: "object",
      required: ["present", "source"],
      additionalProperties: false,
      properties: {
        present: { type: "boolean" },
        source: { type: "string" },
        detail: { type: "string" },
      },
    },
  },
} as const;

const runtimeDigest = {
  type: "object",
  required: ["source", "algorithm"],
  additionalProperties: false,
  properties: {
    source: { type: "string", enum: ["jws_payload_octets", "validated_xml_reference", "unsupported"] },
    algorithm: { type: "string", const: "sha256" },
    value: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
    limitation: { type: "string", maxLength: 2000 },
    reference: {
      type: "object",
      additionalProperties: false,
      properties: {
        uri: { type: "string", maxLength: 2000 },
        transforms: { type: "array", maxItems: 16, items: { type: "string", maxLength: 500 } },
        canonicalization: { type: "string", maxLength: 500 },
        digestAlgorithm: { type: "string", maxLength: 500 },
        cryptographicallyValidated: { type: "boolean" },
      },
    },
  },
} as const;

const runtimeIdentity = {
  type: "object",
  required: ["logicalListId", "listType"],
  additionalProperties: false,
  properties: {
    logicalListId: { type: "string", minLength: 1, maxLength: 300 },
    profileId: { type: "string", const: APTITUDE_PR135_PROFILE_ID },
    listType: { type: "string", minLength: 1, maxLength: 500 },
    territory: { type: "string", minLength: 2, maxLength: 8 },
    requestedType: { type: "string", maxLength: 500 },
  },
} as const;

const runtimeProvenance = {
  type: "object",
  required: ["source", "origin", "observedBy", "observedAt"],
  additionalProperties: false,
  properties: {
    source: { type: "string", minLength: 1, maxLength: 1000 },
    origin: { type: "string", minLength: 1, maxLength: 1000 },
    observedBy: { type: "string", enum: ["caller_supplied", "integration_harness"] },
    observedAt: { type: "string", format: "date-time" },
  },
} as const;

const runtimeAcceptedState = {
  type: "object",
  required: ["identity", "sequence", "signedContentDigest", "acceptedAt", "location"],
  additionalProperties: false,
  properties: {
    identity: runtimeIdentity,
    sequence: { type: "integer", minimum: 0, maximum: 1_000_000_000 },
    signedContentDigest: runtimeDigest,
    acceptedAt: { type: "string", format: "date-time" },
    location: { type: "string", minLength: 1, maxLength: 2000 },
    nextUpdate: { type: "string", format: "date-time" },
    stateVersion: { type: "integer", minimum: 0, maximum: 1_000_000_000 },
  },
} as const;

const runtimeCandidate = {
  type: "object",
  required: ["artifactLocation", "identity", "role", "sequence", "provenance"],
  additionalProperties: false,
  properties: {
    artifactLocation: { type: "string", minLength: 1, maxLength: 2000 },
    artifactSha256: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" },
    identity: runtimeIdentity,
    role: { type: "string", enum: ["current_lote", "current_lotl", "current_tl", "archived_lotl_pivot"] },
    sequence: { type: "integer", minimum: 0, maximum: 1_000_000_000 },
    signedContentDigest: runtimeDigest,
    listIssueDateTime: { type: "string", format: "date-time" },
    nextUpdate: { type: "string", format: "date-time" },
    authenticationOutcome: { type: "string", maxLength: 500 },
    membership: { type: "string", enum: ["current", "removed", "withdrawn"] },
    historyEntitlement: {
      type: "object",
      required: ["authenticated", "establishesEligibility"],
      additionalProperties: false,
      properties: {
        authenticated: { type: "boolean" },
        establishesEligibility: { type: "boolean" },
        source: { type: "string", maxLength: 1000 },
      },
    },
    provenance: runtimeProvenance,
  },
} as const;

const aptitudeRuntimeEvidence = {
  type: "object",
  required: ["evaluationTime", "candidate", "refresh", "provenance"],
  additionalProperties: false,
  properties: {
    evaluationTime: { type: "string", format: "date-time" },
    lastSuccessfulRetrieval: { type: "string", format: "date-time" },
    accepted: runtimeAcceptedState,
    candidate: runtimeCandidate,
    refresh: {
      type: "object",
      required: ["attempted", "outcome"],
      additionalProperties: false,
      properties: {
        attempted: { type: "boolean" },
        outcome: { type: "string", enum: ["success", "failure", "not_attempted"] },
        completedAt: { type: "string", format: "date-time" },
        detail: { type: "string", maxLength: 2000 },
      },
    },
    stateCommit: {
      type: "object",
      required: ["attempted", "outcome"],
      additionalProperties: false,
      properties: {
        attempted: { type: "boolean" },
        outcome: { type: "string", enum: ["committed", "failed", "not_attempted"] },
        detail: { type: "string", maxLength: 2000 },
        acceptedState: runtimeAcceptedState,
      },
    },
    provenance: runtimeProvenance,
    pivotPolicy: {
      type: "object",
      additionalProperties: false,
      properties: {
        lotePivots: { type: "string", const: "disabled" },
        lotlArchivedPivots: { type: "string", const: "enabled" },
      },
    },
  },
} as const;

/** The API `context` body; the CLI validates its evidence files against the same schema. */
export const contextualEvidence = {
  type: "object",
  additionalProperties: false,
  properties: {
    dereference: { type: "boolean", default: false },
    priorArtifacts: { type: "array", items: contextArtifact, maxItems: 32 },
    trustedSignerFingerprintsSha256: { type: "array", items: { type: "string", pattern: "^[A-Fa-f0-9]{64}$" }, maxItems: 64 },
    ts119612Signer: ts119612SignerEvidence,
    pointerSigners: { type: "array", items: pointerSignerEvidence, maxItems: 32 },
    ts119602: ts119602ContextualEvidence,
    aptitudeTrustContext: aptitudeTrustContextEvidence,
    ts119615: ts119615ConsumptionEvidence,
    runtime: aptitudeRuntimeEvidence,
    maxDereferences: { type: "integer", minimum: 1, maximum: 32, default: 16 },
    maxBytesPerArtifact: { type: "integer", minimum: 1, maximum: 20971520, default: 5242880 },
    concurrency: { type: "integer", minimum: 1, maximum: 32, default: 4 },
    maxTraversalDepth: { type: "integer", minimum: 1, maximum: 8, default: 3 },
  },
} as const;

export const auditUrlSchema: FastifySchema = {
  body: {
    type: "object",
    required: ["url"],
    additionalProperties: false,
    properties: {
      url: { type: "string", format: "uri" },
      options: auditOptions,
      context: contextualEvidence,
      profile: aptitudeProfileSelection,
    },
  },
};

export const auditJsonSchema: FastifySchema = {
  body: {
    type: "object",
    required: ["lotl"],
    additionalProperties: false,
    properties: {
      lotl: {
        anyOf: [{ type: "object", additionalProperties: true }, { type: "string" }],
      },
      options: auditOptions,
      context: contextualEvidence,
      profile: aptitudeProfileSelection,
    },
  },
};

export const auditLotlSchema: FastifySchema = {
  body: {
    type: "object",
    additionalProperties: false,
    anyOf: [{ required: ["url"] }, { required: ["lotl"] }, { required: ["content"] }],
    properties: {
      url: { type: "string", format: "uri" },
      lotl: { anyOf: [{ type: "object", additionalProperties: true }, { type: "string" }] },
      content: { type: "string" },
      options: auditOptions,
      rpacChain: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
      context: contextualEvidence,
      profile: aptitudeProfileSelection,
    },
  },
};

export const lotlParseSchema: FastifySchema = {
  body: {
    type: "object",
    required: ["lotl"],
    additionalProperties: false,
    properties: {
      lotl: {
        anyOf: [{ type: "object", additionalProperties: true }, { type: "string" }],
      },
    },
  },
};

export const artifactAssessUrlSchema: FastifySchema = {
  body: {
    type: "object",
    required: ["url"],
    additionalProperties: false,
    properties: {
      url: { type: "string", format: "uri" },
      declared: declaredPointer,
      options: artifactOptions,
      context: contextualEvidence,
      profile: aptitudeProfileSelection,
    },
  },
};

export const artifactAssessContentSchema: FastifySchema = {
  body: {
    type: "object",
    required: ["content"],
    additionalProperties: false,
    properties: {
      content: { type: "string", minLength: 1 },
      source: { type: "string" },
      contentType: { type: "string" },
      declared: declaredPointer,
      options: artifactOptions,
      context: contextualEvidence,
      profile: aptitudeProfileSelection,
    },
  },
};

export const certificateChainSchema: FastifySchema = {
  body: {
    type: "object",
    required: ["chain"],
    additionalProperties: false,
    properties: {
      chain: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" }, minItems: 1 }] },
      format: { type: "string", enum: ["pem", "der_base64", "x5c"] },
      trustAnchors: { type: "array", items: { type: "string" } },
      declaredRole: { type: "string", enum: ["wallet_provider", "pid_provider", "eaa_provider", "qeaa_provider", "pub_eaa_provider", "access_ca_or_wrpac_provider", "registration_ca_or_wrprc_provider", "registrar_or_register"] },
    },
  },
};

export const exportReportSchema: FastifySchema = {
  querystring: {
    type: "object",
    required: ["format", "scope"],
    additionalProperties: false,
    properties: {
      format: { type: "string", enum: ["json", "markdown", "pdf"] },
      scope: { type: "string", enum: ["full", "list", "artifact"] },
      resultId: { type: "string", minLength: 1, maxLength: 300 },
      // The saved run this snapshot was opened from; the link is added only when the run holds this same assessment.
      runId: { type: "string", pattern: "^[A-Za-z0-9_-]{22}$" },
    },
  },
  body: {
    type: "object",
    additionalProperties: true,
  },
};

export const markdownReportSchema: FastifySchema = {
  body: {
    type: "object",
    required: ["report"],
    additionalProperties: false,
    properties: {
      report: { type: "object", additionalProperties: true },
    },
  },
};

export const runCreateSchema: FastifySchema = {
  body: {
    type: "object",
    required: ["target"],
    additionalProperties: false,
    oneOf: [{ required: ["url"] }, { required: ["content"] }],
    properties: {
      target: { type: "string", enum: ["lotl", "artifact"] },
      url: { type: "string", format: "uri" },
      content: { type: "string", minLength: 1 },
      fileName: { type: "string", minLength: 1, maxLength: 255 },
      contentType: { type: "string", minLength: 1, maxLength: 255 },
      options: auditOptions,
      profile: aptitudeProfileSelection,
    },
  },
};

export const runIdSchema: FastifySchema = {
  params: {
    type: "object",
    required: ["id"],
    additionalProperties: false,
    properties: { id: { type: "string", minLength: 1, maxLength: 64 } },
  },
};

export function defaultAuditOptions(input: Partial<AuditOptionDefaults> | undefined, defaults: AuditOptionDefaults): AuditOptionDefaults {
  return {
    concurrency: input?.concurrency ?? defaults.concurrency,
    timeoutMs: input?.timeoutMs ?? defaults.timeoutMs,
    strict: input?.strict ?? defaults.strict,
    includeJsonLoteChecks: input?.includeJsonLoteChecks ?? defaults.includeJsonLoteChecks,
    fetch: input?.fetch ?? defaults.fetch,
  };
}

export function defaultArtifactOptions(input: Partial<Omit<AuditOptionDefaults, "concurrency" | "fetch">> | undefined, defaults: AuditOptionDefaults): Omit<AuditOptionDefaults, "concurrency" | "fetch"> {
  return {
    timeoutMs: input?.timeoutMs ?? defaults.timeoutMs,
    strict: input?.strict ?? defaults.strict,
    includeJsonLoteChecks: input?.includeJsonLoteChecks ?? defaults.includeJsonLoteChecks,
  };
}
