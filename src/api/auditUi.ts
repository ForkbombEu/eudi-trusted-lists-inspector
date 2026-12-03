import { chromeFooter, chromeHead, chromeTop, projectTitle, repositoryUrl } from "./chrome.js";
import { createFindingPresentation, createResultAxisBlocks } from "../report/findingPresentation.js";

/** Credimi's JSON and code output class contract (DESIGN.md §6). */
const codeDisplayClass =
  "shiki catppuccin-frappe p-4 w-full min-h-0 grow h-full overflow-auto code-display-scroller scrollbar-on-dark text-sm transition-all max-h-[350px]";

/** Lucide icons for the hero band's flow cards (DESIGN.md §8, §9). */
const flowIcons = {
  scrollText:
    '<svg viewBox="0 0 24 24"><path d="M15 12h-5" /><path d="M15 8h-5" /><path d="M19 17V5a2 2 0 0 0-2-2H4" /><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" /></svg>',
  shieldCheck:
    '<svg viewBox="0 0 24 24"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m9 12 2 2 4-4" /></svg>',
  fileText:
    '<svg viewBox="0 0 24 24"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /><path d="M14 2v5a1 1 0 0 0 1 1h5" /><path d="M10 9H8" /><path d="M16 13H8" /><path d="M16 17H8" /></svg>',
};

/** Lucide `download` icon for every download button (DESIGN.md §9). */
const downloadIcon =
  '<svg viewBox="0 0 24 24"><path d="M12 15V3" /><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /></svg>';

