import type { CheckResult } from "../types.js";

/**
 * One presentation model for check outcomes. The browser script embeds this
 * factory (see src/api/auditUi.ts) so the screen, Markdown reports and any
 * later export render the same labels, definitions and explanations.
 */

export interface FindingAxisValue {
  axis: string;
  status: string;
  label: string;
  detail?: string;
}

export interface FindingAxisDefinition {
  id: string;
  label: string;
  description: string;
}

export interface FindingLike {
  id?: string;
  category?: string;
  status: string;
  severity?: string;
  message?: string;
  evidence?: unknown;
  /** Separate result axes, for example strict profile versus a named pilot profile. */
  axes?: FindingAxisValue[];
}

export interface FindingStatusPresentation {
  status: string;
  label: string;
  plural: string;
  chipLabel: string;
  definition: string;
  tone: "fail" | "warn" | "pass" | "neutral" | "unknown";
  unresolved: boolean;
  known: boolean;
}

export interface FindingSummary {
  total: number;
  byStatus: Record<string, number>;
  statuses: FindingStatusPresentation[];
  unresolved: number;
  unresolvedStatuses: FindingStatusPresentation[];
  unresolvedDefinition: string;
}

export type FindingImplementationStatus = "implemented" | "not_implemented" | "unknown";

export interface FindingExplanation {
  whatItTests: string;
  why: string;
  action: string;
  source: string;
  implementationStatus: FindingImplementationStatus;
  implementationNote: string;
  axes: FindingAxisValue[];
}

export interface FindingPresentation {
  statuses: FindingStatusPresentation[];
  axes: FindingAxisDefinition[];
  presentStatus(status: string): FindingStatusPresentation;
  summarize(checks: readonly FindingLike[]): FindingSummary;
  matches(check: FindingLike, filter: string): boolean;
  explain(check: FindingLike): FindingExplanation;
}

/**
 * Self-contained so the browser can embed the compiled function source. Keep
 * this function free of imports, template literals and outer-scope helpers.
 */
