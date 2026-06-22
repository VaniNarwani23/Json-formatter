import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "JSON Formatter & Validator — A quiet workspace for clean JSON" },
      {
        name: "description",
        content:
          "Format, validate, minify, diff and infer schemas for JSON in a calm, focused workspace. Entirely in your browser.",
      },
      { property: "og:title", content: "JSON Formatter & Validator" },
      {
        property: "og:description",
        content: "Format, validate, minify, diff and infer schemas for JSON.",
      },
    ],
  }),
  component: JsonFormatter,
});

const INDENT_SIZE = 2;

type Status = { state: "idle" | "valid" | "invalid"; label: string };
type WindowTab = "editor" | "diff" | "schema";

const SAMPLE_JSON = `{
  "name":"Ada Lovelace","role":"engineer","active":true,
  "skills":["analysis","logic","poetry"],"projects":[
    {"id":1,"title":"Analytical Engine","year":1843,"shipped":false},
    {"id":2,"title":"Bernoulli Notes","year":1843,"shipped":true}
  ],"meta":{"followers":1815,"links":null}
}`;

function escapeHtml(str: string) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlightJson(jsonText: string) {
  const pattern =
    /("(\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(\.\d+)?([eE][+-]?\d+)?)/g;
  return escapeHtml(jsonText).replace(pattern, (match) => {
    let cls = "jf-tok-number";
    if (/^"/.test(match)) cls = /:$/.test(match) ? "jf-tok-key" : "jf-tok-string";
    else if (/true|false/.test(match)) cls = "jf-tok-bool";
    else if (/null/.test(match)) cls = "jf-tok-null";
    return `<span class="${cls}">${match}</span>`;
  });
}

function describePosition(source: string, index: number) {
  const slice = source.slice(0, index);
  const line = slice.split("\n").length;
  const lastNewline = slice.lastIndexOf("\n");
  return { line, column: index - lastNewline };
}

function buildErrorMessage(error: unknown, source: string) {
  const raw = (error instanceof Error && error.message) || "Invalid JSON";
  const inline = raw.match(/line (\d+) column (\d+)/i);
  if (inline) return `Invalid JSON — line ${inline[1]}, column ${inline[2]}`;
  const pos = raw.match(/position (\d+)/i);
  if (pos) {
    const { line, column } = describePosition(source, Number(pos[1]));
    return `Invalid JSON — line ${line}, column ${column}`;
  }
  return "Invalid JSON — check syntax";
}

function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function lineCount(s: string) {
  if (!s) return 0;
  return s.split("\n").length;
}

function buildDiff(a: string, b: string) {
  const al = a.split("\n");
  const bl = b.split("\n");
  const max = Math.max(al.length, bl.length);
  const rows: { tag: "same" | "add" | "del"; text: string; n: number }[] = [];
  for (let i = 0; i < max; i++) {
    const left = al[i];
    const right = bl[i];
    if (left === right) {
      rows.push({ tag: "same", text: right ?? "", n: i + 1 });
    } else {
      if (left !== undefined) rows.push({ tag: "del", text: left, n: i + 1 });
      if (right !== undefined) rows.push({ tag: "add", text: right, n: i + 1 });
    }
  }
  return rows;
}

function inferSchema(value: unknown): Record<string, unknown> {
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) {
    if (value.length === 0) return { type: "array", items: {} };
    const itemSchemas = value.slice(0, 12).map(inferSchema);
    const first = JSON.stringify(itemSchemas[0]);
    const uniform = itemSchemas.every((s) => JSON.stringify(s) === first);
    return { type: "array", items: uniform ? itemSchemas[0] : { oneOf: itemSchemas } };
  }
  const t = typeof value;
  if (t === "object") {
    const obj = value as Record<string, unknown>;
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const k of Object.keys(obj)) {
      properties[k] = inferSchema(obj[k]);
      required.push(k);
    }
    return { type: "object", properties, required };
  }
  if (t === "number") return { type: Number.isInteger(value) ? "integer" : "number" };
  return { type: t };
}

