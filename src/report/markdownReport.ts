import { createHash } from "node:crypto";
import type { AuditReport, CheckResult, TrustedListAuditResult } from "../types.js";
import { describeBuildRevision } from "../provenance.js";
import type { Ts119602CoverageAudit } from "../standards/ts119602Coverage.js";
import type { Ts119612CoverageAudit } from "../standards/ts119612Coverage.js";
import { createResultAxisBlocks, findingPresentation } from "./findingPresentation.js";
import type { FindingLike } from "./findingPresentation.js";

const inlineEvidenceLimit = 400;

export function renderMarkdownReport(report: AuditReport): string {
  const lines: string[] = [];
  lines.push("# WE BUILD Trusted List Audit");
  lines.push("");
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push(`Report schema: v${report.schemaVersion}`);
  lines.push(`Input: ${report.input.source}`);
  lines.push("");
  renderProvenance(lines, report);
  lines.push("## LoTL summary");
  lines.push("");
  lines.push(`- Scheme operator: ${value(report.lotl.schemeOperatorName)}`);
  lines.push(`- Scheme name: ${value(report.lotl.schemeName)}`);
  lines.push(`- LoTE type: ${value(report.lotl.loteType)}`);
  lines.push(`- Sequence number: ${value(report.lotl.sequenceNumber)}`);
  lines.push(`- Issue date: ${value(report.lotl.issueDateTime)}`);
  lines.push(`- Next update: ${value(report.lotl.nextUpdate)}`);
  lines.push(`- Total pointers: ${report.lotl.pointerCount}`);
  lines.push(`- Unique locations: ${report.lotl.uniqueLocationCount}`);
  lines.push("");
  if (report.lotlAssessment) renderResult(lines, report.lotlAssessment, "LoTL assessment");
  lines.push("## WE BUILD profile");
  lines.push("");
  lines.push(`- Recognized: ${report.weBuildProfile.recognized ? "yes" : "no"}`);
  lines.push(`- Recognition: ${report.weBuildProfile.recognitionReasons.join("; ") || "none"}`);
  lines.push(`- List types: ${countSummary(report.weBuildProfile.listTypeCounts)}`);
  lines.push(`- Declared roles: ${countSummary(report.weBuildProfile.roleCounts)}`);
  if (report.weBuildProfile.observedRoleCounts) lines.push(`- Observed roles: ${countSummary(report.weBuildProfile.observedRoleCounts)}`);
  lines.push(`- MIME mismatches: ${report.weBuildProfile.pointerConsistency.declaredMimeMismatches}; duplicate pointers: ${report.weBuildProfile.pointerConsistency.duplicateLocations}; missing ServiceDigitalIdentities: ${report.weBuildProfile.pointerConsistency.pointersMissingServiceDigitalIdentities}; missing LoTEQualifiers: ${report.weBuildProfile.pointerConsistency.pointersMissingQualifiers}`);
  lines.push("");
  lines.push("## Fixture readiness");
  lines.push("");
  lines.push(`- Can this trust-list bundle be used as a wallet trust fixture? ${report.fixtureReadiness.usableForWalletTrustFixture ? "Yes" : "No"}`);
  lines.push(`- Verdict: ${report.fixtureReadiness.verdict}`);
  if (report.fixtureReadiness.rpacChain) {
    lines.push(`- RPAC/WRPAC chain: structurally valid=${report.fixtureReadiness.rpacChain.chainStructurallyValid}; trusted by candidate TL/LoTE anchor=${report.fixtureReadiness.rpacChain.trustedByTlLote}`);
  }
  lines.push(`- Caveats: ${report.fixtureReadiness.caveats.join("; ") || "none"}`);
  lines.push("");
  for (const fixtureCheck of report.fixtureReadiness.checks) {
    const evidence = fixtureCheck.evidence === undefined ? "" : ` Evidence: \`${shortJson(fixtureCheck.evidence)}\``;
    lines.push(`- **${fixtureCheck.id}** (${fixtureCheck.status}): ${fixtureCheck.message}${evidence}`);
  }
  lines.push("");
  lines.push("## FCAF trusted_authorities fixture readiness");
  lines.push("");
  lines.push("| Scenario | Status | Missing prerequisites |");
  lines.push("|---|---|---|");
  for (const scenario of report.fcafTrustedAuthorities.scenarios) {
    lines.push(`| ${scenario.id} | ${scenario.status} | ${escapeCell(scenario.missingPrerequisites.join("; ") || "none")} |`);
  }
  lines.push("");
  lines.push("## Negative fixture descriptors");
  lines.push("");
  lines.push("| Descriptor | Status | Missing prerequisites |");
  lines.push("|---|---|---|");
  for (const descriptor of report.negativeFixtureDescriptors) {
    lines.push(`| ${descriptor.id} | ${descriptor.status} | ${escapeCell(descriptor.missingPrerequisites.join("; ") || "none")} |`);
  }
  lines.push("");
  lines.push("## Summary");
  lines.push("");
  lines.push("| # | Artifact ID | Source | Detected artifact | TS 119 612 | TS 119 602 | WE BUILD | EUDI role | TS 119 612 level | TS 119 602 level |");
  lines.push("|---:|---|---|---|---|---|---|---|---|---|");
  for (const result of report.results) {
    lines.push(
      `| ${result.index} | ${result.id} | ${escapeCell(result.source)} | ${result.detected.artifactKind} (${result.detected.format}) | ${result.standardApplicability.ts119612} | ${result.standardApplicability.ts119602} | ${result.standardApplicability.weBuildProfile} | ${result.standardApplicability.eudiTrustRole} | ${result.ts119612.conformanceLevel} | ${result.ts119602.conformanceLevel} |`,
    );
  }

  for (const result of report.results) {
    renderResult(lines, result);
  }

  return `${lines.join("\n")}\n`;
}

