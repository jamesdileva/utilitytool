import { useEffect, useMemo, useState } from "react";
import { Braces, CheckCircle2, Copy, Download, Eraser, FileJson, Shrink } from "lucide-react";
import { ErrorBox, Field, GhostButton, PrimaryButton, Select, SuccessBox, TextArea } from "../../components/ui";
import { DraftBanner, DraftToggle, useToolDraft } from "../../components/DraftControls";
import { copyText, saveText } from "../../lib/download";
import { stamp } from "../../lib/files";
import { Dropzone } from "../../components/Dropzone";

interface ParseResult {
  ok: boolean;
  error: string | null;
  /** 1-based line/column when the runtime reported a position. */
  line: number | null;
  column: number | null;
  stats: { nodes: number; keys: number } | null;
}

function locate(text: string, message: string): { line: number; column: number } | { line: null; column: null } {
  const m = message.match(/position\s+(\d+)/i);
  if (!m) return { line: null, column: null };
  const pos = Math.min(Number(m[1]), text.length);
  const upto = text.slice(0, pos);
  const line = upto.split("\n").length;
  const column = pos - upto.lastIndexOf("\n");
  return { line, column };
}

function countStats(value: unknown): { nodes: number; keys: number } {
  let nodes = 0;
  let keys = 0;
  const walk = (v: unknown) => {
    nodes += 1;
    if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") {
      keys += Object.keys(v).length;
      Object.values(v).forEach(walk);
    }
  };
  walk(value);
  return { nodes, keys };
}

/** Pure-ish parse core (exported for testability). */
export function analyzeJson(text: string): ParseResult & { value?: unknown } {
  if (!text.trim()) return { ok: false, error: "Nothing to parse yet — paste some JSON first.", line: null, column: null, stats: null };
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, error: null, line: null, column: null, stats: countStats(value), value };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid JSON.";
    const { line, column } = locate(text, message);
    return { ok: false, error: message, line, column, stats: null };
  }
}

export default function JsonFormatter() {
  const [input, setInput] = useState("");
  const [indent, setIndent] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const draft = useToolDraft("json-formatter");
  useEffect(() => {
    draft.saveText(input);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, draft.saveText]);

  const live = useMemo(() => analyzeJson(input), [input]);

  const apply = (mode: "format" | "minify") => {
    const r = analyzeJson(input);
    if (!r.ok || r.value === undefined) {
      setError(r.error ?? "Invalid JSON.");
      setDone(null);
      return;
    }
    setError(null);
    setInput(mode === "format" ? JSON.stringify(r.value, null, indent) : JSON.stringify(r.value));
    setDone(mode === "format" ? "Formatted. ✓" : "Minified to a single line. ✓");
  };

  const loadFile = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    try {
      setInput(await f.text());
      setError(null);
      setDone(`Loaded ${f.name}.`);
    } catch {
      setError(`Couldn't read ${f.name}.`);
    }
  };

  const copy = async () => {
    setDone((await copyText(input)) ? "Copied to clipboard." : "Clipboard was blocked — select the text and copy manually (Ctrl+C).");
  };

  const download = async () => {
    const r = analyzeJson(input);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const pretty = JSON.stringify(r.value, null, indent);
    await saveText(pretty, `json-${stamp()}.json`, "application/json;charset=utf-8");
    setDone("Downloaded formatted .json file.");
  };

  return (
    <div className="space-y-5">
      <Dropzone accept=".json,application/json" multiple={false} onFiles={loadFile} label="Load a .json file (optional)" hint="Or just paste below." />

      <DraftBanner
        draft={draft}
        onRestore={(rec) => {
          setInput(rec.text ?? "");
          draft.dismiss();
        }}
      />
      <DraftToggle draft={draft} />

      <Field
        label="Your JSON"
        hint={
          input.trim()
            ? live.ok
              ? `Valid JSON · ${live.stats?.nodes ?? 0} values · ${live.stats?.keys ?? 0} keys · ${input.split("\n").length} lines`
              : "Invalid JSON — see the error below."
            : "Paste JSON here…"
        }
      >
        <TextArea
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError(null);
          }}
          rows={14}
          spellCheck={false}
          placeholder={'{\n  "paste": "your JSON here",\n  "or": "load a .json file above"\n}'}
        />
      </Field>

      {live.ok && input.trim() ? (
        <p className="flex items-center gap-1.5 text-sm font-medium text-teal-700">
          <CheckCircle2 className="h-4 w-4" aria-hidden /> Valid JSON
        </p>
      ) : null}

      {error ? (
        <ErrorBox
          message={
            error +
            (live.line !== null && live.column !== null ? ` (around line ${live.line}, column ${live.column})` : "")
          }
        />
      ) : null}
      <SuccessBox message={done} />

      <div className="flex flex-wrap items-end gap-2">
        <PrimaryButton disabled={!input.trim()} onClick={() => apply("format")}>
          <Braces className="h-4 w-4" aria-hidden /> Format
        </PrimaryButton>
        <GhostButton disabled={!input.trim()} onClick={() => apply("minify")}>
          <Shrink className="h-4 w-4" aria-hidden /> Minify
        </GhostButton>
        <div className="w-28">
          <Field label="Indent">
            <Select value={indent} onChange={(e) => setIndent(Number(e.target.value))}>
              <option value={2}>2 spaces</option>
              <option value={4}>4 spaces</option>
              <option value={0}>Tab</option>
            </Select>
          </Field>
        </div>
        <GhostButton onClick={copy} disabled={!input.trim()}>
          <Copy className="h-4 w-4" aria-hidden /> Copy
        </GhostButton>
        <GhostButton onClick={download} disabled={!live.ok}>
          <Download className="h-4 w-4" aria-hidden /> Download .json
        </GhostButton>
        <GhostButton
          onClick={() => {
            setInput("");
            setError(null);
            setDone(null);
          }}
          disabled={!input}
        >
          <Eraser className="h-4 w-4" aria-hidden /> Clear
        </GhostButton>
        <span className="hidden items-center gap-1 text-xs text-slate-400 sm:flex">
          <FileJson className="h-3.5 w-3.5" aria-hidden /> Trailing commas are the #1 JSON error — check the line above.
        </span>
      </div>
    </div>
  );
}