/** A dependency-free browser client for the assessment API. */
export function renderAuditUiHtml(version: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    ${chromeHead(projectTitle)}
    <link rel="stylesheet" href="/assets/audit-ui.css" />
  </head>
  <body>
    ${chromeTop()}
    <main>
      <section class="hero-band" aria-labelledby="page-title">
        <div class="container">
          <div class="hero-grid">
            <div>
              <header class="section-intro">
                <div class="section-intro-heading"><h1 class="section-intro-title" id="page-title">Audit a trusted list</h1></div>
                <div class="section-intro-description"><p>Assess a LoTL from a URL or local file, or inspect one TrustedList XML or JSON document. Nothing is sent until you run an audit.</p></div>
              </header>
              <div class="action-row">
                <a class="btn btn-lg btn-on-primary" href="#audit">Run an audit</a>
                <a class="btn btn-lg btn-outline-on-primary" href="/docs">Read the API docs</a>
              </div>
              <p class="hero-meta">Open source · Apache-2.0 · <span class="data">v${version}</span></p>
            </div>
            <ol class="hero-flow" aria-label="How it works">
              <li class="hero-flow-wallet">
                <span class="hero-flow-icon" aria-hidden="true">${flowIcons.scrollText}</span>
                <div>
                  <p class="hero-flow-title">Trusted lists</p>
                  <p class="hero-flow-detail">LoTL and its pointers · TL · LoTE · XML · JSON · JWS</p>
                </div>
              </li>
              <li class="hero-flow-verifier">
                <span class="hero-flow-icon" aria-hidden="true">${flowIcons.shieldCheck}</span>
                <div>
                  <p class="hero-flow-title">Schema, signature and certificate checks</p>
                  <p class="hero-flow-detail">ETSI TS 119 612 · TS 119 602 profiles · XAdES · JAdES · X.509</p>
                </div>
              </li>
              <li class="hero-flow-credential">
                <span class="hero-flow-icon" aria-hidden="true">${flowIcons.fileText}</span>
                <div>
                  <p class="hero-flow-title">Evidence report</p>
                  <p class="hero-flow-detail">Rule ID · status · evidence · JSON · Markdown · PDF</p>
                </div>
              </li>
            </ol>
          </div>
          <dl class="hero-facts">
            <div><dt>Inputs</dt><dd>URL, local file or pasted content</dd></div>
            <div><dt>Standards</dt><dd>ETSI TS 119 612 and TS 119 602</dd></div>
            <div><dt>Outputs</dt><dd>JSON, Markdown and PDF reports</dd></div>
            <div><dt>Interfaces</dt><dd>Web UI, REST API and CLI</dd></div>
          </dl>
        </div>
      </section>
      <section class="page-section" id="audit" aria-labelledby="audit-title">
        <div class="container">
          <header class="section-intro">
            <div class="section-intro-heading"><h2 class="section-intro-title" id="audit-title">Run an audit</h2></div>
            <div class="section-intro-description"><p>Choose what to assess, then provide it by URL, local file, or pasted content.</p></div>
          </header>
          <div class="tabs" id="input-tabs" role="tablist" aria-label="Input type">
            <button class="tab-btn" id="lotl-tab" type="button" role="tab" aria-selected="true" aria-controls="lotl-panel" data-panel="lotl">LoTL</button>
            <button class="tab-btn" id="artifact-tab" type="button" role="tab" aria-selected="false" aria-controls="artifact-panel" tabindex="-1" data-panel="artifact">TrustedList XML/JSON</button>
          </div>
          <form id="audit-form" class="audit-form" novalidate>
            <div class="audit-panel" id="lotl-panel" role="tabpanel" aria-labelledby="lotl-tab">
              <p class="audit-hint">Use a JSON, compact JWS, or ETSI TS 119 612 XML LoTL URL, or choose a local XML, JSON, or JWS file.</p>
              <div class="form-row">
                <label class="form-field form-field-grow" for="lotl-url"><span class="subsection-heading">LoTL URL</span><input id="lotl-url" type="url" placeholder="https://ec.europa.eu/tools/lotl/eu-lotl.xml" /></label>
                <span class="audit-or">or</span>
                <label class="btn btn-outline btn-lg btn-file" for="lotl-file"><span>Upload LoTL XML, JSON, or JWS file</span><input id="lotl-file" type="file" accept="application/xml,text/xml,application/json,application/jose,.xml,.json,.jws" /></label>
              </div>
              <p class="file-name" id="lotl-file-name">No file selected</p>
            </div>
            <div class="audit-panel" id="artifact-panel" role="tabpanel" aria-labelledby="artifact-tab" hidden>
              <p class="audit-hint">Assess one TrustedList XML, JSON, or JWS document from a URL, local file, or pasted content.</p>
              <div class="form-row">
                <label class="form-field form-field-grow" for="artifact-url"><span class="subsection-heading">TrustedList URL</span><input id="artifact-url" type="url" placeholder="https://example.org/trusted-list.xml" /></label>
                <span class="audit-or">or</span>
                <label class="btn btn-outline btn-lg btn-file" for="artifact-file"><span>Upload TrustedList XML or JSON file</span><input id="artifact-file" type="file" accept="application/xml,text/xml,application/json,.xml,.json,.jws" /></label>
              </div>
              <p class="file-name" id="artifact-file-name">No file selected</p>
              <label class="form-field" for="artifact-content"><span class="subsection-heading">Paste TrustedList XML or JSON</span><textarea id="artifact-content" rows="9" spellcheck="false" placeholder="&lt;TrustServiceStatusList …&gt; or { … }"></textarea></label>
            </div>
            <details class="disclosure">
              <summary>Advanced options</summary>
              <div class="disclosure-body audit-options">
                <div class="form-row">
                  <label class="form-field form-field-sm" for="timeout-ms"><span class="subsection-heading">Timeout (ms)</span><input id="timeout-ms" type="number" min="1" value="15000" /></label>
                  <label class="form-field form-field-sm lotl-only" id="concurrency-field" for="concurrency"><span class="subsection-heading">Pointer concurrency</span><input id="concurrency" type="number" min="1" value="4" /></label>
                </div>
                <div class="audit-switches">
                  <label class="switch"><input id="strict" type="checkbox" role="switch" /><span class="switch-track" aria-hidden="true"></span><span>Strict mode</span></label>
                  <label class="switch"><input id="json-checks" type="checkbox" role="switch" checked /><span class="switch-track" aria-hidden="true"></span><span>Include JSON LoTE checks</span></label>
                  <label class="switch lotl-only" id="fetch-pointers-field"><input id="fetch-pointers" type="checkbox" role="switch" checked /><span class="switch-track" aria-hidden="true"></span><span>Fetch LoTL pointers</span></label>
                </div>
                <div class="form-row">
                  <label class="form-field form-field-sm" for="profile"><span class="subsection-heading">Named profile</span><select id="profile"><option value="">Default ETSI/base</option><option value="aptitude-pr135-1941b7f">APTITUDE PR #135 pilot (explicit)</option></select></label>
                  <label class="form-field form-field-grow" for="aptitude-lote-type"><span class="subsection-heading">Requested LoTE type (pilot)</span><select id="aptitude-lote-type"><option value="http://uri.etsi.org/19602/LoTEType/EUPIDProvidersList">PID Provider</option><option value="http://uri.etsi.org/19602/LoTEType/EUWalletProvidersList">Wallet Provider</option><option value="http://uri.etsi.org/19602/LoTEType/EUWRPACProvidersList">WRPAC Provider</option><option value="http://uri.etsi.org/19602/LoTEType/EUWRPRCProvidersList">WRPRC Provider</option><option value="http://uri.etsi.org/19602/LoTEType/EUPubEAAProvidersList">PuB-EAA Provider</option><option value="http://uri.etsi.org/19602/LoTEType/EURegistrarsAndRegistersList">Registrar and Register</option><option value="http://aptitude-consortium.github.io/LoTEType/EAAProvidersList">EAA Provider</option></select></label>
                </div>
                <label class="form-field" for="aptitude-signer-material"><span class="subsection-heading">Pilot signer certificate material (JSON)</span><textarea id="aptitude-signer-material" rows="3" spellcheck="false" placeholder='{"profileId":"aptitude-pr135-1941b7f","requestedLoteType":"…","source":"…","origin":"…","independentlyAuthenticated":false,"certificates":["…"]}'></textarea></label>
              </div>
            </details>
            <div class="audit-actions"><button class="btn btn-primary btn-lg" id="submit" type="submit">Run audit</button></div>
          </form>
        </div>
      </section>
      <section id="result" class="page-section" aria-labelledby="result-title" aria-live="polite" hidden>
        <div class="container">
          <header class="section-intro">
            <div class="section-intro-heading result-intro-heading">
              <h2 class="section-intro-title" id="result-title">Assessment result</h2>
              <div class="result-actions result-export-actions" id="export-actions" hidden>
                <button class="btn btn-md btn-outline result-export-button" id="copy-run-link" type="button">Copy link</button>
                <button class="btn btn-md btn-outline result-export-button" id="rerun" type="button">Run again</button>
                <button class="btn btn-md btn-primary result-export-button" id="download-analysis-pdf" type="button"><span class="download-icon" aria-hidden="true">${downloadIcon}</span><span>Download analysis PDF</span></button>
              </div>
            </div>
            <p class="result-view-status export-status" id="export-status" role="status" aria-live="polite"></p>
            <p class="run-meta" id="run-meta" hidden></p>
            <div class="section-intro-description"><p>Findings are grouped by assessed list; every check keeps its machine status and, for non-final results, an explanation of what is missing and whose action is needed.</p></div>
          </header>
          <div id="summary" class="metric-grid"></div>
          <div id="provenance" class="provenance-panel" hidden></div>
          <div id="run-history" class="provenance-panel run-history" hidden></div>
          <div class="tabs result-tabs" id="result-tabs" role="tablist" aria-label="Result views">
            <button class="tab-btn" id="findings-tab" type="button" role="tab" aria-selected="true" aria-controls="findings-result">Findings</button>
            <button class="tab-btn" id="json-tab" type="button" role="tab" aria-selected="false" aria-controls="json-panel" tabindex="-1">JSON</button>
            <button class="tab-btn" id="markdown-tab" type="button" role="tab" aria-selected="false" aria-controls="markdown-result" tabindex="-1">Markdown</button>
          </div>
          <div id="findings-result" class="result-groups" role="tabpanel" aria-labelledby="findings-tab"></div>
          <div class="result-output" id="json-panel" role="tabpanel" aria-labelledby="json-tab" hidden>
            <div class="result-actions">
              <button class="btn btn-sm btn-outline" id="download-json" type="button">Download JSON</button>
              <button class="btn btn-sm btn-copy result-copy-button" id="copy-json" type="button" aria-label="Copy to clipboard"><svg viewBox="0 0 24 24" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg></button>
            </div>
            <p class="result-view-status" id="json-view-status" role="status" aria-live="polite">Run an audit, then open this tab to prepare the JSON view. The complete JSON is always available with Download JSON.</p>
            <pre id="json-result" class="${codeDisplayClass}" tabindex="0"></pre>
          </div>
          <p class="result-view-status" id="markdown-view-status" role="status" aria-live="polite" hidden></p>
          <pre id="markdown-result" class="${codeDisplayClass}" tabindex="0" role="tabpanel" aria-labelledby="markdown-tab" hidden></pre>
        </div>
      </section>
    </main>
    <div class="alert alert-destructive alert-floating" id="form-alert" role="alert" hidden>
      <svg class="alert-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>
      <div><p class="alert-title" id="form-alert-title">Audit failed</p><p class="alert-body" id="form-alert-body"></p></div>
      <button class="btn btn-sm btn-ghost" id="form-alert-dismiss" type="button">Dismiss</button>
    </div>
    ${chromeFooter()}
    <script>console.log("%cEUDI Trust Inspector%c Credimi audit UI", "background:#220E7E;color:#FAFAFA;padding:5px 9px;font-weight:800;border-radius:6px 0 0 6px;", "background:#EEEAFE;color:#2F294B;padding:5px 9px;font-weight:700;border-radius:0 6px 6px 0;");</script>
    <script src="/assets/audit-ui.js" defer></script>
  </body>
</html>`;
}

/**
 * The client uses the same presentation factory as the server-side reports.
 * Embedding its compiled source avoids a second mapping and a bundler. When the
 * server runs through tsx (`npm run dev:api`), esbuild's keepNames wraps named
 * functions in `__name(...)` calls that the embedded source carries along, so
 * the script defines esbuild's helper itself; under tsc the calls are absent.
 */
const findingPresentationRuntime = `const __name = (target, value) => Object.defineProperty(target, "name", { value, configurable: true });
  const findingPresentation = (${createFindingPresentation.toString()})();
  const axisBlocksFor = (${createResultAxisBlocks.toString()})();`;

export const auditUiScript = `
(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("audit-form"), result = $("result"), alertBox = $("form-alert"), submit = $("submit");
  let activePanel = "lotl", latest = null, latestIsReport = false, filterStatus = null, currentRun = null;
  let groupViews = [], filterControls = [], renderGeneration = 0;
  let jsonCache = null, markdownCache = "", jsonViewGeneration = -1, markdownViewGeneration = -1, jsonPreparing = false;
  const objectUrls = new Set();
  const previewLimit = 300000, rowsPerPage = 100;
  const repositoryUrl = ${JSON.stringify(repositoryUrl)};
  const downloadIcon = '${downloadIcon}';
  const exportFormats = [["json", "JSON"], ["markdown", "Markdown"], ["pdf", "PDF"]];
  let openMenu = null;
  ${findingPresentationRuntime}
  const fileName = (input, output) => input.addEventListener("change", () => { $(output).textContent = input.files[0] ? input.files[0].name : "No file selected"; });
  fileName($("lotl-file"), "lotl-file-name"); fileName($("artifact-file"), "artifact-file-name");

  function setupTabs(tabs, onSelect) {
    const select = (tab) => {
      tabs.forEach((item) => {
        const selected = item === tab;
        item.setAttribute("aria-selected", String(selected));
        item.tabIndex = selected ? 0 : -1;
        $(item.getAttribute("aria-controls")).hidden = !selected;
      });
      if (onSelect) onSelect(tab);
    };
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => select(tab));
      tab.addEventListener("keydown", (event) => {
        const visible = tabs.filter((item) => !item.hidden);
        const index = visible.indexOf(tab);
        const next = { ArrowRight: visible[(index + 1) % visible.length], ArrowLeft: visible[(index - 1 + visible.length) % visible.length], Home: visible[0], End: visible[visible.length - 1] }[event.key];
        if (!next) return;
        event.preventDefault();
        next.focus();
        select(next);
      });
    });
  }

  setupTabs([$("lotl-tab"), $("artifact-tab")], (tab) => {
    if (!tab.getAttribute("data-panel")) return;
    activePanel = tab.getAttribute("data-panel");
    $("concurrency-field").hidden = activePanel !== "lotl";
    $("fetch-pointers-field").hidden = activePanel !== "lotl";
  });
  setupTabs([$("findings-tab"), $("json-tab"), $("markdown-tab")], (tab) => {
    if (tab === $("json-tab")) ensureJsonView();
    else if (tab === $("markdown-tab")) ensureMarkdownView();
  });

  function showError(text, title = "Audit failed") { $("form-alert-title").textContent = title; $("form-alert-body").textContent = text; alertBox.hidden = false; }
  $("form-alert-dismiss").addEventListener("click", () => { alertBox.hidden = true; });
  const options = () => ({ timeoutMs: Number($("timeout-ms").value), strict: $("strict").checked, includeJsonLoteChecks: $("json-checks").checked });
  const profileSelection = () => {
    const id = $("profile").value;
    if (!id) return undefined;
    const material = $("aptitude-signer-material").value.trim();
    return { id, requestedLoteType: $("aptitude-lote-type").value, signerMaterial: material ? JSON.parse(material) : undefined };
  };
  const contentType = (file) => file.type || (file.name.endsWith(".xml") ? "application/xml" : "application/json");
  async function read(file) { return file.text(); }
  function error(text) { throw new Error(text); }
  function failure(body, fallback) { const cause = new Error(body.error?.message || fallback); cause.code = body.error?.code; return cause; }
  async function request(url, payload) { const response = await fetch(url, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(payload) }); const body = await response.json().catch(() => ({})); if (!response.ok) throw failure(body, "The audit request failed."); return body; }
  async function getJson(url) { const response = await fetch(url); const body = await response.json().catch(() => ({})); if (!response.ok) throw failure(body, "The request failed."); return body; }

  function invalidatePendingWork() {
    renderGeneration += 1; jsonCache = null; markdownCache = ""; jsonPreparing = false;
    jsonViewGeneration = -1; markdownViewGeneration = -1;
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.clear();
    $("export-actions").hidden = true; $("export-status").textContent = "";
    $("download-analysis-pdf").disabled = false;
  }

  /** The saved-run request for the active input: a URL, an uploaded file or pasted content. */
  async function runRequest() {
    if (activePanel === "lotl") {
      const url = $("lotl-url").value.trim(), file = $("lotl-file").files[0];
      const lotlOptions = { ...options(), concurrency:Number($("concurrency").value), fetch:$("fetch-pointers").checked };
      if (url) return { target:"lotl", url, options:lotlOptions, profile:profileSelection() };
      if (file) return { target:"lotl", content:await read(file), fileName:file.name, contentType:contentType(file), options:lotlOptions, profile:profileSelection() };
      error("Provide a LoTL URL or choose an XML or JSON file.");
    }
    const url = $("artifact-url").value.trim(), file = $("artifact-file").files[0], content = $("artifact-content").value.trim();
    if (url) return { target:"artifact", url, options:options(), profile:profileSelection() };
    if (file) return { target:"artifact", content:await read(file), fileName:file.name, contentType:contentType(file), options:options(), profile:profileSelection() };
    if (content) return { target:"artifact", content, options:options(), profile:profileSelection() };
    error("Provide a TrustedList URL, choose a file, or paste TrustedList XML or JSON.");
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault(); alertBox.hidden = true; submit.disabled = true; submit.textContent = "Running audit…"; invalidatePendingWork();
    try {
      const { run } = await request("/api/v1/runs", await runRequest());
      openRun(run, true);
      result.scrollIntoView({behavior:"smooth", block:"start"});
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : "The audit could not be started.");
    } finally {
      submit.disabled = false;
      submit.textContent = "Run audit";
    }
  });

  /** Show a saved run; push its /runs/<id> address when it was just created. */
  function openRun(run, push) {
    invalidatePendingWork();
    currentRun = run;
    const response = run.response;
    if (response.report) { latest = response.report; render(response.report, response.markdown, response.report.provenance); }
    else { latest = response.result; render(response.result, "", response.result.provenance); }
    renderRunMeta(run);
    result.hidden = false;
    if (push) window.history.pushState({ runId: run.id }, "", runHref(run.id));
    loadHistory(run);
  }
  const runHref = (id) => "/runs/" + encodeURIComponent(id);
  /** Run IDs are base64url, so the path segment is used as it is. */
  function runIdFromLocation() {
    const path = window.location.pathname;
    return path.startsWith("/runs/") ? path.slice("/runs/".length).replace(/[/]$/, "") : null;
  }
  async function loadFromLocation() {
    const id = runIdFromLocation();
    if (!id) { currentRun = null; result.hidden = true; return; }
    try {
      const { run } = await getJson("/api/v1/runs/" + encodeURIComponent(id));
      openRun(run, false);
      result.scrollIntoView({behavior:"smooth", block:"start"});
    } catch (cause) {
      currentRun = null; result.hidden = true;
      if (cause.code === "run_not_found") showError("This link does not match a saved run. Check that it was copied completely.", "Run not found");
      else showError(cause instanceof Error ? cause.message : "The saved run could not be loaded.", "Run could not be loaded");
    }
  }
  window.addEventListener("popstate", () => { alertBox.hidden = true; loadFromLocation(); });

  const pad = (value) => String(value).padStart(2, "0");
  function formatTime(iso) { const date = new Date(iso); return pad(date.getDate()) + "/" + pad(date.getMonth() + 1) + "/" + date.getFullYear() + " " + pad(date.getHours()) + ":" + pad(date.getMinutes()); }
  function formatBytes(bytes) { return bytes < 1024 ? bytes + " B" : bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(1) + " MB"; }
  const sourceLabel = (run) => run.source.kind === "url" ? run.source.url : (run.source.fileName || "pasted content");
  function renderRunMeta(run) {
    const meta = $("run-meta");
    meta.replaceChildren(cell("span", "", "Saved run of " + formatTime(run.createdAt) + " · " + (run.target === "lotl" ? "LoTL" : "TrustedList") + " "));
    if (run.source.kind === "url") {
      const link = cell("a", "", run.source.url);
      link.href = run.source.url; link.target = "_blank"; link.rel = "noopener noreferrer";
      meta.append(link);
    } else {
      meta.append(cell("span", "", sourceLabel(run) + " (" + formatBytes(run.contentBytes) + ") · "));
      const download = cell("a", "", "Download uploaded file");
      download.href = "/api/v1/runs/" + encodeURIComponent(run.id) + "/content";
      meta.append(download);
    }
    meta.hidden = false;
  }

  /** Runs of the same URL or of byte-identical content, newest first. */
  async function loadHistory(run) {
    const panel = $("run-history"), generation = renderGeneration;
    panel.hidden = true; panel.replaceChildren();
    let runs;
    try { runs = (await getJson("/api/v1/runs/" + encodeURIComponent(run.id) + "/history")).runs; }
    catch (cause) { if (generation === renderGeneration) { panel.replaceChildren(cell("p", "eyebrow", "Run history"), cell("p", "group-detail", "The run history could not be loaded: " + cause.message)); panel.hidden = false; } return; }
    if (generation !== renderGeneration) return;
    const wrap = cell("div", "test-table-wrap"), table = cell("table", "test-table run-history-table"), head = cell("thead"), headRow = cell("tr"), body = cell("tbody");
    for (const label of ["When", "Source", "Tool", "Failed", "Warnings", "Passed", "Unresolved", "Content SHA-256"]) headRow.append(cell("th", "", label));
    head.append(headRow);
    runs.forEach((entry, index) => {
      const row = cell("tr"), when = cell("td"), content = cell("td", "data");
      if (entry.id === run.id) { row.setAttribute("aria-current", "page"); when.append(cell("strong", "", formatTime(entry.createdAt) + " (this run)")); }
      else { const link = cell("a", "", formatTime(entry.createdAt)); link.href = runHref(entry.id); when.append(link); }
      const older = runs[index + 1];
      content.append(cell("span", "", entry.contentSha256 ? entry.contentSha256.slice(0, 12) : "not recorded"));
      if (older && entry.contentSha256 && older.contentSha256 && entry.contentSha256 !== older.contentSha256) content.append(cell("span", "status-chip check-warn run-content-changed", "changed"));
      row.append(when, cell("td", "", sourceLabel(entry)), cell("td", "data", entry.tool.version + (entry.tool.revision ? " (" + entry.tool.revision.slice(0, 7) + ")" : "")));
      for (const count of [entry.counts.byStatus.fail, entry.counts.byStatus.warn, entry.counts.byStatus.pass, entry.counts.unresolved]) row.append(cell("td", "data", String(count || 0)));
      row.append(content);
      body.append(row);
    });
    table.append(head, body); wrap.append(table);
    const note = (runs.length === 1 ? "No other run has audited this URL or identical content yet." : runs.length + " runs of this URL or of identical content (same SHA-256), newest first.") + " Counts are the strict ETSI findings, as in the exports; the cards above also count the fixture-readiness, FCAF and negative-scenario checks.";
    panel.replaceChildren(cell("p", "eyebrow", "Run history"), cell("p", "group-detail", note), wrap);
    panel.hidden = false;
  }

  function checksForArtifact(artifact) { return [fetchCheck(artifact), ...(artifact.ts119612?.checks || []), ...(artifact.ts119602?.checks || []), ...(artifact.referenceProfiles?.eudiRiTs119612?.checks || []), ...(artifact.referenceProfiles?.weBuildTs119612?.checks || [])].filter(Boolean); }
  function fetchCheck(artifact) { const fetch = artifact.fetch; if (!fetch) return null; const url = fetch.finalUrl || artifact.source || artifact.location; if (!fetch.attempted) return { id:"fetch.not_attempted", category:"fetch", status:"not_checked", severity:"info", message:"This TrustedList was not fetched.", evidence:url }; return { id:"fetch.url", category:"fetch", status:fetch.ok ? "pass" : "fail", severity:fetch.ok ? "info" : "error", message:fetch.ok ? "Fetched from " + url + "." : "Fetch failed for " + url + (fetch.error ? ": " + fetch.error : "."), evidence:url }; }
  function fcafChecks(readiness) { return (readiness?.scenarios || []).map(scenario => ({ id:"fcaf." + scenario.id, category:"fcaf", status:scenario.status === "ready" ? "pass" : scenario.status === "partially_ready" ? "warn" : scenario.status === "not_ready" ? "fail" : "not_checked", message:scenario.missingPrerequisites?.length ? scenario.missingPrerequisites.join(" ") : "Scenario is " + scenario.status.replace("_", " ") + ".", evidence:scenario.evidence })); }
  function negativeFixtureChecks(descriptors) { return (descriptors || []).map(descriptor => ({ id:"negative_fixture." + descriptor.id, category:"negative fixture", status:descriptor.status === "ready" ? "pass" : descriptor.status === "partially_ready" ? "warn" : descriptor.status === "not_ready" ? "fail" : "not_checked", message:descriptor.missingPrerequisites?.length ? descriptor.title + ": " + descriptor.missingPrerequisites.join(" ") : descriptor.title + " is ready to model.", evidence:descriptor.evidence })); }
  const categoryTitles = { fetch:"TrustedList retrieval", parse:"Content parsing", schema:"Schema validation", structure:"TrustedList structure", dates:"Date checks", signature:"Signature evidence", xades:"Advanced signature evidence", services:"Trust service details", certificates:"Certificate evidence", profile:"Profile requirements", fcaf:"FCAF trust scenario", "negative fixture":"Negative scenario readiness" };
  const phraseOverrides = { "fixture_readiness.source_reachable":"whether a referenced TrustedList can be reached", "fixture_readiness.artifact_type_detected":"whether the TrustedList type is recognised", "fixture_readiness.ts119612_checks_run":"whether applicable XML checks were run", "fixture_readiness.json_lote_checks_run":"whether applicable JSON LoTE checks were run", "fixture_readiness.access_ca_or_wrpac_role_present":"whether an Access CA or WRPAC role is present", "fixture_readiness.trust_anchor_extractable":"whether a trust anchor can be extracted", "fixture_readiness.signing_certificate_evidence":"whether signing-certificate evidence is available", "fixture_readiness.next_update_current":"whether the next update is current", "fixture_readiness.mime_type_consistency":"whether MIME type and content agree", "fixture_readiness.rpac_chain_assessed":"whether an RPAC certificate chain was assessed" };
  const words = { ts119612:"TS 119 612", ts119602:"TS 119 602", fcaf:"FCAF", eudi:"EUDI", ri:"RI", lote:"LoTE", lotl:"LoTL", rpac:"RPAC", wrpac:"WRPAC", wrprc:"WRPRC", jades:"JAdES", xades:"XAdES", uri:"URI", url:"URL", http:"HTTP", ok:"OK", ca:"CA", id:"ID", mime:"MIME", json:"JSON", xml:"XML" };
  function short(text, length) { return text.length < length ? text : text.slice(0, Math.max(0, length - 1)).replace(/\\s+\\S*$/, "") + "…"; }
  function humanize(value) { return value.split(/[._-]+/).filter(Boolean).map(word => words[word.toLowerCase()] || word.replace(/_/g, " ")).join(" "); }
  function checkDescription(item) { const phrase = phraseOverrides[item.id] || (item.id.startsWith("fetch.") ? "whether the TrustedList can be retrieved" : item.id.startsWith("negative_fixture.") ? "whether this negative test scenario is ready" : item.id.startsWith("fcaf.") ? "whether this FCAF trust scenario has its required evidence" : humanize(item.id.replace(/^(ts119612|ts119602|json_lote|we_build|eudi_ri|profile)\\./, ""))); return short("Checks " + phrase + ".", 80); }
  function checkTitle(item) { return short(categoryTitles[item.category] || (item.category ? humanize(item.category) + " checks" : "Assessment check"), 50); }

  function statusChip(info, count) { return count + " " + info.plural.toLowerCase(); }
  function outcomeChips(view) {
    const summary = findingPresentation.summarize(view.checks), row = cell("div", "result-outcome");
    for (const info of summary.statuses) {
      const count = summary.byStatus[info.status];
      if (!count) continue;
      const button = cell("button", "status-chip outcome-chip status-filter check-" + info.status, statusChip(info, count));
      button.type = "button";
      button.setAttribute("data-status", info.status);
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", statusChip(info, count) + " checks; show only these checks in this group");
      button.addEventListener("click", () => {
        if (view.filter === info.status) {
          view.setFilter(null);
          if (view.chipOpened) view.setExpanded(false);
          view.chipOpened = false;
          return;
        }
        if (!view.filter) view.chipOpened = !view.expanded;
        view.setFilter(info.status);
        view.setExpanded(true);
      });
      view.chips.push(button);
      row.append(button);
    }
    return row;
  }
  function groupDescription(kind, metadata) { return { fixture:"Fixture readiness describes test inputs; it is not a production trust decision.", fcaf:"These are fixture-readiness results, not verifier trust decisions.", negative:"The source TrustedLists are not altered to create these scenarios.", artifact:"Detected as " + metadata.format + (metadata.kind ? " / " + metadata.kind : "") + "." }[kind]; }
  function groupsFor(report) {
    const groups = [];
    const artifactGroup = (artifact, title, exportScope) => {
      const checks = checksForArtifact(artifact), format = artifact.detected?.format || "unknown", kind = artifact.detected?.artifactKind || "unknown";
      groups.push({ title, checks, exportScope, description:groupDescription("artifact", { format, kind }) });
      for (const block of axisBlocksFor(artifact)) {
        groups.push({
          title: block.title + " — separate result axis",
          checks: block.checks,
          axis: true,
          description: block.statement + " Axis status: " + block.status + ". " + block.details.map((detail) => detail.label + ": " + detail.value + ".").join(" "),
        });
      }
    };
    if (Array.isArray(report.results)) {
      if (report.lotlAssessment) artifactGroup(report.lotlAssessment, "LoTL assessment", { kind:"list", resultId:report.lotlAssessment.id });
      if (report.fixtureReadiness) { const checks = report.fixtureReadiness.checks || []; groups.push({ title:"Fixture readiness", checks, description:groupDescription("fixture", {}) }); }
      if (report.fcafTrustedAuthorities) { const checks = fcafChecks(report.fcafTrustedAuthorities); groups.push({ title:"FCAF trusted authorities", checks, description:groupDescription("fcaf", {}) }); }
      if (report.negativeFixtureDescriptors) { const checks = negativeFixtureChecks(report.negativeFixtureDescriptors); groups.push({ title:"Negative fixture descriptors", checks, description:groupDescription("negative", {}) }); }
      for (const artifact of report.results) {
        const url = artifact.fetch?.finalUrl || artifact.source || artifact.location;
        artifactGroup(artifact, (artifact.fetch?.attempted ? "Fetched TrustedList: " : "TrustedList: ") + url, { kind:"list", resultId:artifact.id });
      }
    } else {
      artifactGroup(report, "Single TrustedList: " + (report.source || "browser input"), { kind:"artifact" });
    }
    return groups;
  }
  function cell(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; }

  function evidencePreview(value) {
    let text;
    try { text = typeof value === "string" ? value : JSON.stringify(value); } catch { text = String(value); }
    if (text === undefined) text = String(value);
    return text.length > 4000 ? text.slice(0, 3999) + "… (truncated here; the complete evidence remains in the JSON result)" : text;
  }
  function explanationTerms(explanation) {
    const list = cell("dl", "check-explanation-list");
    const entry = (term, text) => { if (!text) return; list.append(cell("dt", "", term), cell("dd", "", text)); };
    entry("What the rule tests", explanation.whatItTests);
    entry("Why this result", explanation.why);
    entry("Action or evidence needed", explanation.action);
    entry("Source", explanation.source);
    entry("Implementation", explanation.implementationStatus === "not_implemented" ? "Rule not implemented by the Inspector" : explanation.implementationStatus === "implemented" ? "Rule implemented" : "Implementation status not asserted");
    entry("Note", explanation.implementationNote);
    for (const axis of explanation.axes || []) entry("Result axis", axis.label + (axis.detail ? " — " + axis.detail : ""));
    return list;
  }
  function renderCheck(item) {
    const row = cell("tr"), name = cell("td"), state = cell("td"), message = cell("td", "check-message");
    row.setAttribute("data-status", item.status);
    name.append(cell("strong", "check-title", checkTitle(item)), cell("div", "check-id", item.id + ": " + checkDescription(item)));
    const info = findingPresentation.presentStatus(item.status);
    const chip = cell("span", "status-chip check-status check-" + item.status, info.chipLabel);
    chip.setAttribute("data-status", item.status);
    state.append(chip);
    message.append(cell("div", "check-message-text", item.message));
    if (info.unresolved || item.status === "not_applicable" || !info.known) {
      const details = cell("details", "check-explanation");
      details.append(cell("summary", "", "Why this result"), explanationTerms(findingPresentation.explain(item)));
      message.append(details);
    }
    if (item.evidence !== undefined) {
      const details = cell("details", "check-evidence");
      details.append(cell("summary", "", "View evidence"), cell("pre", "check-evidence-pre", evidencePreview(item.evidence)));
      message.append(details);
    }
    row.append(name, state, message);
    return row;
  }
  const statusRank = { fail:0, warn:1, inconclusive:2, unsupported:3, not_checked:4, not_applicable:5, pass:6 };
  const rank = (item) => statusRank[item.check.status] ?? 3;
  const sortOrders = [["none", "↕", "Sort by status, failures first", null], ["ascending", "↓", "Sort by status, passes first", (a, b) => rank(a) - rank(b) || a.index - b.index], ["descending", "↑", "Restore the original order", (a, b) => rank(b) - rank(a) || a.index - b.index]];
  function createCheckTable(checks) {
    const container = cell("div", "check-table"), wrap = cell("div", "test-table-wrap findings-table-wrap"), table = cell("table", "test-table findings-table"), head = cell("thead"), headRow = cell("tr"), rows = cell("tbody"), statusHead = cell("th"), sort = cell("button", "sort-btn", "Status"), indicator = cell("span", "sort-indicator"), footer = cell("div", "check-pagination"), count = cell("span", "check-pagination-count"), more = cell("button", "btn btn-sm btn-outline", "Show more checks");
    let order = 0, filter = null, limit = rowsPerPage;
    const entries = checks.map((check, index) => ({ check, index }));
    const matching = () => filter ? entries.filter((entry) => findingPresentation.matches(entry.check, filter)) : entries;
    const ordered = () => { const list = matching(), compare = sortOrders[order][3]; return compare ? [...list].sort(compare) : list; };
    const draw = () => {
      const [state, glyph, next] = sortOrders[order], list = ordered(), shown = list.slice(0, limit);
      statusHead.setAttribute("aria-sort", state); indicator.textContent = glyph; sort.title = next;
      rows.replaceChildren(...shown.map((entry) => renderCheck(entry.check)));
      count.textContent = "Showing " + shown.length + " of " + list.length + " " + (filter ? "matching " : "") + "check record(s).";
      more.hidden = shown.length >= list.length;
    };
    sort.type = "button"; indicator.setAttribute("aria-hidden", "true"); sort.append(indicator);
    sort.addEventListener("click", () => { order = (order + 1) % sortOrders.length; limit = rowsPerPage; draw(); });
    statusHead.append(sort);
    headRow.append(cell("th", "", "Check"), statusHead, cell("th", "", "Message"));
    head.append(headRow); table.append(head, rows); wrap.append(table);
    more.type = "button"; more.addEventListener("click", () => { limit += rowsPerPage; draw(); });
    footer.append(count, more); container.append(wrap, footer);
    draw();
    return { wrap: container, setFilter: (value) => { filter = value; limit = rowsPerPage; draw(); } };
  }
  function closeMenu(focusTrigger) {
    if (!openMenu) return;
    const menu = openMenu;
    openMenu = null;
    menu.list.hidden = true;
    menu.trigger.setAttribute("aria-expanded", "false");
    if (focusTrigger) menu.trigger.focus();
  }
  document.addEventListener("click", (event) => { if (openMenu && !openMenu.wrap.contains(event.target)) closeMenu(false); });
  function downloadMenu(group, index, statusLine) {
    const wrap = cell("div", "download-menu"), trigger = cell("button", "btn btn-md btn-primary download-menu-trigger"), icon = cell("span", "download-icon"), list = cell("div", "download-menu-list"), items = [];
    const menu = { wrap, trigger, list };
    icon.setAttribute("aria-hidden", "true"); icon.innerHTML = downloadIcon;
    trigger.type = "button"; trigger.append(icon, cell("span", "", "Download"));
    list.id = "result-group-" + index + "-downloads"; list.setAttribute("role", "menu"); list.setAttribute("aria-label", "Download format"); list.hidden = true;
    trigger.setAttribute("aria-haspopup", "menu"); trigger.setAttribute("aria-expanded", "false"); trigger.setAttribute("aria-controls", list.id);
    trigger.setAttribute("aria-label", "Download this list: " + group.title);
    trigger.title = "Download the complete JSON, Markdown or PDF for this scope; it works collapsed, expanded or filtered.";
    const open = () => { closeMenu(false); openMenu = menu; list.hidden = false; trigger.setAttribute("aria-expanded", "true"); items[0].focus(); };
    trigger.addEventListener("click", () => { if (openMenu === menu) closeMenu(false); else open(); });
    trigger.addEventListener("keydown", (event) => { if (event.key === "ArrowDown" && openMenu !== menu) { event.preventDefault(); open(); } });
    for (const [format, label] of exportFormats) {
      const item = cell("button", "btn btn-sm btn-ghost download-menu-item", label);
      item.type = "button"; item.tabIndex = -1; item.setAttribute("role", "menuitem");
      item.setAttribute("aria-label", "Download " + label + " for this list: " + group.title);
      item.addEventListener("click", () => { closeMenu(true); downloadExport(format, group.exportScope, statusLine, trigger); });
      items.push(item);
    }
    list.addEventListener("keydown", (event) => {
      const current = items.indexOf(document.activeElement);
      const next = { ArrowDown: items[(current + 1) % items.length], ArrowUp: items[(current - 1 + items.length) % items.length], Home: items[0], End: items[items.length - 1] }[event.key];
      if (next) { event.preventDefault(); next.focus(); }
      else if (event.key === "Escape") { event.preventDefault(); closeMenu(true); }
      else if (event.key === "Tab") closeMenu(false);
    });
    list.append(...items); wrap.append(trigger, list);
    return wrap;
  }
  function renderGroup(group, index, open) {
    const section = cell("section", "result-group"), head = cell("div", "result-group-head"), summary = cell("div", "result-group-summary");
    summary.append(cell("h3", "subsection-heading result-group-title", group.title), cell("p", "group-detail", group.description));
    head.append(summary);
    section.append(head);
    if (group.exportScope) {
      const actions = cell("div", "result-actions group-export-actions"), statusLine = cell("p", "result-view-status group-export-status");
      statusLine.setAttribute("role", "status"); statusLine.setAttribute("aria-live", "polite");
      actions.append(downloadMenu(group, index, statusLine));
      head.append(actions);
      section.append(statusLine);
    }
    if (!group.checks.length) { summary.append(cell("p", "group-detail", "No individual findings were returned for this group.")); return { section, checks:[], built:null, expanded:false, priorExpanded:false, setExpanded:()=>{}, setFilter:()=>{} }; }
    const body = cell("div", "result-group-body"), toggle = cell("button", "btn btn-outline btn-md result-group-toggle");
    const view = { section, body, toggle, checks: group.checks, chips: [], built: null, expanded: open, priorExpanded: open, chipOpened: false, filter: null, setExpanded: null, setFilter: null };
    const ensureBuilt = () => {
      if (!view.built) { view.built = createCheckTable(view.checks); body.append(view.built.wrap); }
      if (view.filter) view.built.setFilter(view.filter);
      return view.built;
    };
    const show = (expanded) => { view.expanded = expanded; body.hidden = !expanded; toggle.setAttribute("aria-expanded", String(expanded)); toggle.textContent = expanded ? "Hide checks" : "Show checks"; if (expanded) ensureBuilt(); };
    view.setExpanded = show;
    view.setFilter = (filter) => {
      view.filter = filter;
      view.chips.forEach((chip) => chip.setAttribute("aria-pressed", String(chip.getAttribute("data-status") === filter)));
      if (view.built) view.built.setFilter(filter);
    };
    summary.append(outcomeChips(view));
    body.id = "result-group-" + index + "-checks";
    toggle.type = "button"; toggle.setAttribute("aria-controls", body.id); toggle.addEventListener("click", () => show(!view.expanded));
    show(open); head.append(toggle); section.append(body);
    return view;
  }

  function updateFilterStatus(visible, groupsShown) {
    const line = $("filter-status");
    if (!line) return;
    line.replaceChildren();
    if (!filterStatus) { line.append(cell("span", "", "Showing all " + visible + " check records across " + groupsShown + " group(s).")); return; }
    const label = filterStatus === "__unresolved" ? "unresolved" : findingPresentation.presentStatus(filterStatus).label.toLowerCase();
    line.append(cell("span", "", "Filtering " + visible + " " + label + " check record(s) across " + groupsShown + " group(s). Matching groups are expanded."));
    const clear = cell("button", "btn btn-sm btn-ghost", "Clear filter");
    clear.type = "button";
    clear.addEventListener("click", () => setStatusFilter(null));
    line.append(clear);
  }
  function setStatusFilter(status) {
    const wasNull = filterStatus === null;
    filterStatus = status;
    filterControls.forEach((button) => button.setAttribute("aria-pressed", String(button.getAttribute("data-status") === status)));
    let visible = 0, groupsShown = 0;
    groupViews.forEach((view) => {
      if (wasNull) view.priorExpanded = view.expanded;
      const matching = view.checks.filter((item) => status ? findingPresentation.matches(item, status) : true);
      view.section.hidden = Boolean(status) && matching.length === 0;
      view.setFilter(status); view.chipOpened = false;
      view.setExpanded(status ? true : view.priorExpanded);
      if (!view.section.hidden) { groupsShown += 1; visible += matching.length; }
    });
    updateFilterStatus(visible, groupsShown);
  }
  function renderSummary(summary, hasAxes) {
    const cards = [], total = cell("div", "card");
    total.append(cell("strong", "metric-value", String(summary.total)), cell("span", "eyebrow", "Findings"));
    cards.push(total);
    for (const info of summary.statuses) {
      const count = summary.byStatus[info.status], button = cell("button", "card status-filter status-filter-" + info.tone);
      button.type = "button";
      button.setAttribute("data-status", info.status);
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", info.label + ": " + count + " check records; filter findings");
      button.append(cell("strong", "metric-value", String(count)), cell("span", "eyebrow", info.label));
      button.addEventListener("click", () => setStatusFilter(filterStatus === info.status ? null : info.status));
      filterControls.push(button); cards.push(button);
    }
    if (summary.unresolved) {
      const button = cell("button", "card status-filter status-filter-unresolved");
      button.type = "button"; button.setAttribute("data-status", "__unresolved"); button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", "Unresolved: " + summary.unresolved + " check records; filter findings");
      button.append(cell("strong", "metric-value", String(summary.unresolved)), cell("span", "eyebrow", "Unresolved"));
      button.addEventListener("click", () => setStatusFilter(filterStatus === "__unresolved" ? null : "__unresolved"));
      filterControls.push(button); cards.push(button);
    }
    const unknownStatuses = summary.statuses.filter((info) => !info.known).map((info) => info.label);
    const noteText = summary.unresolvedDefinition + (hasAxes ? " Separate result axes (for example the APTITUDE pilot profile) are listed per artifact, have their own counts, and are excluded from this strict ETSI summary; a pilot pass never erases a strict deviation." : "") + (unknownStatuses.length ? " Unrecognised statuses: " + unknownStatuses.join(", ") + "." : "");
    const note = cell("p", "summary-note", noteText);
    const statusLine = cell("p", "filter-status");
    statusLine.id = "filter-status"; statusLine.setAttribute("role", "status"); statusLine.setAttribute("aria-live", "polite");
    $("summary").replaceChildren(...cards, note, statusLine);
  }

  const shikiCdn = "https://esm.sh/", highlightLimit = 300000;
  let shiki = null;
  function highlighter() { shiki ||= Promise.all([import(shikiCdn + "shiki@4.6.0/core"), import(shikiCdn + "shiki@4.6.0/engine/javascript"), import(shikiCdn + "@shikijs/langs@4.6.0/json"), import(shikiCdn + "@shikijs/langs@4.6.0/markdown"), import(shikiCdn + "@shikijs/themes@4.6.0/catppuccin-frappe")]).then(([core, engine, json, markdown, theme]) => core.createHighlighterCore({ themes:[theme.default], langs:[json.default, markdown.default], engine:engine.createJavaScriptRegexEngine() })).catch((cause) => { shiki = null; throw cause; }); return shiki; }
  async function highlight(id, code, lang, generation) { if (!code || code.length > highlightLimit) return; try { const html = (await highlighter()).codeToHtml(code, { lang, theme:"catppuccin-frappe" }); if (generation !== renderGeneration) return; const template = document.createElement("template"); template.innerHTML = html; $(id).replaceChildren(template.content.querySelector("code")); } catch (cause) { console.warn("Syntax highlighting is unavailable; showing plain text.", cause); } }

  function renderProvenance(provenance) {
    const panel = $("provenance"), tool = provenance && provenance.tool;
    if (!tool) { panel.hidden = true; panel.replaceChildren(); return; }
    const row = (label, value) => { const item = cell("div", "provenance-row"); item.append(cell("span", "provenance-label", label), typeof value === "string" ? cell("span", "provenance-value", value) : value); return item; };
    const revision = tool.revision || "not available (no embedded or configured build revision)";
    const standards = provenance.standards || [], schemas = cell("span", "provenance-value");
    standards.forEach((standard, index) => {
      const label = standard.standard + " " + standard.version;
      if (index) schemas.append(cell("span", "", " · "));
      if (!tool.revision) { schemas.append(cell("span", "", label)); return; }
      const link = cell("a", "", label);
      link.href = repositoryUrl + "/tree/" + tool.revision + "/" + standard.bundlePath; link.target = "_blank"; link.rel = "noopener noreferrer";
      schemas.append(link);
    });
    if (standards.length && !tool.revision) schemas.append(cell("span", "", " (no build revision, so no link to the pinned schemas)"));
    const profiles = (provenance.applicationProfiles || []).map((profile) => {
      const value = cell("span", "provenance-value"), link = cell("a", "", profile.id);
      link.href = profile.sourceRevisionUrl; link.target = "_blank"; link.rel = "noopener noreferrer";
      value.append(link, cell("span", "", " · open draft, applied only when selected"));
      return value;
    });
    panel.replaceChildren(cell("p", "eyebrow", "Report provenance"), row("Software", tool.name + " " + tool.version), row("Build revision", revision), row("Assessment time", provenance.assessmentTime), ...(standards.length ? [row("Reference schemas", schemas)] : []), ...profiles.map(value => row("Application profile", value)));
    panel.hidden = false;
  }
  function getJsonText() { if (jsonCache === null) jsonCache = JSON.stringify(latest, null, 2); return jsonCache; }
  function previewOf(text) {
    if (text.length <= previewLimit) return text;
    const cut = text.lastIndexOf("\\n", previewLimit);
    return text.slice(0, cut > previewLimit / 2 ? cut : previewLimit);
  }
  async function ensureJsonView() {
    if (!latest || jsonPreparing) return;
    const generation = renderGeneration;
    if (jsonViewGeneration === generation && $("json-result").textContent) return;
    jsonPreparing = true;
    const status = $("json-view-status");
    status.textContent = "Preparing the JSON view…";
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (generation !== renderGeneration) { jsonPreparing = false; return; }
    const text = getJsonText();
    if (generation !== renderGeneration) { jsonPreparing = false; return; }
    const preview = previewOf(text);
    $("json-result").textContent = preview;
    if (preview.length < text.length) status.textContent = "Preview: first " + preview.length + " of " + text.length + " JSON characters. Download or copy the complete JSON for the exact report.";
    else status.textContent = "Complete JSON (" + text.length + " characters).";
    jsonViewGeneration = generation;
    jsonPreparing = false;
    if (preview.length === text.length) highlight("json-result", preview, "json", generation);
  }
  function ensureMarkdownView() {
    if (!markdownCache) return;
    const generation = renderGeneration;
    if (markdownViewGeneration === generation) return;
    const preview = previewOf(markdownCache);
    const status = $("markdown-view-status");
    $("markdown-result").textContent = preview;
    status.hidden = false;
    status.textContent = preview.length < markdownCache.length ? "Preview: first " + preview.length + " of " + markdownCache.length + " Markdown characters. The canonical complete report is the JSON download." : "Complete Markdown (" + markdownCache.length + " characters).";
    markdownViewGeneration = generation;
    if (preview.length === markdownCache.length) highlight("markdown-result", preview, "markdown", generation);
  }
  async function downloadJson() {
    if (!latest) return;
    const generation = renderGeneration, button = $("download-json"), status = $("json-view-status");
    button.disabled = true;
    status.textContent = "Preparing the complete JSON download…";
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (generation !== renderGeneration) { button.disabled = false; return; }
    try {
      const text = getJsonText();
      if (generation !== renderGeneration) { button.disabled = false; return; }
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      objectUrls.add(url);
      const link = document.createElement("a");
      link.href = url; link.download = "audit-report.json"; link.rel = "noopener";
      if (document.body) document.body.append(link);
      link.click();
      if (link.remove) link.remove();
      setTimeout(() => { URL.revokeObjectURL(url); objectUrls.delete(url); }, 0);
      status.textContent = "Downloaded the complete JSON (" + text.length + " characters).";
    } catch (cause) {
      status.textContent = "The complete JSON download could not be prepared.";
    } finally {
      button.disabled = false;
    }
  }
  async function copyJson() {
    if (!latest) return;
    const generation = renderGeneration, button = $("copy-json"), status = $("json-view-status");
    button.disabled = true;
    status.textContent = "Preparing the complete JSON for the clipboard…";
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (generation !== renderGeneration) { button.disabled = false; return; }
    try {
      const text = getJsonText();
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(text);
      if (generation !== renderGeneration) return;
      status.textContent = "Copied the complete JSON (" + text.length + " characters).";
      button.setAttribute("aria-label", "Copied");
    } catch (cause) {
      status.textContent = "The clipboard is unavailable. Use Download JSON for the complete report.";
      button.setAttribute("aria-label", "Copy unavailable");
    } finally {
      button.disabled = false;
      setTimeout(() => { button.setAttribute("aria-label", "Copy to clipboard"); }, 1600);
    }
  }
  function render(report, markdown, provenance) {
    renderProvenance(provenance);
    filterStatus = null; filterControls = []; groupViews = []; closeMenu(false);
    jsonCache = null; markdownCache = markdown || ""; jsonViewGeneration = -1; markdownViewGeneration = -1; jsonPreparing = false;
    latestIsReport = Array.isArray(report.results);
    const groups = groupsFor(report), checks = groups.filter((group) => !group.axis).flatMap(group => group.checks), axisChecks = groups.filter((group) => group.axis).flatMap(group => group.checks), summary = findingPresentation.summarize(checks);
    renderSummary(summary, axisChecks.length > 0);
    const output = $("findings-result");
    output.replaceChildren();
    groupViews = groups.map((group, index) => renderGroup(group, index, groups.length === 1));
    if (!checks.length && !axisChecks.length) output.textContent = "The response did not contain individual findings.";
    else groupViews.forEach((view) => output.append(view.section));
    updateFilterStatus(checks.length + axisChecks.length, groups.length);
    $("export-actions").hidden = false; $("export-status").textContent = "";
    $("json-result").textContent = "";
    $("json-view-status").textContent = "Open the JSON tab to prepare the report. The complete JSON is always available with Download JSON.";
    $("markdown-result").textContent = "";
    $("markdown-view-status").textContent = ""; $("markdown-view-status").hidden = true;
    $("markdown-tab").hidden = !markdown;
    if (!markdown) $("findings-tab").click();
    else if ($("json-tab").getAttribute("aria-selected") === "true") ensureJsonView();
    else if ($("markdown-tab").getAttribute("aria-selected") === "true") ensureMarkdownView();
  }
  async function downloadExport(format, scope, status, button) {
    if (!latest) return;
    const generation = renderGeneration;
    if (button) button.disabled = true;
    status.textContent = "Preparing the " + format.toUpperCase() + " export…";
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (generation !== renderGeneration) { if (button) button.disabled = false; return; }
    try {
      const text = getJsonText();
      if (generation !== renderGeneration) { if (button) button.disabled = false; return; }
      const query = "?format=" + encodeURIComponent(format) + "&scope=" + encodeURIComponent(scope.kind) + (scope.resultId ? "&resultId=" + encodeURIComponent(scope.resultId) : "");
      const response = await fetch("/api/v1/report/export" + query, { method:"POST", headers:{"content-type":"application/json"}, body:text });
      if (generation !== renderGeneration) { if (button) button.disabled = false; return; }
      if (!response.ok) {
        let message = "HTTP " + response.status;
        try { const body = await response.json(); message = body?.error?.message || message; } catch {}
        throw new Error(message);
      }
      const blob = await response.blob();
      const disposition = response.headers && response.headers.get ? response.headers.get("content-disposition") : "";
      const match = disposition ? /filename="([^"]+)"/.exec(disposition) : null;
      const filename = match ? match[1] : ("we-build-tl-audit-export." + (format === "markdown" ? "md" : format));
      const url = URL.createObjectURL(blob); objectUrls.add(url);
      const link = document.createElement("a");
      link.href = url; link.download = filename; link.rel = "noopener";
      if (document.body) document.body.append(link);
      link.click();
      if (link.remove) link.remove();
      setTimeout(() => { URL.revokeObjectURL(url); objectUrls.delete(url); }, 0);
      status.textContent = "Downloaded " + filename + " (" + format.toUpperCase() + ", complete saved snapshot).";
    } catch (cause) {
      status.textContent = "The " + format.toUpperCase() + " export failed: " + (cause instanceof Error ? cause.message : "unknown error");
    } finally {
      if (button) button.disabled = false;
    }
  }
  $("download-analysis-pdf").addEventListener("click", () => downloadExport("pdf", latestIsReport ? { kind:"full" } : { kind:"artifact" }, $("export-status"), $("download-analysis-pdf")));
  $("download-json").addEventListener("click", downloadJson);
  $("copy-json").addEventListener("click", copyJson);
  $("rerun").addEventListener("click", async () => {
    if (!currentRun) return;
    const button = $("rerun");
    button.disabled = true; button.textContent = "Running again…"; alertBox.hidden = true;
    try {
      const { run } = await request("/api/v1/runs/" + encodeURIComponent(currentRun.id) + "/rerun", {});
      openRun(run, true);
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : "The audit could not be run again.");
    } finally {
      button.disabled = false; button.textContent = "Run again";
    }
  });
  $("copy-run-link").addEventListener("click", async () => {
    if (!currentRun) return;
    const link = window.location.origin + runHref(currentRun.id), status = $("export-status");
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(link);
      status.textContent = "Copied the link to this run: " + link;
    } catch {
      status.textContent = "Copy this link to share the run: " + link;
    }
  });
  loadFromLocation();
})();
`;