function renderProvenance(lines: string[], report: AuditReport): void {
  lines.push("## Provenance");
  lines.push("");
  lines.push(`- Tool: ${report.tool.name} ${report.tool.version}`);
  lines.push(`- Build revision: ${report.provenance?.tool ? describeBuildRevision(report.provenance.tool) : "not recorded in this report"}`);
  lines.push(`- Assessment time: ${report.provenance?.assessmentTime ?? report.generatedAt}`);
  const standards = report.provenance?.standards ?? [];
  for (const profile of report.provenance?.applicationProfiles ?? []) {
    lines.push(
      `- Available opt-in application profile: ${profile.id} at source revision ${profile.sourceRevision} (${profile.sourceState.replace("_", " ")}, not a released standard); applied only to results that selected it`,
    );
  }
  if (standards.length === 0) {
    lines.push("- Available standard bundles: not recorded in this report");
    lines.push("");
    return;
  }
  lines.push("- Available standard bundles (each result's standard applicability records which ones applied):");
  for (const standard of standards) {
    lines.push(`- ${standard.standard} ${standard.version}: profiles ${standard.profiles.join(", ") || "none"}`);
    if (standard.schemas.length === 0) {
      lines.push("  - Pinned schema provenance: not available");
      continue;
    }
    for (const schema of standard.schemas) {
      lines.push(
        `  - ${schema.binding.toUpperCase()} schema ${schema.sourcePath}; SHA-256 ${schema.sha256}; source ${value(schema.sourceRepository)} ${value(schema.sourceTag)} ${value(schema.sourceCommit)}`,
      );
    }
  }
  lines.push("");
}

