#!/usr/bin/env node
import { Command } from "commander";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { contextualEvidence } from "./api/schemas.js";
import { runArtifactAudit, runAudit } from "./audit.js";
import { isAptitudePr135ProfileId } from "./profiles/aptitudePr135.js";
import type {
  AptitudeProfileSelection,
  ExternalSignerCertificateSet,
  TrustedListAuditResult,
  TrustListContextOptions,
} from "./types.js";
import { loadBuildInfo } from "./provenance.js";
import {
  buildExportModel,
  exportFileName,
  toJsonExportDocument,
  type ExportModel,
  type ExportSnapshot,
} from "./report/exportModel.js";
import { renderExportMarkdown } from "./report/markdownReport.js";
import { renderExportPdf } from "./report/pdfReport.js";
import { referenceSourceIds, resolveReferenceSource } from "./referenceSources.js";

const build = loadBuildInfo();
const validateContext = createContextValidator();

const program = new Command()
  .name("we-build-tl-audit")
  .description("Audit a JSON, enveloping compact JWS, or ETSI TS 119 612 XML LoTL and its referenced trusted lists, or (with --artifact) one TrustedList or LoTE.")
  .version(build.version)
  .option("--input <path-or-url>", "Local path or URL to a JSON, compact JWS, or XML LoTL (with --artifact: one TrustedList or LoTE).")
  .option("--artifact", "Assess --input as a single TrustedList or LoTE instead of a LoTL.", false)
  .option("--content-type <type>", "Media type of a local --input file in --artifact mode (for example application/jwt); a URL uses the response header.")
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
  .option("--oja-publication <path>", "Current capture of the OJA publication; its SHA-256 is compared with the trust context's pinned oja.publicationSha256.")
  .option("--ts119615-evidence <path>", "JSON file with bounded ETSI TS 119 615 V1.4.1 consumption evidence.")
  .option("--runtime-evidence <path>", "JSON file with caller-supplied Aptitude runtime freshness/rollback evidence.")
  .option("--generate-negative-fixtures", "Write negative fixture descriptors under artifacts/generated-fixtures/.", false)
  .option("--profile <id>", "Explicit named pilot profile (aptitude-pr135-1941b7f).")
  .option("--lote-type <uri>", "Requested LoTE type for the selected profile.")
  .option("--signer-material <path>", "JSON file with scoped external signer certificate material for the selected profile.")
  .option("--pdf", "Write the full-analysis PDF (with --artifact: the artifact PDF) beside report.json and report.md.", false)
  .option("--list-exports", "Write per-list JSON, Markdown and PDF exports under <out-dir>/lists/ (with --artifact: the artifact's set).", false)
  .option("--no-fetch", "Parse LoTL only and report referenced URLs without fetching.")
  .parse();

const opts = program.opts<{
  input: string;
  artifact: boolean;
  contentType?: string;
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
  ojaPublication?: string;
  ts119615Evidence?: string;
  runtimeEvidence?: string;
  profile?: string;
  loteType?: string;
  signerMaterial?: string;
  pdf: boolean;
  listExports: boolean;
}>();

const input = resolveInput(opts.input, opts.referenceSource);

