import { chromeFooter, chromeHead, chromeTop, projectTitle } from "./chrome.js";

export function renderDocsHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    ${chromeHead(`${projectTitle} API`)}
    <link rel="stylesheet" href="https://unpkg.com/@stoplight/elements@9.0.0/styles.min.css" />
    <link rel="stylesheet" href="/assets/audit-ui.css" />
  </head>
  <body>
    ${chromeTop()}
    <main>
      <section class="hero-band" aria-labelledby="page-title">
        <div class="hero-inner">
          <header class="section-intro">
            <div class="section-intro-heading"><h1 class="section-intro-title" id="page-title">API documentation</h1></div>
            <div class="section-intro-description"><p>OpenAPI 3.1 reference for the ${projectTitle} assessment API. The raw document is at <a href="/openapi.yaml">/openapi.yaml</a>.</p></div>
          </header>
        </div>
      </section>
      <section class="page-section page-section-white" aria-labelledby="reference-title">
        <div class="container">
          <header class="section-intro">
            <div class="section-intro-heading"><h2 class="section-intro-title" id="reference-title">API reference</h2></div>
            <div class="section-intro-description"><p>Every public endpoint with its schemas. Try It sends requests to this server.</p></div>
          </header>
          <div class="api-reference">
            <elements-api
              apiDescriptionUrl="/openapi.yaml"
              router="hash"
              layout="responsive"
              tryItCredentialsPolicy="same-origin"
            ></elements-api>
          </div>
        </div>
      </section>
    </main>
    ${chromeFooter()}
    <script src="https://unpkg.com/@stoplight/elements@9.0.0/web-components.min.js"></script>
  </body>
</html>`;
}