function renderResult(lines: string[], result: TrustedListAuditResult, heading?: string): void {
  lines.push("");
  lines.push(`## ${heading ?? `${result.index}. ${result.location}`}`);
  lines.push("");
  lines.push(`- Result ID: ${result.id}`);
  lines.push(`- Source: ${result.source}`);
  lines.push(`- Declared LoTE type: ${value(result.declared.loteType)}`);
  lines.push(`- Declared MIME type: ${value(result.declared.mimeType)}`);
  lines.push(`- Scheme operator: ${value(result.declared.schemeOperatorName)}`);
  lines.push(`- Scheme territory: ${value(result.declared.schemeTerritory)}`);
  lines.push(`- Fetch status: ${result.fetch.attempted ? fetchStatus(result) : "not attempted"}`);
  lines.push(`- Detected artifact: ${result.detected.artifactKind} (${result.detected.format})`);
  lines.push(`- TS 119 602 classification: data model=${result.ts119602Classification.dataModel}; binding=${result.ts119602Classification.binding} (${result.ts119602Classification.bindingStatus}); profile=${result.ts119602Classification.profile} (${result.ts119602Classification.profileStatus})`);
  lines.push(`- TS 119 602 classification reasons: ${result.ts119602Classification.reasons.join("; ")}`);
  lines.push(`- SHA-256: ${value(result.fetch.sha256)}`);
  lines.push(`- Standard applicability: TS 119 612=${result.standardApplicability.ts119612}; TS 119 602=${result.standardApplicability.ts119602}; WE BUILD=${result.standardApplicability.weBuildProfile}; EUDI trust role=${result.standardApplicability.eudiTrustRole}`);
  renderReferenceProfile(lines, "EUDI RI TS 119 612 reference profile", result.referenceProfiles.eudiRiTs119612);
  renderReferenceProfile(lines, "WE BUILD TS 119 612 reference profile", result.referenceProfiles.weBuildTs119612);
  renderStandardAssessment(lines, "ETSI TS 119 612", result.ts119612);
  renderTs119612Coverage(lines, result.ts119612Coverage);
  renderStandardAssessment(lines, "ETSI TS 119 602", result.ts119602);
  renderTs119602Coverage(lines, result.ts119602Coverage);
  renderResultAxes(lines, result);
  renderAptitudeTrustContext(lines, result.aptitudeTrustContext);
  renderTs119615Coverage(lines, result.ts119615Coverage);
  renderAptitudeRuntime(lines, result.aptitudeRuntime);
  renderMetadata(lines, result);
  renderCertificateEvidence(lines, result);
}

function renderResultAxes(lines: string[], result: TrustedListAuditResult): void {
  // The trust-context, TS 119 615 and runtime blocks have their own detailed
  // Markdown renderers below; only the pilot profile axis uses this generic path.
  for (const block of createResultAxisBlocks()(result as unknown as Record<string, unknown>).filter((item) => item.axis === "profile")) {
    lines.push("");
    lines.push(`### ${block.title} — separate result axis`);
    lines.push("");
    lines.push(`_${block.statement}_`);
    lines.push("");
    lines.push(`- Axis status: ${block.status}`);
    for (const detail of block.details) lines.push(`- ${detail.label}: ${detail.value}`);
    if (block.limitations.length > 0) lines.push(`- Axis limitations: ${block.limitations.join("; ")}`);
    renderFindingSections(lines, block.checks);
  }
}

function renderAptitudeTrustContext(
  lines: string[],
  assessment: TrustedListAuditResult["aptitudeTrustContext"],
): void {
  if (!assessment) return;
  lines.push("");
  lines.push("### APTITUDE scoped trust context (independent axes)");
  lines.push("");
  lines.push(`- Scope: profile=${assessment.profileId}; type=${assessment.target.requestedLoteType}; territory=${assessment.target.territory}; source=${assessment.target.source}; discovery=${assessment.discovery}`);
  for (const [name, axis] of Object.entries(assessment.axes)) {
    lines.push(`- ${name}: ${axis.outcome} (authority=${axis.authority}); ${axis.detail}`);
  }
  lines.push(`- OJA authenticated: ${assessment.bootstrap.ojaAuthenticated ? "yes" : "no"}; conclusion=${assessment.bootstrap.conclusion}; ${assessment.bootstrap.detail}`);
  const publication = assessment.bootstrap.publication;
  lines.push(`- OJA publication: ${publication.outcome}; pinned=${value(publication.pinnedSha256)}; captured=${value(publication.observedSha256)}; ${publication.detail}`);
  lines.push(`- PROCESS result: ${assessment.processResult.status}${assessment.processResult.subStatus ? ` (${assessment.processResult.subStatus})` : ""}`);
  lines.push(`- Path result: ${assessment.pathResult.outcome} (${assessment.pathResult.source}); ${assessment.pathResult.detail}`);
  lines.push(`- Credential validity: ${assessment.credentialValidity.outcome} (${assessment.credentialValidity.source}); ${assessment.credentialValidity.detail}`);
  lines.push(`- Pilot/institutional authority: ${assessment.pilotAuthority}`);
  lines.push(`- Roles: root=${value(assessment.roles.rootSigner?.subject)}; list=${value(assessment.roles.listSigner?.subject)}; service=${value(assessment.roles.serviceIdentity?.subject)}`);
  for (const limitation of assessment.limitations) lines.push(`- Limitation: ${limitation}`);
  renderFindingSections(lines, assessment.checks);
}

