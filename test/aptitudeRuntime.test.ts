import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  applyAptitudeRuntimeTransition,
  assessAptitudeRuntimeTransition,
  deriveXmlSignedContentDigest,
  lotePayloadDigest,
  runtimeScopeKey,
  type AptitudeRuntimeAssessment,
  type AptitudeRuntimeEvidence,
  type RuntimeAcceptedState,
  type RuntimeDigest,
  type RuntimeStateStore,
} from "../src/profiles/aptitudeRuntime.js";
import { assessArtifactContent } from "../src/audit.js";
import { createResultAxisBlocks } from "../src/report/findingPresentation.js";
import {
  createTestCertificate,
  signCompactJws,
} from "./helpers/aptitudeFixtures.js";

const EVALUATION = "2026-12-02T12:00:00Z";
const DIGEST = (seed: string) => ({ source: "jws_payload_octets" as const, algorithm: "sha256" as const, value: seed.repeat(64).slice(0, 64) });

function identity(overrides: Record<string, unknown> = {}) {
  return {
    logicalListId: "aptitude-pid-it",
    profileId: "aptitude-pr135-1941b7f" as const,
    listType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList",
    territory: "IT",
    requestedType: "EAA/Q",
    ...overrides,
  };
}

function acceptedState(overrides: Partial<RuntimeAcceptedState> = {}): RuntimeAcceptedState {
  return {
    identity: identity(),
    sequence: 5,
    signedContentDigest: DIGEST("a"),
    acceptedAt: "2026-12-01T00:00:00Z",
    location: "https://lists.example.test/pid/it-v5",
    nextUpdate: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

function evidence(overrides: Partial<AptitudeRuntimeEvidence> = {}): AptitudeRuntimeEvidence {
  return {
    evaluationTime: EVALUATION,
    lastSuccessfulRetrieval: "2026-12-02T00:00:00Z",
    accepted: acceptedState(),
    candidate: {
      artifactLocation: "https://lists.example.test/pid/it-v6",
      artifactSha256: "f".repeat(64),
      identity: identity(),
      role: "current_lote",
      sequence: 6,
      signedContentDigest: DIGEST("b"),
      listIssueDateTime: "2026-12-01T00:00:00Z",
      nextUpdate: "2027-01-01T00:00:00Z",
      authenticationOutcome: "PROCESS_PASSED",
      provenance: { source: "test", origin: "local fixture", observedBy: "caller_supplied", observedAt: EVALUATION },
    },
    refresh: { attempted: true, outcome: "success", completedAt: EVALUATION },
    stateCommit: { attempted: true, outcome: "committed", acceptedState: acceptedState({ sequence: 6, signedContentDigest: DIGEST("b") }) },
    provenance: { source: "test", origin: "local fixture", observedBy: "caller_supplied", observedAt: EVALUATION },
    ...overrides,
  };
}

function status(result: AptitudeRuntimeAssessment, id: string) {
  return result.checks.find((entry) => entry.id === id)?.status;
}

describe("APTITUDE runtime refresh and freshness", () => {
  it("requires a refresh when no accepted cache exists and refuses without a successful refresh", () => {
    const result = assessAptitudeRuntimeTransition(evidence({
      accepted: undefined,
      refresh: { attempted: false, outcome: "not_attempted" },
      stateCommit: undefined,
    }));
    expect(result.refresh).toMatchObject({ required: true, reasons: ["no_accepted_cache"] });
    expect(result.status).toBe("refused");
    expect(result.subStatus).toBe("REQUIRED_REFRESH_NOT_ATTEMPTED");
  });

  it("applies exact 24-hour and NextUpdate boundaries, whichever comes first", () => {
    const exactly24h = assessAptitudeRuntimeTransition(evidence({
      lastSuccessfulRetrieval: "2026-12-01T12:00:00.000Z",
    }));
    expect(exactly24h.refresh).toMatchObject({ required: true, reasons: ["24h_elapsed"] });

    const before24h = assessAptitudeRuntimeTransition(evidence({
      lastSuccessfulRetrieval: "2026-12-01T12:00:00.001Z",
    }));
    expect(before24h.refresh.required).toBe(false);

    const exactNextUpdate = assessAptitudeRuntimeTransition(evidence({
      accepted: acceptedState({ nextUpdate: "2026-12-02T12:00:00Z" }),
      lastSuccessfulRetrieval: "2026-12-02T11:00:00Z",
    }));
    expect(exactNextUpdate.refresh).toMatchObject({ required: true, reasons: ["next_update_reached"] });

    const beforeNextUpdate = assessAptitudeRuntimeTransition(evidence({
      accepted: acceptedState({ nextUpdate: "2026-12-02T12:00:00.001Z" }),
      lastSuccessfulRetrieval: "2026-12-02T11:00:00Z",
    }));
    expect(beforeNextUpdate.refresh.required).toBe(false);
  });

  it("refuses runtime after a failed required refresh while preserving authentication output", () => {
    const result = assessAptitudeRuntimeTransition(evidence({
      lastSuccessfulRetrieval: "2026-12-01T00:00:00Z",
      refresh: { attempted: true, outcome: "failure", detail: "network unavailable" },
    }));
    expect(result.status).toBe("refused");
    expect(result.subStatus).toBe("REQUIRED_REFRESH_FAILED");
    expect(result.authentication).toMatchObject({ preservedOutcome: "PROCESS_PASSED", source: "caller_supplied", independent: false });
    expect(result.rollback.outcome).not.toBe("new_sequence");
  });

  it("rejects overdue and not-yet-valid current lists while preserving authentication", () => {
    const overdue = assessAptitudeRuntimeTransition(evidence({
      candidate: evidence().candidate && { ...evidence().candidate, nextUpdate: "2026-12-02T11:59:59Z" },
    }));
    expect(overdue.status).toBe("refused");
    expect(overdue.subStatus).toBe("LIST_OVERDUE");
    expect(overdue.authentication.preservedOutcome).toBe("PROCESS_PASSED");

    const notYetValid = assessAptitudeRuntimeTransition(evidence({
      candidate: { ...evidence().candidate, listIssueDateTime: "2026-12-02T12:00:01Z" },
    }));
    expect(notYetValid.status).toBe("refused");
    expect(notYetValid.subStatus).toBe("LOTE_PROFILE_VIOLATION");
    expect(notYetValid.freshness.notYetValid).toBe(true);
    expect(notYetValid.ambiguities).toEqual([
      expect.objectContaining({
        code: "LOTE_PROFILE_VIOLATION_VS_LOTE_NOT_YET_VALID",
        detail: expect.stringContaining("LOTE_NOT_YET_VALID"),
      }),
    ]);
    expect(status(notYetValid, "aptitude.runtime.substatus_precedence")).toBe("inconclusive");

    const exactNextUpdate = assessAptitudeRuntimeTransition(evidence({
      candidate: { ...evidence().candidate, nextUpdate: EVALUATION },
    }));
    expect(exactNextUpdate.freshness.overdue).toBe(true);
    expect(exactNextUpdate.status).toBe("refused");
    expect(exactNextUpdate.subStatus).toBe("LIST_OVERDUE");
  });
});

  it("refuses missing or unparseable candidate dates instead of passing freshness", () => {
    const missingNextUpdate = assessAptitudeRuntimeTransition(evidence({
      candidate: { ...evidence().candidate, nextUpdate: undefined },
    }));
    expect(missingNextUpdate.freshness.candidateCurrentAtEvaluation).toBe(false);
    expect(missingNextUpdate.status).toBe("refused");
    expect(missingNextUpdate.subStatus).toBe("LIST_DATETIME_MISSING_OR_INVALID");

    const garbageIssue = assessAptitudeRuntimeTransition(evidence({
      candidate: { ...evidence().candidate, listIssueDateTime: "not-a-date" },
    }));
    expect(garbageIssue.status).toBe("refused");
    expect(garbageIssue.subStatus).toBe("LIST_DATETIME_MISSING_OR_INVALID");
    expect(status(garbageIssue, "aptitude.runtime.freshness")).toBe("not_checked");
  });

describe("APTITUDE runtime rollback and content digests", () => {
  it("rejects a lower sequence and same-sequence different content, and accepts unchanged content", () => {
    const lower = assessAptitudeRuntimeTransition(evidence({
      candidate: { ...evidence().candidate, sequence: 4 },
    }));
    expect(lower.rollback.outcome).toBe("rejected_lower_sequence");
    expect(lower.status).toBe("refused");
    expect(lower.stateCommit.acceptedStateUpdated).toBe(false);

    const conflict = assessAptitudeRuntimeTransition(evidence({
      candidate: { ...evidence().candidate, sequence: 5, signedContentDigest: DIGEST("b") },
    }));
    expect(conflict.rollback.outcome).toBe("rejected_same_sequence_different_content");
    expect(conflict.status).toBe("refused");

    const unchanged = assessAptitudeRuntimeTransition(evidence({
      candidate: { ...evidence().candidate, sequence: 5, signedContentDigest: DIGEST("a") },
      stateCommit: undefined,
    }));
    expect(unchanged.rollback.outcome).toBe("unchanged_same_sequence");
    expect(unchanged.status).toBe("accepted");
    expect(unchanged.stateCommit.outcome).toBe("not_required");
  });

  it("refuses same-sequence acceptance when neither digest is comparable", () => {
    const result = assessAptitudeRuntimeTransition(evidence({
      accepted: acceptedState({ signedContentDigest: { source: "unsupported", algorithm: "sha256", limitation: "XML unsupported" } }),
      candidate: { ...evidence().candidate, sequence: 5 },
    }));
    expect(result.rollback.outcome).toBe("comparison_unsupported");
    expect(result.status).toBe("refused");
    expect(result.subStatus).toBe("CONTENT_COMPARISON_UNSUPPORTED");
  });

  it("hashes exact JWS payload octets and treats a re-signature of the same payload as equal", () => {
    const first = createTestCertificate({ commonName: "First Signer" });
    const second = createTestCertificate({ commonName: "Second Signer" });
    const payload = { LoTE: { ListAndSchemeInformation: { LoTESequenceNumber: 1 } } };
    const tokenA = signCompactJws({ alg: "ES256", iat: 1 }, payload, first);
    const tokenB = signCompactJws({ alg: "ES256", iat: 2 }, payload, second);
    const payloadBytes = Buffer.from(JSON.stringify(payload));
    const expected = createHash("sha256").update(payloadBytes).digest("hex");
    expect(lotePayloadDigest(tokenA)).toMatchObject({ source: "jws_payload_octets", algorithm: "sha256", value: expected });
    expect(lotePayloadDigest(tokenB).value).toBe(expected);
    expect(lotePayloadDigest(tokenA).value).not.toBe(createHash("sha256").update(tokenA).digest("hex"));
    expect(lotePayloadDigest(signCompactJws({ alg: "ES256", iat: 1 }, { LoTE: { ListAndSchemeInformation: { LoTESequenceNumber: 2 } } }, first)).value).not.toBe(expected);
  });

  it("derives an XML signed-content digest only from a validated supported reference", async () => {
    const xml = await readFile("test/fixtures/ts119602-pub-eaa-signed.xml", "utf8");
    const declared = "nfU7VLfLN+l2KUUQhg51QcdjTqpFGQEwrvB0c7ry8A0=";
    const supported = deriveXmlSignedContentDigest(xml, { referenceCryptographicallyValidated: true });
    expect(supported).toMatchObject({
      source: "validated_xml_reference",
      algorithm: "sha256",
      value: Buffer.from(declared, "base64").toString("hex"),
      reference: {
        transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"],
        cryptographicallyValidated: true,
      },
    });
    const unvalidated = deriveXmlSignedContentDigest(xml, { referenceCryptographicallyValidated: false });
    expect(unvalidated.source).toBe("unsupported");
    expect(unvalidated.limitation).toContain("not cryptographically validated");

    const wrongTransform = xml.replaceAll(
      "http://www.w3.org/2001/10/xml-exc-c14n#",
      "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
    );
    const unsupported = deriveXmlSignedContentDigest(wrongTransform, { referenceCryptographicallyValidated: true });
    expect(unsupported.source).toBe("unsupported");
    expect(unsupported.limitation).toContain("no substitute digest was invented");
  });
});

describe("APTITUDE runtime persistence boundaries", () => {
  it("does not update accepted state after a failed reported commit", () => {
    const result = assessAptitudeRuntimeTransition(evidence({
      stateCommit: { attempted: true, outcome: "failed", detail: "disk full" },
    }));
    expect(result.status).toBe("refused");
    expect(result.subStatus).toBe("STATE_COMMIT_FAILED");
    expect(result.stateCommit.acceptedStateUpdated).toBe(false);
  });

  it("keeps Inspector state stateless across unrelated requests", () => {
    const withState = assessAptitudeRuntimeTransition(evidence());
    expect(withState.status).toBe("accepted");
    const withoutState = assessAptitudeRuntimeTransition(evidence({ accepted: undefined, stateCommit: undefined }));
    expect(withoutState.rollback.outcome).toBe("no_prior_state");
    expect(withoutState.status).toBe("refused");
    expect(withoutState.scopeKey).toBe(runtimeScopeKey(identity()));
  });

  it("separates scopes by territory and preserves logical identity across authenticated locations", async () => {
    const store = new MemoryStore();
    const first = await applyAptitudeRuntimeTransition({ evidence: evidence({ accepted: undefined }), store });
    expect(first.status).toBe("accepted");
    const stateIt = store.snapshot(runtimeScopeKey(identity()));

    const otherTerritory = await applyAptitudeRuntimeTransition({
      evidence: evidence({
        accepted: undefined,
        candidate: {
          ...evidence().candidate,
          identity: identity({ territory: "DE" }),
          sequence: 1,
        },
      }),
      store,
    });
    expect(otherTerritory.status).toBe("accepted");
    expect(otherTerritory.scopeKey).not.toBe(first.scopeKey);
    expect(store.snapshot(runtimeScopeKey(identity()))).toEqual(stateIt);

    const relocated = assessAptitudeRuntimeTransition(evidence({
      candidate: {
        ...evidence().candidate,
        sequence: 5,
        signedContentDigest: DIGEST("a"),
        artifactLocation: "https://mirror.example.test/pid/it-v5",
      },
    }));
    expect(relocated.rollback.outcome).toBe("unchanged_same_sequence");
    expect(relocated.status).toBe("accepted");
    expect(relocated.scopeKey).toBe(runtimeScopeKey(identity()));
  });

  it("keeps archived LOTL pivots outside current freshness and high-water checks", () => {
    const result = assessAptitudeRuntimeTransition(evidence({
      candidate: {
        ...evidence().candidate,
        role: "archived_lotl_pivot",
        sequence: 1,
      },
    }));
    expect(result.status).toBe("not_applicable");
    expect(result.operational).toBe(false);
    expect(result.rollback.outcome).toBe("no_prior_state");
    expect(result.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "aptitude.runtime.archived_pivot", status: "pass", evidence: expect.objectContaining({ archivedCanSubstituteCurrent: false }) }),
    ]));
  });

  it("separates removal/withdrawal from authenticated historical evidence", () => {
    const withdrawn = assessAptitudeRuntimeTransition(evidence({
      candidate: { ...evidence().candidate, membership: "withdrawn" },
    }));
    expect(withdrawn.status).toBe("refused");
    expect(withdrawn.subStatus).toBe("LIST_WITHDRAWN");
    expect(withdrawn.membership.historicalEligibility).toBe(false);

    const historical = assessAptitudeRuntimeTransition(evidence({
      candidate: {
        ...evidence().candidate,
        membership: "removed",
        historyEntitlement: { authenticated: true, establishesEligibility: true, source: "authenticated prior TL" },
      },
    }));
    expect(historical.status).toBe("refused");
    expect(historical.subStatus).toBe("HISTORICAL_ENTITLEMENT_ONLY");
    expect(historical.membership.historicalEligibility).toBe(true);
  });

  it("persists through the store even when caller evidence has no stateCommit", async () => {
    const store = new MemoryStore();
    const result = await applyAptitudeRuntimeTransition({
      evidence: evidence({ accepted: undefined, stateCommit: undefined }),
      store,
    });
    expect(result.status).toBe("accepted");
    expect(result.stateCommit).toMatchObject({ outcome: "committed", acceptedStateUpdated: true });
    expect(store.snapshot(runtimeScopeKey(identity()))?.accepted?.sequence).toBe(6);
  });

  it("refuses accepted state from another scope and mismatched committed state", () => {
    const scopeMismatch = assessAptitudeRuntimeTransition(evidence({
      accepted: acceptedState({ identity: identity({ territory: "DE" }), sequence: 50 }),
    }));
    expect(scopeMismatch.status).toBe("refused");
    expect(scopeMismatch.subStatus).toBe("ACCEPTED_STATE_SCOPE_MISMATCH");

    const mismatchedCommit = assessAptitudeRuntimeTransition(evidence({
      stateCommit: {
        attempted: true,
        outcome: "committed",
        acceptedState: acceptedState({ sequence: 7, signedContentDigest: DIGEST("c") }),
      },
    }));
    expect(mismatchedCommit.status).toBe("refused");
    expect(mismatchedCommit.stateCommit.outcome).toBe("failed");
  });

  it("injects failed persistence, restart restoration and concurrent acceptance races", async () => {
    const failing = new MemoryStore({ failCommit: true });
    const failed = await applyAptitudeRuntimeTransition({ evidence: evidence({ accepted: undefined }), store: failing });
    expect(failed.status).toBe("refused");
    expect(failed.subStatus).toBe("STATE_COMMIT_FAILED");
    expect(failing.snapshot(runtimeScopeKey(identity()))).toBeUndefined();

    const store = new MemoryStore();
    const first = await applyAptitudeRuntimeTransition({ evidence: evidence({ accepted: undefined }), store });
    expect(first.status).toBe("accepted");
    const restored = await applyAptitudeRuntimeTransition({
      evidence: evidence({ accepted: undefined, candidate: { ...evidence().candidate, sequence: 1 } }),
      store,
    });
    expect(restored.status).toBe("refused");
    expect(restored.rollback.outcome).toBe("rejected_lower_sequence");

    const raceStore = new MemoryStore();
    const [left, right] = await Promise.all([
      applyAptitudeRuntimeTransition({ evidence: evidence({ accepted: undefined, candidate: { ...evidence().candidate, sequence: 6, signedContentDigest: DIGEST("b") } }), store: raceStore }),
      applyAptitudeRuntimeTransition({ evidence: evidence({ accepted: undefined, candidate: { ...evidence().candidate, sequence: 7, signedContentDigest: DIGEST("c") } }), store: raceStore }),
    ]);
    const statuses = [left.status, right.status].sort();
    expect(statuses).toEqual(["accepted", "refused"]);
    const refused = left.status === "refused" ? left : right;
    expect(refused.subStatus).toBe("STATE_COMMIT_CONFLICT");
    expect(raceStore.snapshot(runtimeScopeKey(identity()))?.accepted?.sequence).toBeTypeOf("number");
  });
});

