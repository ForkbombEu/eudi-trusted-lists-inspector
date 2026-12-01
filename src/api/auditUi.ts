import { chromeFooter, chromeHead, chromeTop, projectTitle } from "./chrome.js";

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
              <li>
                <span class="hero-flow-icon" aria-hidden="true">${flowIcons.scrollText}</span>
                <div>
                  <p class="hero-flow-title">Trusted lists</p>
                  <p class="hero-flow-detail">LoTL · TL XML · TL JSON · LoTE</p>
                </div>
              </li>
              <li>
                <span class="hero-flow-icon" aria-hidden="true">${flowIcons.shieldCheck}</span>
                <div>
                  <p class="hero-flow-title">Schema, signature and profile checks</p>
                  <p class="hero-flow-detail">ETSI TS 119 612 · TS 119 602 · XAdES · JAdES</p>
                </div>
              </li>
              <li>
                <span class="hero-flow-icon" aria-hidden="true">${flowIcons.fileText}</span>
                <div>
                  <p class="hero-flow-title">Evidence report</p>
                  <p class="hero-flow-detail">JSON · Markdown · stable rule IDs</p>
                </div>
              </li>
            </ol>
          </div>
          <dl class="hero-facts">
            <div><dt>Inputs</dt><dd>URL, local file or pasted content</dd></div>
            <div><dt>Standards</dt><dd>ETSI TS 119 612 and TS 119 602</dd></div>
            <div><dt>Outputs</dt><dd>JSON and Markdown reports</dd></div>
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
          <ul class="audit-scope">
            <li>Assesses LoTLs (JSON, compact JWS, or ETSI TS 119 612 XML) and single trusted lists or LoTEs (ETSI TS 119 602 JSON or XML) from a URL, a local file, or pasted content.</li>
            <li>Validates each list against the pinned official ETSI TS 119 612 and TS 119 602 XML and JSON schemas, and checks the TS 119 602 profile rules for PID, wallet, WRPAC, WRPRC, Pub-EAA, and registrar lists.</li>
            <li>Verifies XML and JAdES signatures cryptographically and reports the signing certificate; the signer counts as trusted only when it matches an explicitly configured trust anchor.</li>
            <li>Checks service digital identity certificates: parsing and validity at assessment time and, under TS 119 602 profiles, key usage for the listed role and name matching with the trusted entity.</li>
            <li>Follows LoTL pointers with bounded fetches and reports every finding with a stable rule ID, its status, and its evidence, as JSON and Markdown.</li>
          </ul>
          <div class="tabs" role="tablist" aria-label="Input type">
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
                  <label class="form-field form-field-sm lotl-only" for="concurrency"><span class="subsection-heading">Pointer concurrency</span><input id="concurrency" type="number" min="1" value="4" /></label>
                </div>
                <div class="audit-switches">
                  <label class="switch"><input id="strict" type="checkbox" role="switch" /><span class="switch-track" aria-hidden="true"></span><span>Strict mode</span></label>
                  <label class="switch"><input id="json-checks" type="checkbox" role="switch" checked /><span class="switch-track" aria-hidden="true"></span><span>Include JSON LoTE checks</span></label>
                  <label class="switch lotl-only"><input id="fetch-pointers" type="checkbox" role="switch" checked /><span class="switch-track" aria-hidden="true"></span><span>Fetch LoTL pointers</span></label>
                </div>
              </div>
            </details>
            <div class="audit-actions"><button class="btn btn-primary btn-lg" id="submit" type="submit">Run audit</button></div>
          </form>
        </div>
      </section>
      <section id="result" class="page-section" aria-labelledby="result-title" aria-live="polite" hidden>
        <div class="container">
          <header class="section-intro">
            <div class="section-intro-heading"><h2 class="section-intro-title" id="result-title">Assessment result</h2></div>
            <div class="section-intro-description"><p>Findings are grouped by assessed list; every check carries its pass, warning, failure, or not-final state as text.</p></div>
          </header>
          <div id="summary" class="metric-grid"></div>
          <div id="provenance" class="provenance-panel" hidden></div>
          <div class="tabs result-tabs" role="tablist" aria-label="Result views">
            <button class="tab-btn" id="findings-tab" type="button" role="tab" aria-selected="true" aria-controls="findings-result">Findings</button>
            <button class="tab-btn" id="json-tab" type="button" role="tab" aria-selected="false" aria-controls="json-panel" tabindex="-1">JSON</button>
            <button class="tab-btn" id="markdown-tab" type="button" role="tab" aria-selected="false" aria-controls="markdown-result" tabindex="-1">Markdown</button>
          </div>
          <div id="findings-result" class="result-groups" role="tabpanel" aria-labelledby="findings-tab"></div>
          <div class="result-output" id="json-panel" role="tabpanel" aria-labelledby="json-tab" hidden>
            <button class="btn btn-sm btn-copy result-copy-button" id="copy-json" type="button" aria-label="Copy to clipboard"><svg viewBox="0 0 24 24" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></svg></button>
            <pre id="json-result" class="${codeDisplayClass}" tabindex="0"></pre>
          </div>
          <pre id="markdown-result" class="${codeDisplayClass}" tabindex="0" role="tabpanel" aria-labelledby="markdown-tab" hidden></pre>
        </div>
      </section>
    </main>
    <div class="alert alert-destructive alert-floating" id="form-alert" role="alert" hidden>
      <svg class="alert-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>
      <div><p class="alert-title">Audit failed</p><p class="alert-body" id="form-alert-body"></p></div>
      <button class="btn btn-sm btn-ghost" id="form-alert-dismiss" type="button">Dismiss</button>
    </div>
    ${chromeFooter()}
    <script>console.log("%cEUDI Trust Inspector%c Credimi audit UI", "background:#220E7E;color:#FAFAFA;padding:5px 9px;font-weight:800;border-radius:6px 0 0 6px;", "background:#EEEAFE;color:#2F294B;padding:5px 9px;font-weight:700;border-radius:0 6px 6px 0;");</script>
    <script src="/assets/audit-ui.js" defer></script>
  </body>