try {
  const profile = await loadProfileSelection(opts.profile, opts.loteType, opts.signerMaterial);
  const context = await loadContext();
  const common = {
    input,
    outDir: opts.outDir,
    timeoutMs: opts.timeoutMs,
    xsd: opts.xsd,
    strict: opts.strict,
    includeJsonLoteChecks: opts.includeJsonLoteChecks,
    profile,
    context,
  };
  if (opts.artifact) {
    const result = await runArtifactAudit({ ...common, contentType: opts.contentType }, build);
    console.log(`Wrote ${opts.outDir}/report.json and ${opts.outDir}/report.md`);
    warnUnappliedEvidence(context, [result]);
    if (opts.pdf) {
      const model = buildExportModel({ result }, { kind: "artifact" });
      const path = join(opts.outDir, exportFileName(model, "pdf"));
      await writeFile(path, await renderExportPdf(model));
      console.log(`Wrote ${path}`);
    }
    if (opts.listExports) {
      await writeListExport(buildExportModel({ result }, { kind: "artifact" }), { result });
    }
  } else {
    const report = await runAudit(
      {
        ...common,
        concurrency: opts.concurrency,
        fetch: opts.fetch,
        rpacChain: opts.rpacChain,
        generateNegativeFixtures: opts.generateNegativeFixtures,
      },
      build,
    );
    console.log(`Wrote ${opts.outDir}/report.json and ${opts.outDir}/report.md`);
    console.log(`Pointers: ${report.summary.totalPointers}; fetched: ${report.summary.fetched}; failed: ${report.summary.fetchFailed}`);
    warnUnappliedEvidence(context, [...(report.lotlAssessment ? [report.lotlAssessment] : []), ...report.results]);
    if (opts.pdf) {
      const model = buildExportModel({ report }, { kind: "full" });
      const path = join(opts.outDir, exportFileName(model, "pdf"));
      await writeFile(path, await renderExportPdf(model));
      console.log(`Wrote ${path}`);
    }
    if (opts.listExports) {
      const targets = [...(report.lotlAssessment ? [report.lotlAssessment] : []), ...report.results];
      for (const target of targets) {
        await writeListExport(buildExportModel({ report }, { kind: "list", resultId: target.id }), { report });
      }
    }
    if (opts.generateNegativeFixtures) console.log("Wrote artifacts/generated-fixtures/negative-fixture-descriptors.{json,md}");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

/** Write one list's JSON, Markdown and PDF export under <out-dir>/lists/, as the GUI's per-card Download menu does. */
async function writeListExport(model: ExportModel, snapshot: ExportSnapshot): Promise<void> {
  const listDir = join(opts.outDir, "lists");
  await mkdir(listDir, { recursive: true });
  const stem = join(listDir, exportFileName(model, "json").replace(/\.json$/, ""));
  await writeFile(`${stem}.json`, `${JSON.stringify(toJsonExportDocument(model, snapshot), null, 2)}\n`);
  await writeFile(`${stem}.md`, renderExportMarkdown(model));
  await writeFile(`${stem}.pdf`, await renderExportPdf(model));
  console.log(`Wrote ${stem}.json, ${stem}.md, ${stem}.pdf`);
}

/**
 * Read the evidence files into one context object and validate it with the
 * schema the API applies to `context`, so a malformed file is reported before
 * the audit instead of failing inside it.
 */
async function loadContext(): Promise<TrustListContextOptions | undefined> {
  const json = async (path: string | undefined) => (path ? JSON.parse(await readFile(path, "utf8")) as unknown : undefined);
  const entries = {
    dereference: opts.contextual || undefined,
    priorArtifacts: opts.priorLote ? [{ content: await readFile(opts.priorLote, "utf8"), source: opts.priorLote }] : undefined,
    aptitudeTrustContext: await withOjaCapture(await json(opts.trustContext)),
    ts119615: await json(opts.ts119615Evidence),
    runtime: await json(opts.runtimeEvidence),
  };
  const context = Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));
  if (Object.keys(context).length === 0) return undefined;
  if (!validateContext(context)) {
    const problems = (validateContext.errors ?? []).map((error) => `${error.instancePath || "context"} ${error.message ?? "is invalid"}`);
    throw new Error(`Invalid evidence file: ${problems.join("; ")}`);
  }
  return context as TrustListContextOptions;
}

/** Put the captured OJA publication into the trust context, so the Inspector hashes it against the pinned hash. */
async function withOjaCapture(trustContext: unknown): Promise<unknown> {
  if (!opts.ojaPublication) return trustContext;
  if (!trustContext || typeof trustContext !== "object") throw new Error("--oja-publication needs --trust-context.");
  const evidence = trustContext as { oja?: Record<string, unknown> };
  const publicationBase64 = (await readFile(opts.ojaPublication)).toString("base64");
  return { ...evidence, oja: { ...evidence.oja, publicationBase64 } };
}

/** Evidence attaches only to the list it names; say so when it names none of the audited lists. */
function warnUnappliedEvidence(context: TrustListContextOptions | undefined, results: readonly TrustedListAuditResult[]): void {
  const audited = (location: string) => results.some((result) => [result.source, result.location, result.fetch.finalUrl].includes(location));
  const targets: Array<[option: string, target: string | undefined, needsProfile: boolean]> = [
    ["--trust-context", context?.aptitudeTrustContext?.target.source, true],
    ["--ts119615-evidence", context?.ts119615?.target?.source, false],
    ["--runtime-evidence", context?.runtime?.candidate.artifactLocation, true],
  ];
  for (const [option, target, needsProfile] of targets) {
    if (target === undefined) continue;
    if (needsProfile && !opts.profile) {
      console.error(`Warning: ${option} was not applied because it needs --profile.`);
    } else if (!audited(target)) {
      console.error(`Warning: ${option} names ${target}, which matches no audited list; it was not applied.`);
    }
  }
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

type ContextValidator = ((value: unknown) => boolean) & { errors?: Array<{ instancePath: string; message?: string }> | null };

function createContextValidator(): ContextValidator {
  const nodeRequire = createRequire(import.meta.url);
  const Ajv = nodeRequire("ajv") as new (options: Record<string, unknown>) => { compile(schema: unknown): ContextValidator };
  const addFormats = nodeRequire("ajv-formats") as (ajv: unknown) => unknown;
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  return ajv.compile(contextualEvidence);
}