function renderTs119615Coverage(
  lines: string[],
  assessment: TrustedListAuditResult["ts119615Coverage"],
): void {
  if (!assessment) return;
  lines.push("");
  lines.push("### ETSI TS 119 615 V1.4.1 consumption coverage (separate from strict ETSI findings)");
  lines.push("");
  lines.push(`- Selected edition: ${assessment.editionPins.selectedEdition}; WE BUILD contract: ${assessment.editionPins.weBuildContract.version} (separate; substitution=${assessment.editionPins.substitution})`);
  lines.push(`- Input: listOnly=${assessment.input.listOnly}; services=${assessment.input.serviceCount}; caller credential evidence=${assessment.input.callerCredentialEvidence}; attestation present=${assessment.input.attestationPresent}`);
  lines.push(`- Ledger: total=${assessment.ledger.total}; implemented=${assessment.ledger.implemented}; partial=${assessment.ledger.partial}; missing input=${assessment.ledger.missingInput}; not implemented=${assessment.ledger.notImplemented}`);
  lines.push(`- Authentication: outcome=${assessment.axes.authentication.outcome}; LOTL Status/Sub-Status=${value(assessment.axes.authentication.lotl.status)}/${value(assessment.axes.authentication.lotl.subStatus)}; TL Status/Sub-Status=${value(assessment.axes.authentication.tl.status)}/${value(assessment.axes.authentication.tl.subStatus)}; warnings=${assessment.axes.authentication.warnings.join(", ") || "none"}`);
  lines.push(`- Runtime acceptance: ${assessment.axes.runtimeAcceptance.outcome}; usable trust context=${assessment.axes.runtimeAcceptance.usableTrustContext ? "yes" : "no"}; ${assessment.axes.runtimeAcceptance.detail}`);
  lines.push(`- Service matching: ${assessment.axes.serviceMatching.outcome} (mode=${assessment.axes.serviceMatching.mode}); direct identity is separate from a CA path`);
  lines.push(`- Service eligibility: ${assessment.axes.serviceEligibility.outcome}; ${assessment.axes.serviceEligibility.detail}`);
  lines.push(`- QEAA determination: ${assessment.axes.qeaaDetermination.outcome} (pilotOnly=${assessment.axes.qeaaDetermination.pilotOnly}; historicalEntitlement=${assessment.axes.qeaaDetermination.historicalEntitlement}); ${assessment.axes.qeaaDetermination.detail}`);
  lines.push(`- Credential validity: ${assessment.axes.credentialValidity.outcome} (${assessment.axes.credentialValidity.source ?? "not available"}); ${assessment.axes.credentialValidity.detail}`);
  lines.push(`- Pilot/institutional authority: ${assessment.axes.pilotAuthority}`);
  lines.push("");
  lines.push("| Requirement | Clause/procedure | Status | Evidence scope | Test pointers |");
  lines.push("|---|---|---|---|---|");
  for (const requirement of assessment.requirements) {
    lines.push(`| ${requirement.requirementId} | ${requirement.clause} / ${escapeCell(requirement.procedure)} | ${requirement.status} | ${requirement.evidenceScope} | ${escapeCell(requirement.testPointers.join("; "))} |`);
  }
  lines.push("");
  lines.push(`External credential verifier boundary fixture: ${assessment.externalCredentialVerifierContract.boundaryFixture}`);
  for (const limitation of assessment.limitations) lines.push(`- Limitation: ${limitation}`);
  renderFindingSections(lines, assessment.checks);
}

