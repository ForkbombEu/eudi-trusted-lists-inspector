import { describe, expect, it } from "vitest";
import { findingPresentation } from "../src/report/findingPresentation.js";
import { renderFindingSectionsMarkdown } from "../src/report/markdownReport.js";
import {
  exampleCheckSet,
  failedFetchCheck,
  unknownStatusCheck,
  unsupportedCheck,
} from "./findingStatusFixture.js";

describe("finding presentation status model", () => {
  it("reproduces the exact 87/19/13 split without a not-final bucket", () => {
    const checks = exampleCheckSet();
    const summary = findingPresentation.summarize(checks);

    expect(summary.total).toBe(557);
    expect(summary.byStatus).toMatchObject({
      fail: 57,
      warn: 3,
      pass: 378,
      not_applicable: 87,
      not_checked: 19,
      inconclusive: 13,
    });
    expect(summary.byStatus.unsupported).toBeUndefined();
    expect(summary.statuses.map((status) => status.status)).toEqual([
      "fail",
      "warn",
      "pass",
      "not_applicable",
      "not_checked",
      "inconclusive",
    ]);
    expect(summary.unresolved).toBe(32);
    expect(summary.unresolvedStatuses.map((status) => status.status)).toEqual([
      "not_checked",
      "inconclusive",
    ]);
    expect(summary.unresolvedDefinition).toContain("excludes Not applicable");
    expect(summary.unresolvedDefinition).toContain("not independent defects");
  });

  it("keeps unsupported and unrecognised future statuses visible", () => {
    const summary = findingPresentation.summarize([...exampleCheckSet(), unsupportedCheck, unknownStatusCheck]);

    expect(summary.byStatus.unsupported).toBe(1);
    expect(summary.byStatus.superseded).toBe(1);
    expect(summary.unresolved).toBe(34);
    expect(summary.unresolvedStatuses.map((status) => status.status)).toEqual([
      "not_checked",
      "inconclusive",
      "unsupported",
      "superseded",
    ]);
    const unknown = findingPresentation.presentStatus("superseded");
    expect(unknown.known).toBe(false);
    expect(unknown.label).toBe("Superseded");
    expect(unknown.unresolved).toBe(true);
    expect(findingPresentation.presentStatus("fail").unresolved).toBe(false);
    expect(findingPresentation.presentStatus("not_applicable").unresolved).toBe(false);
  });

  it("handles zero findings without inventing statuses", () => {
    const summary = findingPresentation.summarize([]);
    expect(summary.total).toBe(0);
    expect(summary.unresolved).toBe(0);
    expect(summary.statuses).toEqual([]);
    expect(summary.unresolvedStatuses).toEqual([]);
  });

  it("gives filter membership from the same counts", () => {
    const checks = [...exampleCheckSet(), unsupportedCheck, unknownStatusCheck];
    const membership = (filter: string) => checks.filter((check) => findingPresentation.matches(check, filter)).length;

    expect(membership("fail")).toBe(57);
    expect(membership("warn")).toBe(3);
    expect(membership("pass")).toBe(378);
    expect(membership("not_applicable")).toBe(87);
    expect(membership("not_checked")).toBe(19);
    expect(membership("inconclusive")).toBe(13);
    expect(membership("unsupported")).toBe(1);
    expect(membership("superseded")).toBe(1);
    expect(membership("__unresolved")).toBe(34);
    expect(membership("")).toBe(559);
  });

  it("explains each example category with action, source and evidence", () => {
    const checks = exampleCheckSet();
    const byId = (id: string) => checks.find((check) => check.id === id)!;

    const history = findingPresentation.explain(byId("ts119612.service.1.1.history.structure"));
    expect(history.whatItTests).toContain("ServiceHistory");
    expect(history.why).toContain("cannot determine whether a prior state existed");
    expect(history.action).toContain("Adding an empty ServiceHistory does not resolve this");
    expect(history.source).toContain("ts119612.service.history");

    const role = findingPresentation.explain(byId("ts119612.service.1.1.certificate_role"));
    expect(role.implementationStatus).toBe("not_implemented");
    expect(role.implementationNote).toContain("not a certificate-validity failure");
    expect(role.action).toContain("Do not apply a CA-only rule");

    const policy = findingPresentation.explain(byId("ts119612.signature.algorithm_policy"));
    expect(policy.implementationStatus).toBe("not_implemented");
    expect(policy.source).toContain("ETSI TS 119 312");
    expect(policy.action).toContain("policy");

    const genericSigner = findingPresentation.explain(byId("signature.signer_trust"));
    const specificSigner = findingPresentation.explain(byId("ts119612.signature.signer_trust"));
    expect(genericSigner.source).toContain("overlaps");
    expect(specificSigner.source).toContain("overlaps");
    expect(genericSigner.implementationNote).toContain("one signer-authorisation limitation");
    expect(specificSigner.implementationNote).toContain("one signer-authorisation limitation");

    const coverage = findingPresentation.explain(byId("ts119612.coverage.complete"));
    expect(coverage.source).toContain("Family counts are not additional check records");
    expect(coverage.why).toContain("45 partial");

    const optional = findingPresentation.explain(byId("ts119612.scheme.distribution_points"));
    expect(optional.action).toContain("Optional data need not be added");
    expect(optional.implementationStatus).toBe("implemented");

    const path = findingPresentation.explain(byId("ts119612.signature.certificate_path"));
    expect(path.action).toContain("trust anchors");
    const revocation = findingPresentation.explain(byId("ts119612.signature.revocation"));
    expect(revocation.why).toContain("not the same as 'not revoked'");

    const unsupported = findingPresentation.explain(unsupportedCheck);
    expect(unsupported.implementationStatus).toBe("not_implemented");
    const unknown = findingPresentation.explain(unknownStatusCheck);
    expect(unknown.implementationStatus).toBe("unknown");
    expect(unknown.action).toContain("must not be read as a pass");
  });

  it("covers failed-fetch context without claiming missing certificate evidence", () => {
    const explanation = findingPresentation.explain(failedFetchCheck);
    expect(explanation.whatItTests).toContain("retrieved");
    expect(explanation.why).toContain("Fetch failed");
    expect(explanation.action).toContain("No certificate evidence");
  });

  it("exposes separate result axes for later pilot and runtime presentation", () => {
    expect(findingPresentation.axes.map((axis) => axis.id)).toEqual([
      "status",
      "profile",
      "authentication",
      "runtime",
    ]);
    expect(findingPresentation.axes[1].description).toContain("pilot");
    expect(findingPresentation.axes[3].description).toContain("runtime acceptance");
  });
});

describe("finding presentation in Markdown", () => {
  it("renders separate status sections and explanations from the same model", () => {
    const markdown = renderFindingSectionsMarkdown(exampleCheckSet());

    expect(markdown).toContain("- Check records: 557");
    expect(markdown).toContain("Unresolved (Not checked + Inconclusive + Unsupported + unrecognised; excludes Not applicable): 32");
    expect(markdown).toContain("### Failed (57)");
    expect(markdown).toContain("### Warning (3)");
    expect(markdown).toContain("### Passed (378)");
    expect(markdown).toContain("### Not applicable (87)");
    expect(markdown).toContain("### Not checked (19)");
    expect(markdown).toContain("### Inconclusive (13)");
    expect(markdown).not.toContain("Warnings and limitations");
    expect(markdown).not.toContain("Not final");

    expect(markdown).toContain("Tests: Whether ServiceHistory is present");
    expect(markdown).toContain("Implementation: Rule not implemented by the Inspector");
    expect(markdown).toContain("overlaps the TS 119 612-specific ts119612.signature.signer_trust");
    expect(markdown).toContain("Family counts are not additional check records");
    expect(markdown).toContain("Action or evidence needed: None required. Optional data need not be added");
  });
});
