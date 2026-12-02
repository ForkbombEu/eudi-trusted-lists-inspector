import type { FastifyInstance } from "fastify";
import { readFile } from "node:fs/promises";
import {
  assessArtifactContent,
  assessArtifactUrl,
  runAuditFromContent,
  runAuditFromJson,
  runAuditFromUrl,
} from "../audit.js";
import { assessCertificateChain } from "../eudi/certificateChain.js";
import type { EudiTrustRole } from "../eudi/roles.js";
import { isUrl } from "../input.js";
import { parseLotl } from "../lotl.js";
import { renderMarkdownReport } from "../report/markdownReport.js";
import {
  buildExportModel,
  EXPORT_MODEL_VERSION,
  ExportError,
  exportContentType,
  exportFileName,
  MAX_EXPORT_REQUEST_BYTES,
  renderExportMarkdown,
  toJsonExportDocument,
} from "../report/exportModel.js";
import type { ExportFormat, ExportScopeKind, ExportSnapshot } from "../report/exportModel.js";
import { renderExportPdf } from "../report/pdfReport.js";
import { createAuditProvenance, loadAppliedStandardsProvenance } from "../provenance.js";
import type { BuildInfo } from "../provenance.js";
import type {
  AptitudeProfileSelection,
  AuditReport,
  TrustedListAuditResult,
  Ts119602ContextOptions,
} from "../types.js";
import type { ApiRuntimeConfig } from "./config.js";
import { requestBaseUrl } from "./config.js";
import { renderDocsHtml } from "./docs.js";
import { auditUiScript, renderAuditUiHtml } from "./auditUi.js";
import { loadOpenApiJson, loadOpenApiYaml } from "./openapi.js";
import {
  artifactAssessUrlSchema,
  artifactAssessContentSchema,
  auditJsonSchema,
  auditLotlSchema,
  auditUrlSchema,
  certificateChainSchema,
  defaultArtifactOptions,
  defaultAuditOptions,
  exportReportSchema,
  lotlParseSchema,
  markdownReportSchema,
} from "./schemas.js";

export interface RouteOptions {
  build: BuildInfo;
  config: ApiRuntimeConfig;
  /** Test seam for a deterministic assessment clock. */
  now?: () => Date;
}

interface AuditUrlBody {
  url: string;
  options?: Partial<ReturnType<typeof defaultAuditOptions>>;
  context?: Ts119602ContextOptions;
  profile?: AptitudeProfileSelection;
}

interface AuditJsonBody {
  lotl: unknown;
  options?: Partial<ReturnType<typeof defaultAuditOptions>>;
  context?: Ts119602ContextOptions;
  profile?: AptitudeProfileSelection;
}

interface AuditLotlBody {
  url?: string;
  lotl?: unknown;
  content?: string;
  options?: Partial<ReturnType<typeof defaultAuditOptions>>;
  rpacChain?: string | string[];
  context?: Ts119602ContextOptions;
  profile?: AptitudeProfileSelection;
}

interface LotlParseBody {
  lotl: unknown;
}

interface ArtifactAssessUrlBody {
  url: string;
  declared?: Partial<TrustedListAuditResult["declared"]>;
  options?: Partial<ReturnType<typeof defaultArtifactOptions>>;
  context?: Ts119602ContextOptions;
  profile?: AptitudeProfileSelection;
}

interface ArtifactAssessContentBody {
  content: string;
  source?: string;
  contentType?: string;
  declared?: Partial<TrustedListAuditResult["declared"]>;
  options?: Partial<ReturnType<typeof defaultArtifactOptions>>;
  context?: Ts119602ContextOptions;
  profile?: AptitudeProfileSelection;
}

interface CertificateChainBody {
  chain: string | string[];
  format?: "pem" | "der_base64" | "x5c";
  trustAnchors?: string[];
  declaredRole?: EudiTrustRole;
}

interface MarkdownReportBody {
  report: AuditReport;
}

interface ExportQuery {
  format: ExportFormat;
  scope: ExportScopeKind;
  resultId?: string;
}