function renderAptitudeRuntime(
  lines: string[],
  assessment: TrustedListAuditResult["aptitudeRuntime"],
): void {
  if (!assessment) return;
  lines.push("");
  lines.push("### APTITUDE runtime freshness and rollback (caller-supplied evidence)");
  lines.push("");
  lines.push(`- Scope: ${assessment.scope.logicalListId} (profile=${value(assessment.scope.profileId)}; type=${assessment.scope.listType}; territory=${value(assessment.scope.territory)}; requested=${value(assessment.scope.requestedType)})`);
  lines.push(`- Result: ${assessment.status}${assessment.subStatus ? ` (${assessment.subStatus})` : ""}; operational=${assessment.operational ? "yes" : "no"}`);
  lines.push(`- Refresh: required=${assessment.refresh.required}; reasons=${assessment.refresh.reasons.join(", ") || "none"}; attempted=${assessment.refresh.attempted}; outcome=${assessment.refresh.outcome}; nextDue=${value(assessment.refresh.nextDueAt)}`);
  lines.push(`- Freshness: evaluation=${assessment.freshness.evaluationTime}; overdue=${assessment.freshness.overdue}; notYetValid=${assessment.freshness.notYetValid}; currentAtEvaluation=${assessment.freshness.candidateCurrentAtEvaluation}`);
  const digest = assessment.signedContentDigest.digest;
  lines.push(`- Signed-content digest: from ${assessment.signedContentDigest.source}; ${value(digest?.source)} ${value(digest?.value ?? digest?.limitation)}`);
  lines.push(`- Rollback: ${assessment.rollback.outcome}; acceptedSequence=${value(assessment.rollback.acceptedSequence)}; candidateSequence=${assessment.rollback.candidateSequence}; ${assessment.rollback.detail}`);
  lines.push(`- State commit: ${assessment.stateCommit.outcome}; acceptedStateUpdated=${assessment.stateCommit.acceptedStateUpdated}; ${assessment.stateCommit.detail}`);
  lines.push(`- Membership: ${assessment.membership.state}; historicalEligibility=${assessment.membership.historicalEligibility}; ${assessment.membership.detail}`);
  lines.push(`- Authentication preserved: ${value(assessment.authentication.preservedOutcome)} (caller-supplied evidence; not independently observed)`);
  lines.push(`- Evidence provenance: ${assessment.evidenceProvenance.observedBy}; source=${assessment.evidenceProvenance.source}; origin=${assessment.evidenceProvenance.origin}`);
  for (const ambiguity of assessment.ambiguities) lines.push(`- Specification ambiguity: ${ambiguity.code}; ${ambiguity.detail}`);
  for (const limitation of assessment.limitations) lines.push(`- Limitation: ${limitation}`);
  renderFindingSections(lines, assessment.checks);
}

function renderTs119602Coverage(lines: string[], audit: Ts119602CoverageAudit | undefined): void {
  if (!audit) return;
  lines.push("### ETSI TS 119 602 ledger coverage");
  lines.push("");
  lines.push(`- Selection: binding=${audit.selection.binding} (${audit.selection.bindingStatus}); profile=${audit.selection.profile} (${audit.selection.profileStatus}); scheme mode=${audit.selection.schemeMode}`);
  lines.push(`- Ledger families: ${audit.ledger.total}; applicable: ${audit.ledger.applicable}; not applicable: ${audit.ledger.notApplicable}`);
  lines.push(`- Applicable implementation: implemented=${audit.ledger.implemented}; partial=${audit.ledger.partial}; not implemented=${audit.ledger.notImplemented}`);
  lines.push(`- Applicable implemented results: conclusive=${audit.applicableImplemented.conclusive}; non-conclusive=${audit.applicableImplemented.nonConclusive}`);
  lines.push(`- Complete-verdict eligible: ${audit.completeVerdictEligible ? "yes" : "no"}`);
  lines.push("");
  lines.push("| Requirement | Applicability | Implementation | Evidence scope | Outcome | Observed findings |");
  lines.push("|---|---|---|---|---|---|");
  for (const requirement of audit.requirements) {
    const observed = requirement.observedFindings
      .map((finding) => `${finding.id}=${finding.status}`)
      .join("; ") || "none";
    lines.push(`| ${requirement.requirementId} | ${requirement.applicability} | ${requirement.implementationStatus} | ${requirement.evidenceScope} | ${requirement.outcome} | ${escapeCell(observed)} |`);
  }
  lines.push("");
}

