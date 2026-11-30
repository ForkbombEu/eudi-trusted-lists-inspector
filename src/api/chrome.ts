/**
 * Shared Credimi Extras page chrome (DESIGN.md §8 and §13): the head links, the
 * top Credimi Extras strip with the topbar, and the footer with its strips.
 */
export const projectTitle = "EUDI Trust Inspector";
export const repositoryUrl = "https://github.com/ForkbombEu/eudi-trust-inspector";

export function chromeHead(title: string): string {
  return `<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/assets/style.css" />`;
}

export function chromeTop(): string {
  return `<div class="credimi-extras-bar">
      <div class="credimi-extras-bar-inner"><img class="credimi-extras-mark" src="/assets/credimi_logo.svg" alt="" aria-hidden="true" width="16" height="16" /> This app is part of <strong>Credimi Extras</strong>. Automate all your EUDI testing with <a href="https://credimi.io" target="_blank" rel="noopener">Credimi</a></div>
    </div>
    <header class="topbar">
      <div class="topbar-inner">
        <a class="topbar-brand" href="/"><img class="topbar-logo" src="/assets/credimi_logo.svg" alt="Credimi" width="32" height="32" /><span class="topbar-project-title">${projectTitle}</span></a>
        <nav class="topbar-nav" aria-label="Primary navigation">
          <a href="/">Home</a>
          <a href="/docs">API docs</a>
          <a href="/openapi.yaml">OpenAPI</a>
          <a href="${repositoryUrl}" target="_blank" rel="noopener noreferrer">Repository</a>
        </nav>
      </div>
    </header>`;
}

export function chromeFooter(): string {
  return `<footer class="footer">
      <div class="footer-inner">
        <div class="footer-content">
          <div class="footer-brand"><img class="footer-logo" src="/assets/credimi_logo_negative.svg" alt="Credimi" /><div class="footer-brand-text"><p>Evidence-oriented audit tool for EUDI and WE BUILD trusted lists.</p><p>Technical evidence only: this tool reports implemented technical evidence. It is not a legal conformance decision or a production trust decision.</p></div></div>
          <div class="footer-links"><div class="footer-col"><h5>Resources</h5><a href="/docs">API docs</a><a href="/openapi.yaml">OpenAPI</a><a href="${repositoryUrl}" target="_blank" rel="noopener noreferrer">Repository</a></div></div>
        </div>
      </div>
      <div class="footer-sub-bar">Proudly developed by <a href="https://forkbomb.solutions/" target="_blank" rel="noopener">ForkBomb BV</a></div>
      <div class="credimi-extras-bar-footer"><div class="credimi-extras-bar-inner">This app is part of <strong>Credimi Extras</strong>. Automate all your EUDI testing with <a class="credimi-extras-wordmark-link" href="https://credimi.io" target="_blank" rel="noopener"><img class="credimi-extras-wordmark" src="/assets/credimi_logo-transp_white.svg" alt="Credimi" /></a></div></div>
    </footer>`;
}