export async function registerRoutes(
  app: FastifyInstance,
  options: RouteOptions,
): Promise<void> {
  app.get("/", async (_request, reply) => {
    reply.type("text/html; charset=utf-8");
    return renderAuditUiHtml(options.build.version);
  });

  app.get("/assets/audit-ui.css", async (_request, reply) => {
    reply.type("text/css; charset=utf-8");
    return readFile(new URL("./assets/audit-ui.css", import.meta.url), "utf8");
  });

  app.get("/assets/style.css", async (_request, reply) => {
    reply.type("text/css; charset=utf-8");
    return readFile(new URL("./assets/style.css", import.meta.url), "utf8");
  });

  app.get("/assets/audit-ui.js", async (_request, reply) => {
    reply.type("application/javascript; charset=utf-8");
    return auditUiScript;
  });

  app.get("/assets/credimi_logo.svg", async (_request, reply) => {
    reply.type("image/svg+xml");
    return readFile(
      new URL("./assets/credimi_logo.svg", import.meta.url),
      "utf8",
    );
  });

  app.get("/assets/credimi_logo_negative.svg", async (_request, reply) => {
    reply.type("image/svg+xml");
    return readFile(
      new URL("./assets/credimi_logo_negative.svg", import.meta.url),
      "utf8",
    );
  });

  app.get("/assets/credimi_logo-transp.svg", async (_request, reply) => {
    reply.type("image/svg+xml");
    return readFile(
      new URL("./assets/credimi_logo-transp.svg", import.meta.url),
      "utf8",
    );
  });

  app.get("/assets/credimi_logo-transp_white.svg", async (_request, reply) => {
    reply.type("image/svg+xml");
    return readFile(
      new URL("./assets/credimi_logo-transp_white.svg", import.meta.url),
      "utf8",
    );
  });

  for (const font of ["InterVariable.ttf", "SourceCodeProVariable.ttf"]) {
    app.get(`/assets/fonts/${font}`, async (_request, reply) => {
      reply.type("font/ttf");
      return readFile(new URL(`./assets/fonts/${font}`, import.meta.url));
    });
  }

  app.get("/favicon.svg", async (_request, reply) => {
    reply.type("image/svg+xml");
    return readFile(
      new URL("./assets/credimi_logo.svg", import.meta.url),
      "utf8",
    );
  });

  const health = async () => ({
    ok: true,
    name: options.build.name,
    version: options.build.version,
    revision: options.build.revision,
    revisionSource: options.build.revisionSource,
  });
  app.get("/health", health);
  app.get("/healthz", health);

  app.get("/openapi.yaml", async (request, reply) => {
    reply.type("application/yaml");
    return loadOpenApiYaml(requestBaseUrl(request.headers, options.config));
  });

  app.get("/openapi.json", async (request) =>
    loadOpenApiJson(requestBaseUrl(request.headers, options.config)),
  );

  app.get("/docs", async (_request, reply) => {
    reply.type("text/html; charset=utf-8");
    return renderDocsHtml();
  });

  app.post<{ Body: AuditUrlBody }>(
    "/api/v1/audit/url",
    { schema: auditUrlSchema },
    async (request) => {
      if (!isUrl(request.body.url)) {
        throw request.server.httpErrors.badRequest("Invalid URL.", {
          code: "invalid_url",
        });
      }
      const result = await runAuditFromUrl(
        request.body.url,
        {
          ...defaultAuditOptions(
            request.body.options,
            options.config.auditDefaults,
          ),
          context: request.body.context,
          now: options.now,
          profile: request.body.profile,
        },
        options.build,
      );
      return {
        report: result.json,
        markdown: result.markdown,
      };
    },
  );

  app.post<{ Body: AuditJsonBody }>(
    "/api/v1/audit/json",
    { schema: auditJsonSchema },
    async (request) => {
      const result = await runAuditFromJson(
        request.body.lotl,
        {
          ...defaultAuditOptions(
            request.body.options,
            options.config.auditDefaults,
          ),
          context: request.body.context,
          now: options.now,
          profile: request.body.profile,
        },
        options.build,
      );
      return {
        report: result.json,
        markdown: result.markdown,
      };
    },
  );

  app.post<{ Body: AuditLotlBody }>(
    "/api/audit/lotl",
    { schema: auditLotlSchema },
    async (request) => {
      const result = await auditLotl(request.body, options, request.server);
      return { report: result.json, markdown: result.markdown };
    },
  );

  app.post<{ Body: LotlParseBody }>(
    "/api/v1/lotl/parse",
    { schema: lotlParseSchema },
    async (request) => {
      const parsed = parseLotl(lotlText(request.body.lotl));
      return {
        summary: parsed.summary,
        pointers: parsed.pointers.map((pointer) => ({
          index: pointer.index,
          location: pointer.location,
          declared: pointer.declared,
        })),
      };
    },
  );

  app.post<{ Body: ArtifactAssessUrlBody }>(
    "/api/v1/artifact/assess-url",
    { schema: artifactAssessUrlSchema },
    async (request) => {
      if (!isUrl(request.body.url)) {
        throw request.server.httpErrors.badRequest("Invalid URL.", {
          code: "invalid_url",
        });
      }
      const artifactOptions = defaultArtifactOptions(
        request.body.options,
        options.config.auditDefaults,
      );
      const assessmentTime = (options.now?.() ?? new Date()).toISOString();
      const result = await assessArtifactUrl({
        url: request.body.url,
        declared: request.body.declared,
        timeoutMs: artifactOptions.timeoutMs,
        strict: artifactOptions.strict,
        includeJsonLoteChecks: artifactOptions.includeJsonLoteChecks,
        context: request.body.context,
        profile: request.body.profile,
      });
      return { result: await withAssessmentProvenance(result, options, assessmentTime) };
    },
  );

  app.post<{ Body: ArtifactAssessContentBody }>(
    "/api/audit/artifact",
    { schema: artifactAssessContentSchema },
    async (request) => {
      const artifactOptions = defaultArtifactOptions(
        request.body.options,
        options.config.auditDefaults,
      );
      const assessmentTime = (options.now?.() ?? new Date()).toISOString();
      const result = await assessArtifactContent({
        content: request.body.content,
        source: request.body.source,
        contentType: request.body.contentType,
        declared: request.body.declared,
        ...artifactOptions,
        context: request.body.context,
        profile: request.body.profile,
      });
      return { result: await withAssessmentProvenance(result, options, assessmentTime) };
    },
  );

  app.post<{ Body: CertificateChainBody }>(
    "/api/audit/certificate-chain",
    { schema: certificateChainSchema },
    async (request) => ({
      assessment: assessCertificateChain(request.body),
    }),
  );

  app.post<{ Body: AuditLotlBody }>(
    "/api/audit/fixture-readiness",
    { schema: auditLotlSchema },
    async (request) => {
      const result = await auditLotl(request.body, options, request.server);
      return {
        fixtureReadiness: result.json.fixtureReadiness,
        fcafTrustedAuthorities: result.json.fcafTrustedAuthorities,
        negativeFixtureDescriptors: result.json.negativeFixtureDescriptors,
      };
    },
  );

  app.post<{ Querystring: ExportQuery; Body: unknown }>(
    "/api/v1/report/export",
    { schema: exportReportSchema, bodyLimit: MAX_EXPORT_REQUEST_BYTES },
    async (request, reply) => {
      try {
        const snapshot = exportSnapshot(request.body);
        const model = buildExportModel(snapshot, { kind: request.query.scope, resultId: request.query.resultId });
        const format = request.query.format;
        reply.header("content-disposition", `attachment; filename="${exportFileName(model, format)}"`);
        reply.header("cache-control", "no-store");
        reply.header("x-export-model-version", String(EXPORT_MODEL_VERSION));
        reply.type(exportContentType(format));
        if (format === "json") {
          return reply.send(JSON.stringify(toJsonExportDocument(model, snapshot), null, 2));
        }
        if (format === "markdown") {
          return reply.send(renderExportMarkdown(model));
        }
        return reply.send(await renderExportPdf(model));
      } catch (error) {
        if (error instanceof ExportError) {
          return reply.status(error.statusCode).send({
            error: { code: error.code, message: error.message },
          });
        }
        throw error;
      }
    },
  );

  app.post<{ Body: MarkdownReportBody }>(
    "/api/v1/report/markdown",
    { schema: markdownReportSchema },
    async (request) => ({
      markdown: renderMarkdownReport(request.body.report),
    }),
  );

  app.post<{ Body: MarkdownReportBody }>(
    "/api/reports/markdown",
    { schema: markdownReportSchema },
    async (request) => ({
      markdown: renderMarkdownReport(request.body.report),
    }),
  );
}