function renderTs119612Coverage(lines: string[], audit: Ts119612CoverageAudit | undefined): void {
  if (!audit) return;
  lines.push("### ETSI TS 119 612 ledger coverage");
  lines.push("");
  lines.push(`- Ledger families: ${audit.ledger.total}; applicable: ${audit.ledger.applicable}; not applicable: ${audit.ledger.notApplicable}`);
  lines.push(`- Applicable implementation: implemented=${audit.ledger.implemented}; partial=${audit.ledger.partial}; not implemented=${audit.ledger.notImplemented}`);
  lines.push(`- Applicable implemented results: conclusive=${audit.applicableImplemented.conclusive}; non-conclusive=${audit.applicableImplemented.nonConclusive}`);
  lines.push(`- Complete-verdict eligible: ${audit.completeVerdictEligible ? "yes" : "no"}`);
  lines.push("");
  lines.push("| Requirement | Applicability | Implementation | Evidence scope | Outcome | Observed findings |");
  lines.push("|---|---|---|---|---|---|");
  for (const requirement of audit.requirements) {
    const observed = requirement.observedFindings
      .map((finding) => `${finding.id}=${finding.status}`)
      .join("; ") || "none";
    lines.push(`| ${requirement.requirementId} | ${requirement.applicability} | ${requirement.implementationStatus} | ${requirement.evidenceScope} | ${requirement.outcome} | ${escapeCell(observed)} |`);
  }
  lines.push("");
}

function renderReferenceProfile(
  lines: string[],
  title: string,
  assessment: TrustedListAuditResult["referenceProfiles"]["eudiRiTs119612"],
): void {
  lines.push("");
  lines.push(`### ${title}`);
  lines.push("");
  lines.push(`- Applicability: ${assessment.applicability}`);
  lines.push(`- Recognized: ${assessment.recognized ? "yes" : "no"}`);
  lines.push(`- Recognition: ${assessment.recognitionReasons.join("; ") || "none"}`);
  lines.push(`- Observed EUDI roles: ${assessment.observedRoles.join(", ") || "none"}`);
  lines.push("");
  renderFindingSections(lines, assessment.checks);
}

function renderStandardAssessment(
  lines: string[],
  title: string,
  assessment: TrustedListAuditResult["ts119612"],
): void {
  lines.push("");
  lines.push(`### ${title} assessment`);
  lines.push("");
  lines.push(`- Applicability: ${assessment.applicable ? "applicable" : "not applicable"}`);
  lines.push(`- Conformance level: ${assessment.conformanceLevel}`);
  lines.push(`- Score: ${value(assessment.score)}`);
  lines.push("");
  renderFindingSections(lines, assessment.checks);
}

function renderCertificateEvidence(lines: string[], result: TrustedListAuditResult): void {
  lines.push("### Certificate evidence");
  lines.push("");
  const certificates = result.extracted?.certificates ?? [];
  if (certificates.length === 0) {
    lines.push("- None");
    lines.push("");
    return;
  }
  certificates.forEach((certificate, index) => {
    lines.push(`- ${index + 1}. Source: ${certificate.source}; subject: ${value(certificate.subject)}; issuer: ${value(certificate.issuer)}; serial: ${value(certificate.serialNumber)}; valid from: ${value(certificate.notBefore)}; valid to: ${value(certificate.notAfter)}; valid at assessment: ${value(certificate.validAtAssessmentTime)}; SHA-256: ${value(certificate.fingerprintSha256)}`);
  });
  lines.push("");
}

export function renderFindingSectionsMarkdown(checks: CheckResult[]): string {
  const lines: string[] = [];
  appendFindingSections(lines, checks);
  return lines.join("\n");
}

function renderFindingSections(lines: string[], checks: readonly FindingLike[]): void {
  appendFindingSections(lines, checks);
}