describe("APTITUDE runtime result integration", () => {
  const profile = { id: "aptitude-pr135-1941b7f", requestedLoteType: "http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList" } as const;
  const auditWith = async (runtime?: AptitudeRuntimeEvidence) => {
    const content = await readFile("test/fixtures/json-lote.json", "utf8");
    return assessArtifactContent({
      content,
      source: "local-json-lote",
      contentType: "application/json",
      strict: false,
      includeJsonLoteChecks: true,
      ...(runtime ? { profile, context: { runtime } } : { context: {} }),
    });
  };
  const forAudited = (artifactSha256: string) => {
    const base = evidence();
    return evidence({ candidate: { ...base.candidate, artifactLocation: "local-json-lote", artifactSha256 } });
  };

  it("attaches the deterministic runtime result to an audit without changing strict findings", async () => {
    const sha256 = createHash("sha256").update(await readFile("test/fixtures/json-lote.json")).digest("hex");
    const withoutRuntime = await auditWith();
    const withRuntime = await auditWith(forAudited(sha256));
    expect(withRuntime.aptitudeRuntime).toMatchObject({ status: "accepted", scopeKey: runtimeScopeKey(identity()) });
    expect(status(withRuntime.aptitudeRuntime!, "aptitude.runtime.artifact_binding")).toBe("pass");
    expect(withoutRuntime.aptitudeRuntime).toBeUndefined();
    expect(withRuntime.ts119602.checks.map((entry) => [entry.id, entry.status])).toEqual(
      withoutRuntime.ts119602.checks.map((entry) => [entry.id, entry.status]),
    );
  });

  it("does not attach evidence about another list and refuses evidence about other bytes", async () => {
    expect((await auditWith(evidence())).aptitudeRuntime).toBeUndefined();

    const mismatch = (await auditWith(forAudited("f".repeat(64)))).aptitudeRuntime;
    expect(mismatch).toMatchObject({ status: "refused", subStatus: "RUNTIME_EVIDENCE_ARTIFACT_MISMATCH" });
    expect(status(mismatch!, "aptitude.runtime.artifact_binding")).toBe("fail");
  });

  it("feeds its own runtime decision into the TS 119 615 runtime axis when the 615 evidence has none", async () => {
    const sha256 = createHash("sha256").update(await readFile("test/fixtures/json-lote.json")).digest("hex");
    const accepted = (await auditWith(forAudited(sha256))).ts119615Coverage!.axes.runtimeAcceptance;
    expect(accepted).toMatchObject({ outcome: "pass", source: "inspector", usableTrustContext: true });

    const refused = (await auditWith(forAudited("f".repeat(64)))).ts119615Coverage!.axes.runtimeAcceptance;
    expect(refused).toMatchObject({ outcome: "fail", source: "inspector", usableTrustContext: false });
    expect(refused.detail).toContain("RUNTIME_EVIDENCE_ARTIFACT_MISMATCH");

    // Runtime evidence supplied inside the 615 evidence is the caller's own statement and is kept.
    const content = await readFile("test/fixtures/json-lote.json", "utf8");
    const callerStated = await assessArtifactContent({
      content,
      source: "local-json-lote",
      contentType: "application/json",
      strict: false,
      includeJsonLoteChecks: true,
      profile,
      context: {
        runtime: forAudited(sha256),
        ts119615: { target: { source: "local-json-lote" }, authentication: { runtime: { outcome: "refused", reason: "caller policy" } } },
      },
    });
    expect(callerStated.ts119615Coverage!.axes.runtimeAcceptance).toMatchObject({ outcome: "fail", source: "caller_supplied" });
  });

  const signedXml = () => readFile("test/fixtures/ts119602-pub-eaa-signed.xml", "utf8");
  const declaredXmlDigest = Buffer.from("nfU7VLfLN+l2KUUQhg51QcdjTqpFGQEwrvB0c7ry8A0=", "base64").toString("hex");
  const xmlDigest = (value: string) => ({ source: "validated_xml_reference" as const, algorithm: "sha256" as const, value });
  const auditXml = async (content: string, candidateDigest: RuntimeDigest | undefined, overrides: Partial<AptitudeRuntimeEvidence> = {}) => {
    const base = evidence();
    const runtime = evidence({
      candidate: { ...base.candidate, artifactLocation: "local-xml-lote", artifactSha256: undefined, signedContentDigest: candidateDigest },
      ...overrides,
    });
    return (await assessArtifactContent({
      content,
      source: "local-xml-lote",
      contentType: "application/xml",
      strict: false,
      includeJsonLoteChecks: true,
      profile,
      context: { runtime },
    })).aptitudeRuntime!;
  };
  const check = (result: AptitudeRuntimeAssessment, id: string) => result.checks.find((entry) => entry.id === id);

  it("binds an XML candidate digest to the Inspector's own xmlsec1-verified reference digest", async () => {
    const xml = await signedXml();
    const verified = await auditXml(xml, xmlDigest(declaredXmlDigest));
    expect(check(verified, "aptitude.runtime.artifact_binding")).toMatchObject({
      status: "pass",
      evidence: { matched: ["signedContentDigest"], auditedSignedContentDigest: { source: "validated_xml_reference", value: declaredXmlDigest } },
    });

    const otherContent = await auditXml(xml, xmlDigest("e".repeat(64)));
    expect(otherContent).toMatchObject({ status: "refused", subStatus: "RUNTIME_EVIDENCE_ARTIFACT_MISMATCH" });

    const tampered = await auditXml(xml.replace("<LoTESequenceNumber>7<", "<LoTESequenceNumber>8<"), xmlDigest(declaredXmlDigest));
    expect(check(tampered, "aptitude.runtime.artifact_binding")).toMatchObject({
      status: "not_checked",
      evidence: { matched: [], auditedSignedContentDigest: { source: "unsupported", reference: { cryptographicallyValidated: false } } },
    });
  });

  it("compares the same sequence with the Inspector's digest and never with an unconfirmed caller claim", async () => {
    const xml = await signedXml();
    const sameSequence = { accepted: acceptedState({ sequence: 6, signedContentDigest: xmlDigest(declaredXmlDigest) }) };

    const unchanged = await auditXml(xml, undefined, sameSequence);
    expect(unchanged.signedContentDigest).toEqual({ source: "inspector", digest: expect.objectContaining(xmlDigest(declaredXmlDigest)) });
    expect(unchanged.rollback.outcome).toBe("unchanged_same_sequence");
    expect(check(unchanged, "aptitude.runtime.signed_content_digest")?.status).toBe("pass");
    expect(JSON.stringify(createResultAxisBlocks()({ aptitudeRuntime: unchanged }))).toContain(
      `from inspector; validated_xml_reference ${declaredXmlDigest}`,
    );

    const tampered = await auditXml(xml.replace("<LoTESequenceNumber>7<", "<LoTESequenceNumber>8<"), xmlDigest(declaredXmlDigest), sameSequence);
    expect(tampered.signedContentDigest).toMatchObject({ source: "inspector", digest: { source: "unsupported" } });
    expect(check(tampered, "aptitude.runtime.signed_content_digest")?.status).toBe("not_checked");
    expect(tampered).toMatchObject({ status: "refused", subStatus: "CONTENT_COMPARISON_UNSUPPORTED" });
  });
});

class MemoryStore implements RuntimeStateStore {
  private readonly states = new Map<string, { accepted?: RuntimeAcceptedState; version: number }>();
  private readonly failCommit: boolean;

  constructor(options: { failCommit?: boolean } = {}) {
    this.failCommit = options.failCommit ?? false;
  }

  async read(scopeKey: string) {
    return this.states.get(scopeKey) ?? { version: 0 };
  }

  async commit(scopeKey: string, next: RuntimeAcceptedState, expectedVersion: number) {
    if (this.failCommit) return { outcome: "failed" as const, detail: "injected persistence failure" };
    const current = this.states.get(scopeKey) ?? { version: 0 };
    if (current.version !== expectedVersion) return { outcome: "conflict" as const, detail: "version changed" };
    const version = expectedVersion + 1;
    this.states.set(scopeKey, { accepted: { ...next, stateVersion: version }, version });
    return { outcome: "committed" as const, version };
  }

  snapshot(scopeKey: string) {
    return this.states.get(scopeKey);
  }
}
