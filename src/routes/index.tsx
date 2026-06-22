import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "JSON Formatter & Validator — A quiet workspace for clean JSON" },
      { name: "description", content: "Format, validate, and minify JSON in a calm, focused workspace. Entirely in your browser." },
      { property: "og:title", content: "JSON Formatter & Validator" },
      { property: "og:description", content: "Format, validate, and minify JSON in a calm, focused workspace." },
    ],
  }),
  component: JsonFormatter,
});

const INDENT_SIZE = 2;

type Status = { state: "idle" | "valid" | "invalid"; label: string };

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

function JsonFormatter() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>({ state: "idle", label: "Idle" });
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const highlighted = useMemo(() => (output ? highlightJson(output) : ""), [output]);
  const inputLines = useMemo(() => lineCount(input || " "), [input]);
  const outputLines = useMemo(() => (output ? lineCount(output) : 1), [output]);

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
      const text = mode === "format" ? JSON.stringify(parsed, null, INDENT_SIZE) : JSON.stringify(parsed);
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

  const handleCopy = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* noop */
    }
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

  const fmt = (n: number) => n.toLocaleString();

  return (
    <div className="jf-app">
      {/* Top nav */}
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
            <a className="jf-nav-link is-active" href="#workspace">
              <span className="jf-nav-dot" />
              Formatter
            </a>
            <a className="jf-nav-link" href="#shortcuts">Shortcuts</a>
            <a className="jf-nav-link" href="#about">About</a>
          </nav>
        </div>
        <div className="jf-nav-right">
          <button type="button" className="jf-cmdk" aria-label="Open command palette">
            <span className="jf-cmdk-icon">⌘</span>
            <span className="jf-cmdk-text">Search</span>
            <span className="jf-kbd"><kbd>⌘</kbd><kbd>K</kbd></span>
          </button>
          <span className="jf-status" data-state={status.state}>
            <span className="jf-status-dot" />
            <span>{status.label}</span>
          </span>
        </div>
      </header>

      {/* Hero */}
      <section className="jf-hero">
        <div>
          <div className="jf-eyebrow">A no-noise JSON workbench</div>
          <h1>
            <em>Format, validate &amp;</em>
            <br />
            ship <span className="jf-accent-word">clean JSON.</span>
          </h1>
          <p>
            A focused two-pane editor for pasting, fixing, and shaping JSON.
            Runs entirely in your browser — nothing leaves your tab.
          </p>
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
            <span>Clear input</span>
            <span className="jf-kbd">
              <kbd>esc</kbd>
            </span>
          </div>
        </aside>
      </section>

      {/* Workspace — macOS window frame */}
      <main className="jf-window-wrap" id="workspace">
        <div className="jf-window">
          <div className="jf-window-bar">
            <div className="jf-traffic" aria-hidden>
              <span className="jf-traffic-dot jf-traffic-red" />
              <span className="jf-traffic-dot jf-traffic-yellow" />
              <span className="jf-traffic-dot jf-traffic-green" />
            </div>
            <div className="jf-window-url">
              <span className="jf-window-lock" aria-hidden>⌁</span>
              <span className="jf-window-host">json.fmt</span>
              <span className="jf-window-path">/workspace</span>
            </div>
            <div className="jf-window-tabs" role="tablist">
              <button className="jf-window-tab is-active" role="tab" aria-selected="true">
                <span className="jf-window-tab-dot" /> Editor
              </button>
              <button className="jf-window-tab" role="tab" aria-selected="false">Diff</button>
              <button className="jf-window-tab" role="tab" aria-selected="false">Schema</button>
            </div>
          </div>

          <div className="jf-workspace">
        {/* INPUT CARD */}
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
              <button className="jf-btn jf-btn-primary" type="button" onClick={() => run("format")}>
                Format &amp; Validate
                <span className="jf-kbd">
                  <kbd>⌘</kbd>
                  <kbd>↵</kbd>
                </span>
              </button>
              <button className="jf-btn jf-btn-ghost" type="button" onClick={() => run("minify")}>
                Minify
              </button>
            </div>
            <button className="jf-btn jf-btn-quiet" type="button" onClick={handleClear}>
              Clear
            </button>
          </div>
        </section>

        {/* OUTPUT CARD */}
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
                className={`jf-icon-btn${copied ? " copied" : ""}`}
                onClick={handleCopy}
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
        </div>
      </main>

      <footer className="jf-footer" id="about">
        <p>
          Your Name · <a href="mailto:your@email.com">your@email.com</a>
        </p>
        <a
          className="jf-footer-btn"
          href="https://digitalheroesco.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          Built for Digital Heroes
          <span className="jf-footer-arrow" aria-hidden>↗</span>
        </a>
      </footer>
    </div>
  );
}