</html>`;
}

export const auditUiScript = `
(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("audit-form"), result = $("result"), alertBox = $("form-alert"), submit = $("submit");
  let activePanel = "lotl", latest = null;
  const fileName = (input, output) => input.addEventListener("change", () => { $(output).textContent = input.files[0] ? input.files[0].name : "No file selected"; });
  fileName($("lotl-file"), "lotl-file-name"); fileName($("artifact-file"), "artifact-file-name");
  function setupTabs(list, onSelect) { const tabs = [...list.querySelectorAll('[role="tab"]')]; const select = (tab) => { tabs.forEach(item => { const selected = item === tab; item.setAttribute("aria-selected", String(selected)); item.tabIndex = selected ? 0 : -1; $(item.getAttribute("aria-controls")).hidden = !selected; }); onSelect(tab); }; tabs.forEach((tab) => { tab.addEventListener("click", () => select(tab)); tab.addEventListener("keydown", (event) => { const visible = tabs.filter(item => !item.hidden), index = visible.indexOf(tab), next = { ArrowRight:visible[(index + 1) % visible.length], ArrowLeft:visible[(index - 1 + visible.length) % visible.length], Home:visible[0], End:visible[visible.length - 1] }[event.key]; if (!next) return; event.preventDefault(); next.focus(); select(next); }); }); }
  document.querySelectorAll('[role="tablist"]').forEach(list => setupTabs(list, (tab) => { if (!tab.dataset.panel) return; activePanel = tab.dataset.panel; document.querySelectorAll(".lotl-only").forEach(item => { item.hidden = activePanel !== "lotl"; }); }));
  function showError(text) { $("form-alert-body").textContent = text; alertBox.hidden = false; }
  $("form-alert-dismiss").addEventListener("click", () => { alertBox.hidden = true; });
  const options = () => ({ timeoutMs: Number($("timeout-ms").value), strict: $("strict").checked, includeJsonLoteChecks: $("json-checks").checked });
  const contentType = (file) => file.type || (file.name.endsWith(".xml") ? "application/xml" : "application/json");
  async function read(file) { return file.text(); }
  function error(text) { throw new Error(text); }
  async function request(url, payload) { const response = await fetch(url, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(payload) }); const body = await response.json().catch(() => ({})); if (!response.ok) error(body.error?.message || "The audit request failed."); return body; }
  form.addEventListener("submit", async (event) => { event.preventDefault(); alertBox.hidden = true; submit.disabled = true; submit.textContent = "Running audit…"; try { let response; if (activePanel === "lotl") { const url = $("lotl-url").value.trim(), file = $("lotl-file").files[0]; if (url) response = await request("/api/audit/lotl", { url, options:{...options(), concurrency:Number($("concurrency").value), fetch:$("fetch-pointers").checked} }); else if (file) response = await request("/api/audit/lotl", { content:await read(file), options:{...options(), concurrency:Number($("concurrency").value), fetch:$("fetch-pointers").checked} }); else error("Provide a LoTL URL or choose an XML or JSON file."); latest = response.report; render(response.report, response.markdown, response.report.provenance); } else { const url = $("artifact-url").value.trim(), file = $("artifact-file").files[0], content = $("artifact-content").value.trim(); if (url) response = await request("/api/v1/artifact/assess-url", { url, options:options() }); else if (file) response = await request("/api/audit/artifact", { content:await read(file), source:file.name, contentType:contentType(file), options:options() }); else if (content) response = await request("/api/audit/artifact", { content, source:"browser-paste", options:options() }); else error("Provide an artifact URL, choose a file, or paste XML or JSON."); latest = response.result; render(response.result, "", response.provenance); } result.hidden = false; result.scrollIntoView({behavior:"smooth", block:"start"}); } catch (cause) { showError(cause instanceof Error ? cause.message : "The audit could not be started."); } finally { submit.disabled = false; submit.textContent = "Run audit"; } });
  function checksForArtifact(artifact) { return [fetchCheck(artifact), ...(artifact.ts119612?.checks || []), ...(artifact.ts119602?.checks || []), ...(artifact.referenceProfiles?.eudiRiTs119612?.checks || []), ...(artifact.referenceProfiles?.weBuildTs119612?.checks || [])].filter(Boolean); }
  function fetchCheck(artifact) { const fetch = artifact.fetch; if (!fetch) return null; const url = fetch.finalUrl || artifact.source || artifact.location; if (!fetch.attempted) return { id:"fetch.not_attempted", category:"fetch", status:"not_checked", message:"This artifact was not fetched.", evidence:url }; return { id:"fetch.url", category:"fetch", status:fetch.ok ? "pass" : "fail", message:fetch.ok ? "Fetched from " + url + "." : "Fetch failed for " + url + (fetch.error ? ": " + fetch.error : "."), evidence:url }; }
  function fcafChecks(readiness) { return (readiness?.scenarios || []).map(scenario => ({ id:"fcaf." + scenario.id, category:"fcaf", status:scenario.status === "ready" ? "pass" : scenario.status === "partially_ready" ? "warn" : scenario.status === "not_ready" ? "fail" : "not_checked", message:scenario.missingPrerequisites?.length ? scenario.missingPrerequisites.join(" ") : "Scenario is " + scenario.status.replace("_", " ") + ".", evidence:scenario.evidence })); }
  function negativeFixtureChecks(descriptors) { return (descriptors || []).map(descriptor => ({ id:"negative_fixture." + descriptor.id, category:"negative fixture", status:descriptor.status === "ready" ? "pass" : descriptor.status === "partially_ready" ? "warn" : descriptor.status === "not_ready" ? "fail" : "not_checked", message:descriptor.missingPrerequisites?.length ? descriptor.title + ": " + descriptor.missingPrerequisites.join(" ") : descriptor.title + " is ready to model.", evidence:descriptor.evidence })); }
  const categoryTitles = { fetch:"Artifact retrieval", parse:"Content parsing", schema:"Schema validation", structure:"Artifact structure", dates:"Date checks", signature:"Signature evidence", xades:"Advanced signature evidence", services:"Trust service details", certificates:"Certificate evidence", profile:"Profile requirements", fcaf:"FCAF trust scenario", "negative fixture":"Negative scenario readiness" };
  const phraseOverrides = { "fixture_readiness.source_reachable":"whether a referenced artifact can be reached", "fixture_readiness.artifact_type_detected":"whether the artifact type is recognised", "fixture_readiness.ts119612_checks_run":"whether applicable XML checks were run", "fixture_readiness.json_lote_checks_run":"whether applicable JSON LoTE checks were run", "fixture_readiness.access_ca_or_wrpac_role_present":"whether an Access CA or WRPAC role is present", "fixture_readiness.trust_anchor_extractable":"whether a trust anchor can be extracted", "fixture_readiness.signing_certificate_evidence":"whether signing-certificate evidence is available", "fixture_readiness.next_update_current":"whether the next update is current", "fixture_readiness.mime_type_consistency":"whether MIME type and content agree", "fixture_readiness.rpac_chain_assessed":"whether an RPAC certificate chain was assessed" };
  const words = { ts119612:"TS 119 612", ts119602:"TS 119 602", fcaf:"FCAF", eudi:"EUDI", ri:"RI", lote:"LoTE", lotl:"LoTL", rpac:"RPAC", wrpac:"WRPAC", wrprc:"WRPRC", jades:"JAdES", xades:"XAdES", uri:"URI", url:"URL", http:"HTTP", ok:"OK", ca:"CA", id:"ID", mime:"MIME", json:"JSON", xml:"XML" };
  function short(text, length) { return text.length < length ? text : text.slice(0, Math.max(0, length - 1)).replace(/\\s+\\S*$/, "") + "…"; }
  function humanize(value) { return value.split(/[._-]+/).filter(Boolean).map(word => words[word.toLowerCase()] || word.replace(/_/g, " ")).join(" "); }
  function checkDescription(item) { const phrase = phraseOverrides[item.id] || (item.id.startsWith("fetch.") ? "whether the artifact can be retrieved" : item.id.startsWith("negative_fixture.") ? "whether this negative test scenario is ready" : item.id.startsWith("fcaf.") ? "whether this FCAF trust scenario has its required evidence" : humanize(item.id.replace(/^(ts119612|ts119602|json_lote|we_build|eudi_ri|profile)\\./, ""))); return short("Checks " + phrase + ".", 80); }
  function checkTitle(item) { return short(categoryTitles[item.category] || (item.category ? humanize(item.category) + " checks" : "Assessment check"), 50); }
  function outcomeChips(checks) { const counts = checks.reduce((out, item) => ((out[item.status] = (out[item.status] || 0) + 1), out), {}), deferred = (counts.not_checked || 0) + (counts.inconclusive || 0) + (counts.unsupported || 0) + (counts.not_applicable || 0), row = cell("div", "result-outcome"); for (const [count, status, label] of [[counts.fail, "fail", "failed"], [counts.warn, "warn", counts.warn === 1 ? "warning" : "warnings"], [deferred, "not_checked", "not final"], [counts.pass, "pass", "passed"]]) if (count) row.append(cell("span", "status-chip outcome-chip check-" + status, count + " " + label)); return row; }
  function groupDescription(kind, metadata) { return { fixture:"Fixture readiness describes test inputs; it is not a production trust decision.", fcaf:"These are fixture-readiness results, not verifier trust decisions.", negative:"The source artifacts are not altered to create these scenarios.", artifact:"Detected as " + metadata.format + (metadata.kind ? " / " + metadata.kind : "") + "." }[kind]; }
  function groupsFor(report) { const groups = []; if (Array.isArray(report.results)) { if (report.lotlAssessment) { const artifact = report.lotlAssessment, checks = checksForArtifact(artifact); groups.push({ title:"LoTL assessment", checks, description:groupDescription("artifact", { format:artifact.detected?.format || "unknown", kind:artifact.detected?.artifactKind || "unknown" }) }); } if (report.fixtureReadiness) { const checks = report.fixtureReadiness.checks || []; groups.push({ title:"Fixture readiness", checks, description:groupDescription("fixture", {}) }); } if (report.fcafTrustedAuthorities) { const checks = fcafChecks(report.fcafTrustedAuthorities); groups.push({ title:"FCAF trusted authorities", checks, description:groupDescription("fcaf", {}) }); } if (report.negativeFixtureDescriptors) { const checks = negativeFixtureChecks(report.negativeFixtureDescriptors); groups.push({ title:"Negative fixture descriptors", checks, description:groupDescription("negative", {}) }); } for (const artifact of report.results) { const url = artifact.fetch?.finalUrl || artifact.source || artifact.location, checks = checksForArtifact(artifact), format = artifact.detected?.format || "unknown", kind = artifact.detected?.artifactKind || "unknown"; groups.push({ title:(artifact.fetch?.attempted ? "Fetched artifact: " : "Artifact: ") + url, checks, description:groupDescription("artifact", { format, kind }) }); } } else { const checks = checksForArtifact(report); groups.push({ title:"Single artifact: " + (report.source || "browser input"), checks, description:groupDescription("artifact", { format:report.detected?.format || "unknown", kind:report.detected?.artifactKind }) }); } return groups; }
  function cell(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; }
  function renderCheck(item) { const row = cell("tr"), name = cell("td"), state = cell("td"); name.append(cell("strong", "check-title", checkTitle(item)), cell("div", "check-id", item.id + ": " + checkDescription(item))); state.append(cell("span", "status-chip check-status check-" + item.status, item.status.replaceAll("_", " "))); row.append(name, state, cell("td", "check-message", item.message)); return row; }
  const statusRank = { fail:0, warn:1, inconclusive:2, unsupported:3, not_checked:4, not_applicable:5, pass:6 };
  const rank = (item) => statusRank[item.check.status] ?? 3;
  const sortOrders = [["none", "↕", "Sort by status, failures first", null], ["ascending", "↓", "Sort by status, passes first", (a, b) => rank(a) - rank(b) || a.index - b.index], ["descending", "↑", "Restore the original order", (a, b) => rank(b) - rank(a) || a.index - b.index]];
  function renderChecks(checks) { const wrap = cell("div", "test-table-wrap findings-table-wrap"), table = cell("table", "test-table findings-table"), head = cell("thead"), headRow = cell("tr"), rows = cell("tbody"), statusHead = cell("th"), sort = cell("button", "sort-btn", "Status"), indicator = cell("span", "sort-indicator"), rendered = checks.map((check, index) => ({ check, index, row:renderCheck(check) })); let order = 0; const apply = () => { const [state, glyph, next, compare] = sortOrders[order]; statusHead.setAttribute("aria-sort", state); indicator.textContent = glyph; sort.title = next; rows.replaceChildren(...(compare ? [...rendered].sort(compare) : rendered).map(item => item.row)); }; sort.type = "button"; indicator.setAttribute("aria-hidden", "true"); sort.append(indicator); sort.addEventListener("click", () => { order = (order + 1) % sortOrders.length; apply(); }); statusHead.append(sort); headRow.append(cell("th", "", "Check"), statusHead, cell("th", "", "Message")); head.append(headRow); apply(); table.append(head, rows); wrap.append(table); return wrap; }
  const shikiCdn = "https://esm.sh/", highlightLimit = 300000;
  let shiki = null, renderGeneration = 0;
  function highlighter() { shiki ||= Promise.all([import(shikiCdn + "shiki@4.6.0/core"), import(shikiCdn + "shiki@4.6.0/engine/javascript"), import(shikiCdn + "@shikijs/langs@4.6.0/json"), import(shikiCdn + "@shikijs/langs@4.6.0/markdown"), import(shikiCdn + "@shikijs/themes@4.6.0/catppuccin-frappe")]).then(([core, engine, json, markdown, theme]) => core.createHighlighterCore({ themes:[theme.default], langs:[json.default, markdown.default], engine:engine.createJavaScriptRegexEngine() })).catch((cause) => { shiki = null; throw cause; }); return shiki; }
  async function highlight(id, code, lang, generation) { if (!code || code.length > highlightLimit) return; try { const html = (await highlighter()).codeToHtml(code, { lang, theme:"catppuccin-frappe" }); if (generation !== renderGeneration) return; const template = document.createElement("template"); template.innerHTML = html; $(id).replaceChildren(template.content.querySelector("code")); } catch (cause) { console.warn("Syntax highlighting is unavailable; showing plain text.", cause); } }
  function renderGroup(group, index, open) { const section = cell("section", "result-group"), head = cell("div", "result-group-head"), summary = cell("div", "result-group-summary"); summary.append(cell("h3", "subsection-heading result-group-title", group.title), cell("p", "group-detail", group.description)); head.append(summary); section.append(head); if (!group.checks.length) { summary.append(cell("p", "group-detail", "No individual findings were returned for this group.")); return section; } summary.append(outcomeChips(group.checks)); const body = cell("div", "result-group-body"), toggle = cell("button", "btn btn-outline btn-md result-group-toggle"), show = (expanded) => { body.hidden = !expanded; toggle.setAttribute("aria-expanded", String(expanded)); toggle.textContent = expanded ? "Hide checks" : "Show checks"; }; body.id = "result-group-" + index + "-checks"; body.append(renderChecks(group.checks)); toggle.type = "button"; toggle.setAttribute("aria-controls", body.id); toggle.addEventListener("click", () => show(body.hidden)); show(open); head.append(toggle); section.append(body); return section; }
  function renderProvenance(provenance) {
    const panel = $("provenance"), tool = provenance && provenance.tool;
    if (!tool) { panel.hidden = true; panel.replaceChildren(); return; }
    const row = (label, value) => { const item = cell("div", "provenance-row"); item.append(cell("span", "provenance-label", label), cell("span", "provenance-value", value)); return item; };
    const source = { embedded_build:"embedded in the build", environment:"configured with BUILD_REVISION", unavailable:"no embedded or configured build revision" }[tool.revisionSource] || "source not recorded";
    const revision = tool.revision ? tool.revision + " (" + source + ")" : "not available (" + source + ")";
    const standards = (provenance.standards || []).map(standard => standard.standard + " " + standard.version + ": " + (standard.schemas && standard.schemas.length ? standard.schemas.map(schema => schema.binding.toUpperCase() + " schema " + schema.sourcePath + ", SHA-256 " + schema.sha256).join("; ") : "pinned schema provenance not available"));
    panel.replaceChildren(cell("p", "eyebrow", "Report provenance"), row("Software", tool.name + " " + tool.version), row("Build revision", revision), row("Assessment time", provenance.assessmentTime), ...standards.map(text => row("Standard bundle", text)));
    panel.hidden = false;
  }
  function render(report, markdown, provenance) { renderProvenance(provenance); const groups = groupsFor(report), checks = groups.flatMap(group => group.checks), counts = checks.reduce((out, item) => ((out[item.status] = (out[item.status] || 0) + 1), out), {}); $("summary").replaceChildren(...[["Findings", checks.length], ["Pass", counts.pass || 0], ["Warnings", counts.warn || 0], ["Failures", counts.fail || 0]].map(([label, value]) => { const card = cell("div", "card"); card.append(cell("strong", "metric-value", String(value)), cell("span", "eyebrow", label)); return card; })); const output = $("findings-result"); output.replaceChildren(); if (!checks.length) output.textContent = "The response did not contain individual findings."; groups.forEach((group, index) => output.append(renderGroup(group, index, groups.length === 1))); const json = JSON.stringify(report, null, 2), generation = ++renderGeneration; $("json-result").textContent = json; $("markdown-result").textContent = markdown; $("markdown-tab").hidden = !markdown; if (!markdown && !$("markdown-result").hidden) $("findings-tab").click(); highlight("json-result", json, "json", generation); highlight("markdown-result", markdown, "markdown", generation); }
  $("copy-json").addEventListener("click", async () => { if (!latest) return; const button = $("copy-json"); try { await navigator.clipboard.writeText(JSON.stringify(latest, null, 2)); button.setAttribute("aria-label", "Copied"); } catch { button.setAttribute("aria-label", "Copy unavailable"); } setTimeout(() => { button.setAttribute("aria-label", "Copy to clipboard"); }, 1400); });
})();
`
  .replaceAll(
    "Provide an artifact URL, choose a file, or paste XML or JSON.",
    "Provide a TrustedList URL, choose a file, or paste TrustedList XML or JSON.",
  )
  .replaceAll(
    "This artifact was not fetched.",
    "This TrustedList was not fetched.",
  )
  .replaceAll("Artifact retrieval", "TrustedList retrieval")
  .replaceAll(
    "whether a referenced artifact can be reached",
    "whether a referenced TrustedList can be reached",
  )
  .replaceAll(
    "whether the artifact type is recognised",
    "whether the TrustedList type is recognised",
  )
  .replaceAll(
    "whether the artifact can be retrieved",
    "whether the TrustedList can be retrieved",
  )
  .replaceAll(
    "The source artifacts are not altered",
    "The source TrustedLists are not altered",
  )
  .replaceAll("Fetched artifact: ", "Fetched TrustedList: ")
  .replaceAll("Artifact: ", "TrustedList: ")
  .replaceAll("Single artifact: ", "TrustedList: ");