function appendFindingSections(lines: string[], checks: readonly FindingLike[]): void {
  const summary = findingPresentation.summarize(checks);
  lines.push(`- Check records: ${summary.total}`);
  lines.push(
    `- Unresolved (Not checked + Inconclusive + Unsupported + unrecognised; excludes Not applicable): ${summary.unresolved}`,
  );
  lines.push("");
  if (checks.length === 0) {
    lines.push("- None");
    lines.push("");
    return;
  }
  for (const presentation of summary.statuses) {
    const matching = checks.filter((check) => check.status === presentation.status);
    if (matching.length === 0) continue;
    lines.push(`### ${presentation.label} (${matching.length})`);
    lines.push("");
    lines.push(`_${presentation.definition}_`);
    lines.push("");
    for (const check of matching) {
      const explanation = findingPresentation.explain(check);
      let evidence = "";
      if (check.evidence !== undefined) {
        const record = typeof check.evidence === "string" ? check.evidence : JSON.stringify(check.evidence);
        const text = record ?? String(check.evidence);
        if (text.length <= inlineEvidenceLimit) {
          evidence = ` Evidence: \`${text.replaceAll("`", "\\`").replace(/\n/g, " ")}\``;
        } else {
          const digest = createHash("sha256").update(text).digest("hex");
          evidence = ` Evidence: omitted from Markdown (${text.length} characters; SHA-256 ${digest}); the complete value is in the JSON report.`;
        }
      }
      const severity = check.severity ? `; ${check.severity}` : "";
      lines.push(`- **${check.id}** (${check.status}${severity}): ${check.message}${evidence}`);
      if (findingPresentation.explains(check)) {
        lines.push(`  - Tests: ${explanation.whatItTests}`);
        lines.push(`  - Why: ${explanation.why}`);
        lines.push(`  - Action or evidence needed: ${explanation.action}`);
        lines.push(`  - Source: ${explanation.source}`);
        lines.push(`  - Implementation: ${implementationLabel(explanation.implementationStatus)}`);
        if (explanation.implementationNote) lines.push(`  - Note: ${explanation.implementationNote}`);
      }
      for (const axis of explanation.axes) {
        lines.push(`  - Result axis ${axis.axis}: ${axis.label}${axis.detail ? ` — ${axis.detail}` : ""}`);
      }
    }
    lines.push("");
  }
}

function implementationLabel(status: "implemented" | "not_implemented" | "unknown"): string {
  if (status === "not_implemented") return "Rule not implemented by the Inspector";
  if (status === "implemented") return "Rule implemented";
  return "Implementation status not asserted";
}

function renderMetadata(lines: string[], result: TrustedListAuditResult): void {
  lines.push("### Extracted metadata");
  lines.push("");
  if (!result.extracted) {
    lines.push("- None");
    lines.push("");
    return;
  }
  const entries: Array<[string, unknown]> = [
    ["TSL version identifier", result.extracted.tslVersionIdentifier],
    ["TSL sequence number", result.extracted.tslSequenceNumber],
    ["TSL type", result.extracted.tslType],
    ["Scheme operator name", result.extracted.schemeOperatorName?.join("; ")],
    ["Scheme name", result.extracted.schemeName?.join("; ")],
    ["Scheme territory", result.extracted.schemeTerritory],
    ["Status determination approach", result.extracted.statusDeterminationApproach],
    ["List issue date", result.extracted.listIssueDateTime],
    ["Next update", result.extracted.nextUpdate],
    ["Distribution points", result.extracted.distributionPoints?.join("; ")],
    ["Trust service providers", result.extracted.trustServiceProviderCount],
    ["Services", result.extracted.serviceCount],
    ["Certificates", result.extracted.certificates?.length],
  ];
  for (const [name, item] of entries) {
    if (item !== undefined && item !== "") lines.push(`- ${name}: ${value(item)}`);
  }
  if (result.extracted.jsonLote) {
    lines.push(`- JSON LoTE metadata: \`${shortJson(result.extracted.jsonLote)}\``);
  }
  lines.push("");
}

function fetchStatus(result: TrustedListAuditResult): string {
  if (!result.fetch.ok) return `failed (${value(result.fetch.error)})`;
  return `ok (${result.fetch.status} ${value(result.fetch.statusText)}, ${value(result.fetch.durationMs)} ms)`;
}

function value(value: unknown): string {
  if (value === undefined || value === null || value === "") return "not available";
  return String(value);
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function shortJson(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 240 ? `${text.slice(0, 237)}...` : text;
}

function countSummary(counts: Record<string, number>): string {
  const entries = Object.entries(counts);
  return entries.length === 0 ? "none" : entries.map(([name, count]) => `${name}=${count}`).join(", ");
}
