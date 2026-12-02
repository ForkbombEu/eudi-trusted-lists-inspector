#!/usr/bin/env node
import { Command } from "commander";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runAudit } from "./audit.js";
import { isAptitudePr135ProfileId } from "./profiles/aptitudePr135.js";
import type { AptitudeProfileSelection, ExternalSignerCertificateSet } from "./types.js";
import { loadBuildInfo } from "./provenance.js";
import {
  buildExportModel,
  exportFileName,
  renderExportMarkdown,
  toJsonExportDocument,
} from "./report/exportModel.js";
import { renderExportPdf } from "./report/pdfReport.js";
import { referenceSourceIds, resolveReferenceSource } from "./referenceSources.js";

const build = loadBuildInfo();

const program = new Command()
  .name("we-build-tl-audit")
  .description("Audit a JSON, enveloping compact JWS, or ETSI TS 119 612 XML LoTL and its referenced trusted lists.")
  .version(build.version)
  .option("--input <path-or-url>", "Local path or URL to a JSON, compact JWS, or XML LoTL.")
  .option("--reference-source <id>", `Named reference source (${referenceSourceIds().join(", ")}).`)
  .option("--out-dir <dir>", "Output directory.", "./tl-audit-output")
  .option("--concurrency <n>", "Concurrent referenced artifact fetches.", parsePositiveInteger, 4)
  .option("--timeout-ms <n>", "Fetch timeout in milliseconds.", parsePositiveInteger, 15_000)
  .option("--xsd <path>", "Override automatic ETSI TS 119 612 schema selection with a local XSD.")
  .option("--strict", "Failed mandatory checks make XML artifact non_conformant.", false)
  .option("--include-json-lote-checks", "Deprecated compatibility option; local JSON LoTE checks always run.", false)
  .option("--rpac-chain <path>", "Optional PEM, base64, x5c JSON, or JSON certificate-array RPAC/WRPAC chain.")
  .option("--contextual", "Opt in to bounded TL/LoTE pointer, distribution, archive, and supply-point dereferencing.", false)
  .option("--prior-lote <path>", "Optional prior TL or LoTE artifact for sequence/history evidence.")
  .option("--trust-context <path>", "JSON file with scoped APTITUDE trust-source evidence (direct/index-child axes).")
  .option("--ts119615-evidence <path>", "JSON file with bounded ETSI TS 119 615 V1.4.1 consumption evidence.")
  .option("--runtime-evidence <path>", "JSON file with caller-supplied Aptitude runtime freshness/rollback evidence.")
  .option("--generate-negative-fixtures", "Write negative fixture descriptors under artifacts/generated-fixtures/.", false)
  .option("--profile <id>", "Explicit named pilot profile (aptitude-pr135-1941b7f).")
  .option("--lote-type <uri>", "Requested LoTE type for the selected profile.")
  .option("--signer-material <path>", "JSON file with scoped external signer certificate material for the selected profile.")
  .option("--pdf", "Write the full-analysis PDF export beside report.json and report.md.", false)
  .option("--list-exports", "Write per-list JSON, Markdown and PDF exports under <out-dir>/lists/.", false)
  .option("--no-fetch", "Parse LoTL only and report referenced URLs without fetching.")
  .parse();

const opts = program.opts<{
  input: string;
  referenceSource?: string;
  outDir: string;
  concurrency: number;
  timeoutMs: number;
  xsd?: string;
  strict: boolean;
  includeJsonLoteChecks: boolean;
  fetch: boolean;
  rpacChain?: string;
  contextual: boolean;
  priorLote?: string;
  generateNegativeFixtures: boolean;
  trustContext?: string;
  ts119615Evidence?: string;
  runtimeEvidence?: string;
  profile?: string;
  loteType?: string;
  signerMaterial?: string;
  pdf: boolean;
  listExports: boolean;
}>();

const input = resolveInput(opts.input, opts.referenceSource);
const profile = await loadProfileSelection(opts.profile, opts.loteType, opts.signerMaterial);

