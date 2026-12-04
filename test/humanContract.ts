import { familyOf } from "../src/report/checkCatalogue.js";
import type { ExportCheck, ExportModel } from "../src/report/exportModel.js";
import { occurrences } from "./pdfInspect.js";

/** Every check record of a model: strict, separately reported and run-level readiness records. */
export function modelChecks(model: ExportModel): ExportCheck[] {
  return [
    ...model.artifacts.flatMap((artifact) => [...artifact.checks, ...artifact.axisBlocks.flatMap((block) => block.checks)]),
    ...model.fixtureGroups.flatMap((group) => group.checks),
  ];
}

/** Machine-only markers that a human report must not print. */
const MACHINE_PATTERNS: RegExp[] = [
  /\bEV-[0-9a-f]{8}-/,
  /\bCERT-[0-9a-f]{8}-/,
  /\bartifact-\d{3}-[a-z0-9]+/,
  /embedded_build|revisionSource|revision source/i,
  /export model/i,
  /evidence appendix/i,
  /\bnot_checked\b|\bnot_applicable\b/,
  /(?<![\w./-])(?:ts1196\d\d|fcaf|negative_fixture|we_build|eudi_ri|json_lote|xml_lote|fixture_readiness|aptitude)\.[a-z0-9_*]+/,
  /\u200B|\u00AD/,
  /The rule identified by check|Implementation status not asserted|Recognised machine status/,
];

/**
 * The internal identifiers and machine markers a human report text contains:
 * every recorded check ID (as a whole identifier), its generalised family,
 * the artifact and evidence IDs, the build revision and the input and schema
 * hashes. An empty result means the text is free of them.
 */
export function leakedIdentifiers(text: string, model: ExportModel): string[] {
  const leaks = new Set<string>();
  for (const { check } of modelChecks(model)) {
    if (occurrences(text, check.id) > 0) leaks.add(check.id);
    const family = familyOf(check.id);
    if (family.includes("*") && text.includes(family)) leaks.add(family);
  }
  const literals = [
    ...model.artifacts.map((artifact) => artifact.id),
    ...model.evidenceAppendix.map((entry) => entry.id),
    model.tool.revision ?? "",
    model.input.sha256 ?? "",
    ...model.artifacts.map((artifact) => artifact.inputSha256 ?? ""),
    ...model.standards.flatMap((standard) => standard.schemas.map((schema) => schema.sha256)),
  ].filter((value) => value.length > 0);
  for (const literal of literals) if (text.includes(literal)) leaks.add(literal);
  for (const pattern of MACHINE_PATTERNS) {
    const match = text.match(pattern);
    if (match) leaks.add(match[0]);
  }
  return [...leaks];
}