export function createFindingPresentation(): FindingPresentation {
  const statuses: FindingStatusPresentation[] = [
    {
      status: "fail",
      label: "Failed",
      plural: "Failed",
      chipLabel: "fail",
      definition: "A required rule was assessed and failed. This is a definite adverse result, not unfinished work.",
      tone: "fail",
      unresolved: false,
      known: true,
    },
    {
      status: "warn",
      label: "Warning",
      plural: "Warnings",
      chipLabel: "warn",
      definition: "A rule was assessed with a non-fatal deviation or a documented limitation.",
      tone: "warn",
      unresolved: false,
      known: true,
    },
    {
      status: "pass",
      label: "Passed",
      plural: "Passed",
      chipLabel: "pass",
      definition: "A rule was assessed and met.",
      tone: "pass",
      unresolved: false,
      known: true,
    },
    {
      status: "not_applicable",
      label: "Not applicable",
      plural: "Not applicable",
      chipLabel: "not applicable",
      definition: "A completed applicability decision: the rule or optional component does not apply to this artifact or the selected profile. No validation work is outstanding.",
      tone: "neutral",
      unresolved: false,
      known: true,
    },
    {
      status: "not_checked",
      label: "Not checked",
      plural: "Not checked",
      chipLabel: "not checked",
      definition: "The check was not completed because required evidence, trust configuration, policy or context was absent. This is not evidence that the rule passed or failed.",
      tone: "neutral",
      unresolved: true,
      known: true,
    },
    {
      status: "inconclusive",
      label: "Inconclusive",
      plural: "Inconclusive",
      chipLabel: "inconclusive",
      definition: "Evidence was extracted but the locally asserted rules cannot decide the outcome. This is neither a failure nor a pass.",
      tone: "warn",
      unresolved: true,
      known: true,
    },
    {
      status: "unsupported",
      label: "Unsupported",
      plural: "Unsupported",
      chipLabel: "unsupported",
      definition: "The Inspector has no implemented rule for this outcome, or the artifact uses an unsupported feature. A missing finding is not a pass.",
      tone: "neutral",
      unresolved: true,
      known: true,
    },
  ];

  const axes: FindingAxisDefinition[] = [
    {
      id: "status",
      label: "Check status",
      description: "The machine outcome for one check record. It is never converted into a pass.",
    },
    {
      id: "profile",
      label: "Profile",
      description: "Reserved for separate strict-ETSI and named pilot-profile results. A pilot pass must not erase a strict deviation.",
    },
    {
      id: "authentication",
      label: "Source authentication",
      description: "Reserved for source-authentication output, which is separate from runtime acceptance and service eligibility.",
    },
    {
      id: "runtime",
      label: "Runtime acceptance",
      description: "Reserved for runtime acceptance and service eligibility, which can refuse a list that authenticated with a warning.",
    },
  ];

  const unresolvedDefinition =
    "Unresolved = Not checked + Inconclusive + Unsupported + unrecognised statuses. It excludes Not applicable (a completed decision), Passed, Failed and Warnings. These are check records, not independent defects.";

  function humanize(value: string): string {
    return value
      .split(/[._-]+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  }

  function presentStatus(status: string): FindingStatusPresentation {
    const key = String(status || "unknown");
    for (const item of statuses) if (item.status === key) return item;
    const label = humanize(key);
    return {
      status: key,
      label,
      plural: label,
      chipLabel: key.replaceAll("_", " "),
      definition: "The Inspector does not recognise this status. It is shown unchanged and is not counted as passed.",
      tone: "unknown",
      unresolved: true,
      known: false,
    };
  }

  function summarize(checks: readonly FindingLike[]): FindingSummary {
    const byStatus: Record<string, number> = {};
    for (const check of checks) {
      const key = check.status || "unknown";
      byStatus[key] = (byStatus[key] || 0) + 1;
    }
    const present: FindingStatusPresentation[] = [];
    for (const item of statuses) if (byStatus[item.status]) present.push(item);
    for (const key of Object.keys(byStatus)) {
      if (!statuses.some((item) => item.status === key)) present.push(presentStatus(key));
    }
    const unresolvedStatuses = present.filter((item) => item.unresolved && byStatus[item.status]);
    const unresolved = unresolvedStatuses.reduce((total, item) => total + (byStatus[item.status] || 0), 0);
    return {
      total: checks.length,
      byStatus,
      statuses: present,
      unresolved,
      unresolvedStatuses,
      unresolvedDefinition,
    };
  }

  function matches(check: FindingLike, filter: string): boolean {
    if (!filter) return true;
    if (filter === "__unresolved") return presentStatus(check.status).unresolved;
    return check.status === filter;
  }

  function explanation(
    whatItTests: string,
    why: string,
    action: string,
    source: string,
    implementationStatus: FindingImplementationStatus,
    implementationNote: string,
    check: FindingLike,
  ): FindingExplanation {
    return {
      whatItTests,
      why,
      action,
      source,
      implementationStatus,
      implementationNote,
      axes: Array.isArray(check.axes) ? check.axes : [],
    };
  }

  function explain(check: FindingLike): FindingExplanation {
    const id = String(check.id || "");
    const message = String(check.message || "No machine message was recorded.");
    const category = String(check.category || "uncategorised");

    if (id === "signature.signer_trust") {
      return explanation(
        "Whether the signature signer is authorised by a separately supplied trusted signer set (generic signature evidence).",
        "No explicit trusted signer certificate set was supplied. Embedded KeyInfo/X.509 material is evidence, not a trust decision.",
        "The list operator or relying party supplies separately trusted signer fingerprints or anchors where appropriate; the Inspector can also accept scoped signer-trust configuration.",
        "Generic signer-trust rule signature.signer_trust. It overlaps the TS 119 612-specific ts119612.signature.signer_trust check.",
        "implemented",
        "The rule runs when trusted signer configuration is supplied; this result is a missing-context outcome. It overlaps the TS-specific check as one signer-authorisation limitation.",
        check,
      );
    }
    if (id === "ts119612.signature.signer_trust") {
      return explanation(
        "Whether the TLSO signer is authorised under the TS 119 612-specific signer-trust rule, using separate anchors rather than embedded KeyInfo.",
        "No separate trusted fingerprint or certificate-path anchor was supplied. KeyInfo is evidence, not a trust decision.",
        "Supply separately trusted signer fingerprints or anchors. This record does not require a second distinct fix from generic signature.signer_trust.",
        "ETSI TS 119 612 signer-trust requirements (ts119612.signature.signer_trust); coverage family ts119612.signature.signer_trust. This check overlaps generic signature.signer_trust.",
        "implemented",
        "This check overlaps generic signature.signer_trust. Both records describe one signer-authorisation limitation, not two independent defects.",
        check,
      );
    }
    if (id === "fetch.url" && check.status === "fail") {
      return explanation(
        "Whether the TrustedList could be retrieved from its URL.",
        message,
        "Check the URL, network reachability and server availability; upload local content if appropriate. No certificate evidence is implied by a fetch failure.",
        "TrustedList retrieval rule fetch.url.",
        "implemented",
        "The fetch check ran; the remote source could not be reached.",
        check,
      );
    }
    if (id === "ts119612.signature.algorithm_policy") {
      return explanation(
        "Whether the signature algorithm and key meet the selected ETSI TS 119 312 usable-key policy snapshot.",
        "No explicit ETSI TS 119 312 policy snapshot was selected or resolved, so no algorithm-policy verdict was invented.",
        "Select or supply the applicable TS 119 312 policy snapshot and implement its resolution in the Inspector. This is policy and coverage work, not necessarily a fault in the list.",
        "ETSI TS 119 312 usable-key policy referenced by ETSI TS 119 612; coverage family ts119612.signature.algorithm.",
        "not_implemented",
        "The policy resolver is not implemented. Absence of a verdict is not a pass.",
        check,
      );
    }
    if (id === "ts119612.signature.certificate_path") {
      return explanation(
        "Whether the signer certificate chains to independently supplied trust anchors.",
        "No separate trust anchors were supplied. A mathematically correct signature does not by itself establish an authorised certificate path.",
        "Supply independent trust anchors through operator or Inspector trust configuration.",
        "ETSI TS 119 612 signature certificate-path requirements; coverage family ts119612.signature.certificate_profile.",
        "implemented",
        "The path rule runs only with separate anchors; embedded KeyInfo is not promoted to a trust anchor.",
        check,
      );
    }
    if (id === "ts119612.signature.revocation") {
      return explanation(
        "Whether the signer certificate was revoked, using explicitly supplied revocation evidence and an evaluation policy.",
        "No explicit revocation evidence was supplied. Lack of evidence is not the same as 'not revoked'.",
        "Supply OCSP, CRL or equivalent certificate-status evidence and the policy used to evaluate it.",
        "ETSI TS 119 612 signer-certificate revocation evidence; coverage family ts119612.signature.certificate_profile.",
        "implemented",
        "The revocation rule runs only with supplied status evidence; it does not invent a good status.",
        check,
      );
    }
    if (/^ts119612\.service\.\d+\.\d+\.history\.structure$/.test(id)) {
      return explanation(
        "Whether ServiceHistory is present and prior service states are retained where the history rules require it.",
        "No ServiceHistory was found. From one snapshot the Inspector cannot determine whether a prior state existed and should have been retained.",
        "The list operator supplies prior versions or history-retention context if a prior state existed. Adding an empty ServiceHistory does not resolve this.",
        "ETSI TS 119 612 service history requirements; coverage family ts119612.service.history.",
        "implemented",
        "The structure check is implemented; history-retention context is missing.",
        check,
      );
    }
    if (/\.certificate_role$/.test(id)) {
      return explanation(
        "Whether the extracted service certificate is suitable for the declared service type under an asserted certificate-purpose rule.",
        "Certificate evidence was extracted, but the Inspector has no locally asserted certificate-purpose rule for these EAA/Q service types.",
        "Inspector coverage work should add a standard-justified role rule. Authoritative role or context evidence may still be needed. Do not apply a CA-only rule or the Annex D/E PID/Wallet policy by analogy.",
        "ETSI TS 119 612/602 service certificate-purpose requirements; no local role rule is asserted for this service type.",
        "not_implemented",
        "The certificate-role rule is not implemented for this service type. This is not a certificate-validity failure.",
        check,
      );
    }
    if (id === "ts119612.coverage.complete") {
      return explanation(
        "Whether every applicable TS 119 612 requirement family has an implemented and conclusive result.",
        message,
        "Inspector implementation and evidence coverage work. This is not a single missing field that the list operator can fix.",
        "Inspector TS 119 612 coverage ledger (ts119612.coverage.complete). Family counts are not additional check records.",
        "implemented",
        "The aggregate is one check record; its family counts are not extra unresolved check records.",
        check,
      );
    }
    if (id === "ts119612.scheme.distribution_points") {
      return explanation(
        "Whether optional DistributionPoints is present and usable.",
        "DistributionPoints is optional and is not present.",
        "None required. Optional data need not be added just to improve a score.",
        "ETSI TS 119 612 DistributionPoints is optional.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (id === "ts119612.scheme.pointers.authentication") {
      return explanation(
        "Whether pointed lists are authenticated against their declared identities.",
        "No pointer is present, so there is no pointed list to authenticate.",
        "None required for this artifact. This says nothing about pointers in another list.",
        "ETSI TS 119 612 pointed-list authentication applies only when a pointer exists.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (/\.extensions$/.test(id)) {
      return explanation(
        "Whether the optional extension element is present and well formed.",
        "The optional extension is absent.",
        "None required. Optional data need not be added just to improve a score.",
        "ETSI TS 119 612 optional extension rules.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (/\.scheme_definition$/.test(id)) {
      return explanation(
        "Whether optional SchemeServiceDefinitionURI is present and usable.",
        "SchemeServiceDefinitionURI is optional and absent.",
        "None required. Optional data need not be added just to improve a score.",
        "ETSI TS 119 612 optional SchemeServiceDefinitionURI rule.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (/\.tsp_definition$/.test(id)) {
      return explanation(
        "Whether optional TSPServiceDefinitionURI is present and usable.",
        "TSPServiceDefinitionURI is optional and absent.",
        "None required. Optional data need not be added just to improve a score.",
        "ETSI TS 119 612 optional TSPServiceDefinitionURI rule.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (/\.supply_points$/.test(id)) {
      return explanation(
        "Whether optional ServiceSupplyPoints is present and usable.",
        "ServiceSupplyPoints is optional and absent.",
        "None required. Optional data need not be added just to improve a score.",
        "ETSI TS 119 612 optional ServiceSupplyPoints rule.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (/\.unspecified_definition$/.test(id)) {
      return explanation(
        "Whether the unspecified-service definition rule applies to the selected service.",
        "The selected service types are not unspecified services.",
        "None required.",
        "ETSI TS 119 612 unspecified-service rule does not apply to these service types.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (id === "profile.ts119602_applicability") {
      return explanation(
        "Whether this TS 119 612 document is selected as a TS 119 602 alternative-binding LoTE.",
        "Embedded profile evidence did not select this document as a TS 119 602 alternative-binding LoTE.",
        "None required. An unselected optional profile is not a deficiency.",
        "ETSI TS 119 602 alternative-binding selection rules.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (id === "eudi_ri.ts119612.applicability") {
      return explanation(
        "Whether an explicit EUDI RI TS 119 612 reference-profile signal selects this artifact.",
        "No explicit EUDI RI reference-profile signal was found.",
        "None required. The absence of an optional reference-profile signal is not a failure.",
        "EUDI RI TS 119 612 reference-profile selection rules.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (id === "we_build.ts119612.distribution_references") {
      return explanation(
        "Whether WE BUILD distribution references point at usable publication locations.",
        "This rule applies to a distribution index, not to this member TrustedList.",
        "None required for this member list.",
        "WE BUILD TS 119 612 distribution-index rule.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (/^signature\.annex_h4\./.test(id)) {
      return explanation(
        "Whether an Annex H.4 XML signature profile constraint applies.",
        "This signature constraint is not applicable to the selected XML profile.",
        "None required for the selected profile.",
        "ETSI TS 119 612 Annex H.4 signature profile constraints.",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }

    if (check.status === "not_applicable") {
      return explanation(
        "Whether the specific rule or optional component applies to this artifact or selected profile.",
        message,
        "None required. This is a completed applicability decision, not unfinished work.",
        "Applicability rule " + (id || "unknown") + " (category " + category + ").",
        "implemented",
        "The applicability decision is complete; no validation work is outstanding.",
        check,
      );
    }
    if (check.status === "not_checked") {
      return explanation(
        "Whether the rule's required evidence, trust configuration, policy or context is available and sufficient.",
        message,
        "Provide the specific missing evidence or context named in the message. Do not assume the rule would pass, and do not upload a certificate unless the message names certificate evidence.",
        "Inspector check " + (id || "unknown") + " (category " + category + ").",
        "unknown",
        "The check did not complete, so its implementation status is not asserted here.",
        check,
      );
    }
    if (check.status === "inconclusive") {
      return explanation(
        "Whether the extracted evidence satisfies a locally asserted rule.",
        message,
        "Inspector coverage work is needed to assert the rule. Authoritative context evidence may also be required.",
        "Inspector check " + (id || "unknown") + " (category " + category + ").",
        "unknown",
        "The local rules cannot decide this outcome; it is neither a failure nor a pass.",
        check,
      );
    }
    if (check.status === "unsupported") {
      return explanation(
        "Whether the Inspector implements a rule for this artifact feature or outcome.",
        message,
        "Inspector implementation work is required. Report this as unimplemented, not as a pass.",
        "Inspector check " + (id || "unknown") + " (category " + category + ").",
        "not_implemented",
        "No rule is implemented for this outcome.",
        check,
      );
    }
    if (!presentStatus(check.status).known) {
      return explanation(
        "The rule represented by this check record.",
        message,
        "The Inspector does not recognise this status. It remains visible and must not be read as a pass.",
        "Unknown status " + check.status + " on check " + (id || "unknown") + ".",
        "unknown",
        "The presentation model has no definition for this future status.",
        check,
      );
    }
    return explanation(
      "The rule identified by check " + (id || "unknown") + ".",
      message,
      check.status === "fail" ? "The list operator or Inspector owner acts on the failing finding." : check.status === "warn" ? "Review the warning; no automatic action is implied." : "None.",
      "Inspector check " + (id || "unknown") + " (category " + category + ").",
      "unknown",
      "No separate implementation note is recorded for this outcome.",
      check,
    );
  }

  return { statuses, axes, presentStatus, summarize, matches, explain };
}

export const findingPresentation = createFindingPresentation();

/** Convenience for report renderers that receive CheckResult values. */
export function explainCheck(check: CheckResult): FindingExplanation {
  return findingPresentation.explain(check);
}