try {
  const report = await runAudit(
    {
      input,
      outDir: opts.outDir,
      concurrency: opts.concurrency,
      timeoutMs: opts.timeoutMs,
      xsd: opts.xsd,
      strict: opts.strict,
      includeJsonLoteChecks: opts.includeJsonLoteChecks,
      fetch: opts.fetch,
      rpacChain: opts.rpacChain,
      contextual: opts.contextual,
      priorLote: opts.priorLote,
      generateNegativeFixtures: opts.generateNegativeFixtures,
      profile,
      trustContext: opts.trustContext,
      ts119615Evidence: opts.ts119615Evidence,
      runtimeEvidence: opts.runtimeEvidence,
    },
    build,
  );
  console.log(`Wrote ${opts.outDir}/report.json and ${opts.outDir}/report.md`);
  console.log(`Pointers: ${report.summary.totalPointers}; fetched: ${report.summary.fetched}; failed: ${report.summary.fetchFailed}`);
  if (opts.pdf) {
    const model = buildExportModel({ report }, { kind: "full" });
    const path = join(opts.outDir, exportFileName(model, "pdf"));
    await writeFile(path, await renderExportPdf(model));
    console.log(`Wrote ${path}`);
  }
  if (opts.listExports) {
    const listDir = join(opts.outDir, "lists");
    await mkdir(listDir, { recursive: true });
    const targets = [
      ...(report.lotlAssessment ? [{ result: report.lotlAssessment, role: "index" }] : []),
      ...report.results.map((result) => ({ result, role: "child" })),
    ];
    for (const target of targets) {
      const model = buildExportModel({ report }, { kind: "list", resultId: target.result.id });
      const stem = exportFileName(model, "json").replace(/\.json$/, "");
      const jsonPath = join(listDir, stem + ".json");
      const markdownPath = join(listDir, stem + ".md");
      const pdfPath = join(listDir, stem + ".pdf");
      await writeFile(jsonPath, `${JSON.stringify(toJsonExportDocument(model, { report }), null, 2)}\n`);
      await writeFile(markdownPath, renderExportMarkdown(model));
      await writeFile(pdfPath, await renderExportPdf(model));
      console.log(`Wrote ${jsonPath}, ${markdownPath}, ${pdfPath}`);
    }
  }
  if (opts.generateNegativeFixtures) console.log("Wrote artifacts/generated-fixtures/negative-fixture-descriptors.{json,md}");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

function resolveInput(input: string | undefined, referenceSourceId: string | undefined): string {
  if (input && referenceSourceId) {
    program.error("Use either --input or --reference-source, not both.");
  }
  if (input) return input;
  if (!referenceSourceId) {
    program.error("Missing required option: provide --input <path-or-url> or --reference-source <id>.");
    throw new Error("Unreachable after Commander error.");
  }
  const referenceSource = resolveReferenceSource(referenceSourceId);
  if (!referenceSource) {
    program.error(`Unknown reference source '${referenceSourceId}'. Available sources: ${referenceSourceIds().join(", ")}.`);
    throw new Error("Unreachable after Commander error.");
  }
  return referenceSource.url;
}

async function loadProfileSelection(
  profileId: string | undefined,
  loteType: string | undefined,
  signerMaterialPath: string | undefined,
): Promise<AptitudeProfileSelection | undefined> {
  if (!profileId) {
    if (loteType || signerMaterialPath) throw new Error("--lote-type and --signer-material require --profile.");
    return undefined;
  }
  if (!isAptitudePr135ProfileId(profileId)) {
    throw new Error(`Unknown profile '${profileId}'. The only named pilot profile is aptitude-pr135-1941b7f.`);
  }
  if (!loteType) throw new Error("--profile requires an explicit --lote-type.");
  if (!signerMaterialPath) return { id: profileId, requestedLoteType: loteType };
  const parsed = JSON.parse(await readFile(signerMaterialPath, "utf8")) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("--signer-material must contain a JSON object with scoped certificate material.");
  }
  const material = parsed as Partial<ExternalSignerCertificateSet>;
  if (material.profileId !== profileId || material.requestedLoteType !== loteType) {
    throw new Error("Signer material profileId and requestedLoteType must match --profile and --lote-type.");
  }
  return { id: profileId, requestedLoteType: loteType, signerMaterial: material as ExternalSignerCertificateSet };
}

function parsePositiveInteger(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Expected positive integer, got ${value}`);
  }
  return parsed;
}