function JsonFormatter() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ state: "idle", label: "Idle" });
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<WindowTab>("editor");
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [cmdkQuery, setCmdkQuery] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const cmdkInputRef = useRef<HTMLInputElement>(null);

  const highlighted = useMemo(() => (output ? highlightJson(output) : ""), [output]);
  const inputLines = useMemo(() => lineCount(input || " "), [input]);
  const outputLines = useMemo(() => (output ? lineCount(output) : 1), [output]);

  const schemaText = useMemo(() => {
    if (!output) return "";
    try {
      return JSON.stringify(inferSchema(JSON.parse(output)), null, INDENT_SIZE);
    } catch {
      return "";
    }
  }, [output]);
  const schemaHighlighted = useMemo(
    () => (schemaText ? highlightJson(schemaText) : ""),
    [schemaText],
  );
  const diffRows = useMemo(() => (output ? buildDiff(input, output) : []), [input, output]);

  const gutter = (count: number) =>
    Array.from({ length: Math.max(count, 18) }, (_, i) => i + 1).join("\n");

  const run = (mode: "format" | "minify") => {
    const raw = input.trim();
    if (!raw) {
      setOutput("");
      setError("Nothing to validate yet — paste JSON into the input panel.");
      setStatus({ state: "invalid", label: "Empty" });
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      const text =
        mode === "format" ? JSON.stringify(parsed, null, INDENT_SIZE) : JSON.stringify(parsed);
      setOutput(text);
      setError(null);
      setStatus({ state: "valid", label: "Valid JSON" });
    } catch (err) {
      setOutput("");
      setError(buildErrorMessage(err, input));
      setStatus({ state: "invalid", label: "Invalid JSON" });
    }
  };

  const handleClear = () => {
    setInput("");
    setOutput("");
    setError(null);
    setStatus({ state: "idle", label: "Idle" });
    inputRef.current?.focus();
  };

  const handleCopy = async (text?: string) => {
    const value = text ?? output;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      void 0;
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setInput(text);
        inputRef.current?.focus();
      }
    } catch {
      void 0;
    }
  };

  const handleDownload = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "formatted.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const loadSample = () => {
    setInput(SAMPLE_JSON);
    setStatus({ state: "idle", label: "Idle" });
    setError(null);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const onInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    if (!e.target.value.trim()) setStatus({ state: "idle", label: "Idle" });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      run("format");
      return;
    }
    if (e.shiftKey && (e.key === "M" || e.key === "m")) {
      e.preventDefault();
      run("minify");
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      handleClear();
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((v) => !v);
      } else if (e.key === "Escape" && cmdkOpen) {
        setCmdkOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cmdkOpen]);

  useEffect(() => {
    if (cmdkOpen) setTimeout(() => cmdkInputRef.current?.focus(), 0);
    else setCmdkQuery("");
  }, [cmdkOpen]);

  const fmt = (n: number) => n.toLocaleString();

  const commands = useMemo(
    () => [
      { id: "format", label: "Format & validate", hint: "⌘ ↵", run: () => run("format") },
      { id: "minify", label: "Minify JSON", hint: "⇧ M", run: () => run("minify") },
      { id: "copy", label: "Copy output", hint: "", run: () => handleCopy() },
      { id: "download", label: "Download as .json", hint: "", run: handleDownload },
      { id: "paste", label: "Paste from clipboard", hint: "", run: handlePaste },
      { id: "sample", label: "Load sample JSON", hint: "", run: loadSample },
      { id: "clear", label: "Clear input", hint: "esc", run: handleClear },
      { id: "tab-editor", label: "Switch to Editor view", hint: "", run: () => setTab("editor") },
      { id: "tab-diff", label: "Switch to Diff view", hint: "", run: () => setTab("diff") },
      { id: "tab-schema", label: "Switch to Schema view", hint: "", run: () => setTab("schema") },
    ],
    [input, output],
  );
  const filteredCommands = useMemo(() => {
    const q = cmdkQuery.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q));
  }, [cmdkQuery, commands]);

  return (
    <div className="jf-app">
      <header className="jf-nav">
        <div className="jf-nav-left">
          <a href="/" className="jf-brand" aria-label="json/fmt home">
            <span className="jf-brand-mark">{"{}"}</span>
            <span className="jf-brand-text">
              <span>json</span>
              <span className="jf-brand-slash">/</span>
              <span>fmt</span>
            </span>
            <span className="jf-brand-tag">v1.0</span>
          </a>
          <span className="jf-nav-sep" aria-hidden />
          <nav className="jf-nav-primary" aria-label="Primary">
            <button
              type="button"
              className={`jf-nav-link${tab === "editor" ? " is-active" : ""}`}
              onClick={() => setTab("editor")}
            >
              <span className="jf-nav-dot" />
              Formatter
            </button>
            <button
              type="button"
              className={`jf-nav-link${tab === "diff" ? " is-active" : ""}`}
              onClick={() => setTab("diff")}
            >
              Diff
            </button>
            <button
              type="button"
              className={`jf-nav-link${tab === "schema" ? " is-active" : ""}`}
              onClick={() => setTab("schema")}
            >
              Schema
            </button>
          </nav>
        </div>
        <div className="jf-nav-right">
          <button
            type="button"
            className="jf-cmdk"
            onClick={() => setCmdkOpen(true)}
            aria-label="Open command palette"
          >
            <span className="jf-cmdk-icon">⌘</span>
            <span className="jf-cmdk-text">Run a command…</span>
            <span className="jf-kbd">
              <kbd>⌘</kbd>
              <kbd>K</kbd>
            </span>
          </button>
          <span className="jf-status" data-state={status.state}>
            <span className="jf-status-dot" />
            <span>{status.label}</span>
          </span>
        </div>
      </header>

      <section className="jf-hero">
        <div>
          <div className="jf-eyebrow">A no-noise JSON workbench</div>
          <h1>
            <em>Format, validate &amp;</em>
            <br />
            ship <span className="jf-accent-word">clean JSON.</span>
          </h1>
          <p>
            A focused two-pane editor for pasting, fixing, and shaping JSON. Runs entirely in your
            browser nothing leaves your tab.
          </p>
          <div className="jf-hero-cta">
            <button className="jf-btn jf-btn-primary" type="button" onClick={loadSample}>
              Try a sample
            </button>
            <button className="jf-btn jf-btn-ghost" type="button" onClick={() => setCmdkOpen(true)}>
              Open command palette
              <span className="jf-kbd">
                <kbd>⌘</kbd>
                <kbd>K</kbd>
              </span>
            </button>
          </div>
        </div>

        <aside className="jf-shortcut" id="shortcuts" aria-label="Keyboard shortcuts">
          <div className="jf-shortcut-row">
            <span>Format &amp; validate</span>
            <span className="jf-kbd">
              <kbd>⌘</kbd>
              <kbd>↵</kbd>
            </span>
          </div>
          <div className="jf-shortcut-row">
            <span>Minify</span>
            <span className="jf-kbd">
              <kbd>⇧</kbd>
              <kbd>M</kbd>
            </span>
          </div>
          <div className="jf-shortcut-row">
            <span>Command palette</span>
            <span className="jf-kbd">
              <kbd>⌘</kbd>
              <kbd>K</kbd>
            </span>
          </div>
          <div className="jf-shortcut-row">
            <span>Clear input</span>
            <span className="jf-kbd">
              <kbd>esc</kbd>
            </span>
          </div>
        </aside>
      </section>

      <main className="jf-window-wrap" id="workspace">
        <div className="jf-window">
          <div className="jf-window-bar">
            <div className="jf-traffic" aria-hidden>
              <span className="jf-traffic-dot jf-traffic-red" />
              <span className="jf-traffic-dot jf-traffic-yellow" />
              <span className="jf-traffic-dot jf-traffic-green" />
            </div>
            <div className="jf-window-url">
              <span className="jf-window-lock" aria-hidden>
                ⌁
              </span>
              <span className="jf-window-host">json.fmt</span>
              <span className="jf-window-path">/{tab}</span>
            </div>
            <div className="jf-window-tabs" role="tablist">
              {(["editor", "diff", "schema"] as WindowTab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`jf-window-tab${tab === t ? " is-active" : ""}`}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                >
                  {tab === t && <span className="jf-window-tab-dot" />}
                  {t === "editor" ? "Editor" : t === "diff" ? "Diff" : "Schema"}
                </button>
              ))}
            </div>
          </div>

          {tab === "editor" && (
            <div className="jf-workspace">
              <section className="jf-card" aria-labelledby="jf-input-label">
                <div className="jf-card-head">
                  <span className="jf-tab" data-active="true">
                    <span className="jf-tab-dot" />
                    <span id="jf-input-label">input.json</span>
                  </span>
                  <span className="jf-card-meta">
                    <span>{fmt(inputLines)} lines</span>
                    <span>{fmt(input.length)} chars</span>
                    <span>{bytes(new Blob([input]).size)}</span>
                  </span>
                </div>

                <div className="jf-editor">
                  <div className="jf-gutter" aria-hidden>
                    {gutter(inputLines)}
                  </div>
                  <textarea
                    ref={inputRef}
                    className="jf-textarea"
                    value={input}
                    onChange={onInputChange}
                    onKeyDown={onKeyDown}
                    placeholder={'// paste raw JSON\n{\n  "name": "Ada",\n  "active": true\n}'}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoComplete="off"
                  />
                </div>

                {error && (
                  <div className="jf-error" role="alert">
                    <span className="jf-error-label">syntax</span>
                    <span>{error}</span>
                  </div>
                )}

                <div className="jf-card-foot">
                  <div className="jf-actions">
                    <button
                      className="jf-btn jf-btn-primary"
                      type="button"
                      onClick={() => run("format")}
                    >
                      Format &amp; Validate
                      <span className="jf-kbd">
                        <kbd>⌘</kbd>
                        <kbd>↵</kbd>
                      </span>
                    </button>
                    <button
                      className="jf-btn jf-btn-ghost"
                      type="button"
                      onClick={() => run("minify")}
                    >
                      Minify
                    </button>
                    <button className="jf-btn jf-btn-quiet" type="button" onClick={handlePaste}>
                      Paste
                    </button>
                    <button className="jf-btn jf-btn-quiet" type="button" onClick={loadSample}>
                      Sample
                    </button>
                  </div>
                  <button className="jf-btn jf-btn-quiet" type="button" onClick={handleClear}>
                    Clear
                  </button>
                </div>
              </section>

              <section className="jf-card" aria-labelledby="jf-output-label">
                <div className="jf-card-head">
                  <span className="jf-tab" data-active={output ? "true" : "false"}>
                    <span className="jf-tab-dot" />
                    <span id="jf-output-label">output.json</span>
                  </span>
                  <div className="jf-actions">
                    <span className="jf-card-meta">
                      <span>{fmt(outputLines)} lines</span>
                      <span>{fmt(output.length)} chars</span>
                    </span>
                    <button
                      type="button"
                      className="jf-icon-btn"
                      onClick={handleDownload}
                      disabled={!output}
                      aria-label="Download output"
                    >
                      ↓ download
                    </button>
                    <button
                      type="button"
                      className={`jf-icon-btn${copied ? " copied" : ""}`}
                      onClick={() => handleCopy()}
                      disabled={!output}
                      aria-label="Copy output"
                    >
                      {copied ? "✓ copied" : "⧉ copy"}
                    </button>
                  </div>
                </div>

                <div className="jf-editor">
                  <div className="jf-gutter" aria-hidden>
                    {gutter(outputLines)}
                  </div>
                  <pre className="jf-output" aria-live="polite">
                    {output ? (
                      <code dangerouslySetInnerHTML={{ __html: highlighted }} />
                    ) : (
                      <code className="jf-output-placeholder">
                        // formatted JSON will appear here
                      </code>
                    )}
                  </pre>
                </div>
              </section>
            </div>
          )}

          {tab === "diff" && (
            <div className="jf-panel">
              <div className="jf-card-head">
                <span className="jf-tab" data-active="true">
                  <span className="jf-tab-dot" />
                  <span>input.json ↔ output.json</span>
                </span>
                <span className="jf-card-meta">
                  <span>{diffRows.filter((r) => r.tag === "add").length} added</span>
                  <span>{diffRows.filter((r) => r.tag === "del").length} removed</span>
                </span>
              </div>
              <div className="jf-diff">
                {output ? (
                  diffRows.map((row, i) => (
                    <div key={i} className={`jf-diff-row jf-diff-${row.tag}`}>
                      <span className="jf-diff-sign">
                        {row.tag === "add" ? "+" : row.tag === "del" ? "−" : " "}
                      </span>
                      <pre className="jf-diff-text">{row.text || " "}</pre>
                    </div>
                  ))
                ) : (
                  <div className="jf-empty">
                    Format some JSON first — the diff compares your raw input against the formatted
                    output.
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "schema" && (
            <div className="jf-panel">
              <div className="jf-card-head">
                <span className="jf-tab" data-active="true">
                  <span className="jf-tab-dot" />
                  <span>inferred.schema.json</span>
                </span>
                <div className="jf-actions">
                  <button
                    type="button"
                    className="jf-icon-btn"
                    onClick={() => handleCopy(schemaText)}
                    disabled={!schemaText}
                  >
                    ⧉ copy schema
                  </button>
                </div>
              </div>
              <div className="jf-editor">
                <div className="jf-gutter" aria-hidden>
                  {gutter(lineCount(schemaText || " "))}
                </div>
                <pre className="jf-output">
                  {schemaText ? (
                    <code dangerouslySetInnerHTML={{ __html: schemaHighlighted }} />
                  ) : (
                    <code className="jf-output-placeholder">
                      // format valid JSON to infer a draft-07 schema
                    </code>
                  )}
                </pre>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="jf-footer" id="about">
        <p>Built with care · runs entirely in your browser · zero tracking</p>
        <p className="footer-credit">
          Vani Narwani | <a href="mailto:vaninarwani@gmail.com">vaninarwani@gmail.com</a>
        </p>
        <a
          className="jf-footer-btn"
          href="https://digitalheroesco.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          Built for Digital Heroes
          <span className="jf-footer-arrow" aria-hidden>
            ↗
          </span>
        </a>
      </footer>

      {cmdkOpen && (
        <div
          className="jf-cmdk-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setCmdkOpen(false)}
        >
          <div className="jf-cmdk-panel" onClick={(e) => e.stopPropagation()}>
            <div className="jf-cmdk-search">
              <span className="jf-cmdk-icon">⌘</span>
              <input
                ref={cmdkInputRef}
                className="jf-cmdk-input"
                value={cmdkQuery}
                onChange={(e) => setCmdkQuery(e.target.value)}
                placeholder="Type a command…"
              />
              <span className="jf-kbd">
                <kbd>esc</kbd>
              </span>
            </div>
            <ul className="jf-cmdk-list">
              {filteredCommands.length === 0 ? (
                <li className="jf-cmdk-empty">No commands match “{cmdkQuery}”.</li>
              ) : (
                filteredCommands.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="jf-cmdk-item"
                      onClick={() => {
                        c.run();
                        setCmdkOpen(false);
                      }}
                    >
                      <span>{c.label}</span>
                      {c.hint && <span className="jf-cmdk-hint">{c.hint}</span>}
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