async function auditLotl(
  body: AuditLotlBody,
  routeOptions: RouteOptions,
  app: FastifyInstance,
) {
  const auditOptions = {
    ...defaultAuditOptions(body.options, routeOptions.config.auditDefaults),
    rpacChain: body.rpacChain,
    context: body.context,
    now: routeOptions.now,
    profile: body.profile,
  };
  if (body.url !== undefined) {
    if (!isUrl(body.url))
      throw app.httpErrors.badRequest("Invalid URL.", { code: "invalid_url" });
    return runAuditFromUrl(body.url, auditOptions, routeOptions.build);
  }
  if (body.content !== undefined) {
    return runAuditFromContent(body.content, auditOptions, routeOptions.build);
  }
  return runAuditFromJson(body.lotl, auditOptions, routeOptions.build);
}

async function withAssessmentProvenance(
  result: TrustedListAuditResult,
  routeOptions: RouteOptions,
  assessmentTime: string,
): Promise<TrustedListAuditResult> {
  return {
    ...result,
    provenance: createAuditProvenance({
      tool: routeOptions.build,
      assessmentTime,
      standards: await loadAppliedStandardsProvenance(),
    }),
  };
}

function lotlText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function exportSnapshot(body: unknown): ExportSnapshot {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ExportError("invalid_snapshot", "The export body must be the saved AuditReport or TrustedListAuditResult object.");
  }
  const record = body as Record<string, unknown>;
  if (Array.isArray(record.results) && typeof record.schemaVersion === "number") {
    return { report: body as AuditReport };
  }
  if (
    typeof record.id === "string" &&
    typeof record.source === "string" &&
    typeof record.ts119612 === "object" &&
    typeof record.ts119602 === "object"
  ) {
    return { result: body as TrustedListAuditResult };
  }
  throw new ExportError(
    "invalid_snapshot",
    "The export body is neither a saved LoTL AuditReport nor a TrustedListAuditResult.",
  );
}
