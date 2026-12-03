export type Listener = (event: { preventDefault(): void; key?: string }) => void | Promise<void>;

export class TestNode {
  readonly tagName: string;
  children: TestNode[] = [];
  listeners = new Map<string, Listener[]>();
  attributes = new Map<string, string>();
  files: Array<{ name: string; type: string; text(): Promise<string> }> = [];
  className = "";
  id = "";
  type = "";
  textContent = "";
  value = "";
  checked = false;
  disabled = false;
  hidden = false;
  tabIndex = 0;
  clicks = 0;
  content?: { querySelector(selector: string): TestNode };

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  async dispatch(type: string, event: { preventDefault(): void; key?: string } = { preventDefault: () => {} }): Promise<void> {
    for (const listener of this.listeners.get(type) ?? []) await listener(event);
  }

  async click(): Promise<void> {
    this.clicks += 1;
    await this.dispatch("click");
  }

  append(...children: TestNode[]): void {
    this.children.push(...children);
  }

  replaceChildren(...children: TestNode[]): void {
    this.children = children;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  focus(): void {}
  scrollIntoView(): void {}
  remove(): void {}
}

export interface HarnessOptions {
  clipboardFails?: boolean;
  failObjectUrl?: boolean;
  /** Replaces the dynamic import used by the optional Shiki highlighter. */
  fakeImport?: (url: string) => Promise<unknown>;
  exportFailure?: { status: number; code: string; message: string };
}

export class AuditHarness {
  readonly nodes = new Map<string, TestNode>();
  /** Receives the listeners the script registers on `document`. */
  readonly documentNode = new TestNode("#document");
  readonly importCalls: string[] = [];
  clipboardText: string | null = null;
  clipboardFails = false;
  blob: Blob | null = null;
  exportedBlobs: Blob[] = [];
  revokedUrls: string[] = [];
  exportRequests: Array<{ url: string; body: string }> = [];
  private nextReport: unknown = null;
  private nextMarkdown = "";
  private objectUrlCounter = 0;
  private exportFailure?: { status: number; code: string; message: string };

  constructor(script: string, options: HarnessOptions = {}) {
    this.clipboardFails = Boolean(options.clipboardFails);
    this.exportFailure = options.exportFailure;
    const document = {
      body: new TestNode("body"),
      getElementById: (id: string) => this.el(id),
      querySelectorAll: () => [],
      addEventListener: (type: string, listener: Listener) => this.documentNode.addEventListener(type, listener),
      createElement: (tag: string) => this.createElement(tag),
    };
    const fetchImpl = async (input: string, init?: { body?: unknown }) => {
      const url = String(input);
      if (url.includes("/api/v1/report/export")) {
        this.exportRequests.push({ url, body: String(init?.body ?? "") });
        if (this.exportFailure) {
          return new Response(JSON.stringify({ error: { code: this.exportFailure.code, message: this.exportFailure.message } }), {
            status: this.exportFailure.status,
            headers: { "content-type": "application/json" },
          });
        }
        const format = new URL(url, "http://harness.test").searchParams.get("format") ?? "json";
        const extension = format === "markdown" ? "md" : format;
        const body = format === "pdf" ? "%PDF-1.7 test export" : JSON.stringify({ format, ok: true });
        return new Response(body, {
          status: 200,
          headers: {
            "content-type": format === "pdf" ? "application/pdf" : format === "markdown" ? "text/markdown" : "application/json",
            "content-disposition": `attachment; filename="test-${format}.${extension}"`,
          },
        });
      }
      const value = this.nextReport as { provenance?: unknown } | null;
      const resultMode = url.includes("/api/audit/artifact") || url.includes("/api/v1/artifact/");
      const payload = resultMode
        ? { result: value, provenance: value?.provenance, markdown: "" }
        : { report: value, markdown: this.nextMarkdown };
      return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
    };
    const navigator = {
      clipboard: {
        writeText: async (text: string) => {
          if (this.clipboardFails) throw new Error("clipboard denied");
          this.clipboardText = text;
        },
      },
    };
    const url = {
      createObjectURL: (blob: Blob) => {
        if (options.failObjectUrl) throw new Error("object URLs are unavailable");
        this.blob = blob;
        this.exportedBlobs.push(blob);
        this.objectUrlCounter += 1;
        return `blob:audit-${this.objectUrlCounter}`;
      },
      revokeObjectURL: (value: string) => {
        this.revokedUrls.push(value);
      },
    };
    const importImpl = async (value: string) => {
      this.importCalls.push(value);
      if (options.fakeImport) return options.fakeImport(value);
      throw new Error("dynamic import is not configured in this harness");
    };
    const code = script.replaceAll("import(", "__import(");
    new Function("document", "fetch", "navigator", "URL", "Blob", "__import", code)(
      document,
      fetchImpl,
      navigator,
      url,
      Blob,
      importImpl,
    );

    this.el("lotl-url").value = "https://example.test/lotl.json";
    this.el("timeout-ms").value = "1000";
    this.el("json-checks").checked = true;
    this.el("fetch-pointers").checked = true;
    this.el("concurrency").value = "4";
  }

  el(id: string): TestNode {
    const existing = this.nodes.get(id);
    if (existing) return existing;
    const created = new TestNode("div");
    created.id = id;
    this.nodes.set(id, created);
    return created;
  }

  private createElement(tag: string): TestNode {
    const node = new TestNode(tag);
    if (tag === "template") {
      Object.defineProperty(node, "innerHTML", {
        set(value: string) {
          const match = /<code[^>]*>([\s\S]*?)<\/code>/.exec(value);
          const code = new TestNode("code");
          code.textContent = match ? match[1] : value;
          node.content = { querySelector: () => code };
        },
      });
    }
    return node;
  }

  async audit(report: unknown, markdown = ""): Promise<TestNode> {
    this.nextReport = report;
    this.nextMarkdown = markdown;
    await this.el("audit-form").dispatch("submit", { preventDefault: () => {} });
    await this.flush();
    return this.el("findings-result");
  }

  async flush(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

export function findAll(node: TestNode, predicate: (node: TestNode) => boolean): TestNode[] {
  return [...(predicate(node) ? [node] : []), ...node.children.flatMap((child) => findAll(child, predicate))];
}

export function findByClass(node: TestNode, className: string): TestNode[] {
  return findAll(node, (item) => item.className.split(" ").includes(className));
}

export function byStatus(node: TestNode, status: string): TestNode[] {
  return findAll(node, (item) => item.getAttribute("data-status") === status);
}

export function elementText(node: TestNode): string {
  return [node.textContent, ...node.children.map(elementText)].join(" ");
}

export function countNodes(node: TestNode): number {
  return 1 + node.children.reduce((total, child) => total + countNodes(child), 0);
}

export function fakeShikiImport(url: string): Promise<unknown> {
  if (url.endsWith("/core")) {
    return Promise.resolve({
      createHighlighterCore: () => ({
        codeToHtml: (code: string) => `<pre><code>${code.replaceAll("<", "&lt;")}</code></pre>`,
      }),
    });
  }
  if (url.includes("engine/javascript")) return Promise.resolve({ createJavaScriptRegexEngine: () => ({}) });
  if (url.includes("@shikijs/langs")) return Promise.resolve({ default: {} });
  if (url.includes("@shikijs/themes")) return Promise.resolve({ default: {} });
  return Promise.reject(new Error(`unexpected shiki module ${url}`));
}
