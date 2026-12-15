import { useEffect, useMemo, useState } from "react";
import { Copy, Download, Eraser } from "lucide-react";
import { Field, GhostButton, PrimaryButton, TextArea, TextInput, SuccessBox } from "../../components/ui";
import { DraftBanner, DraftToggle, useToolDraft } from "../../components/DraftControls";
import { copyText, saveText } from "../../lib/download";
import { stamp } from "../../lib/files";

interface Stats {
  words: number;
  chars: number;
  charsNoSpaces: number;
  lines: number;
  sentences: number;
  readingSeconds: number;
}

/** Pure stats core (exported for testability). */
export function textStats(text: string): Stats {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const sentences = trimmed ? (trimmed.match(/[^.!?\n]+[.!?]+/g)?.length ?? (words > 0 ? 1 : 0)) : 0;
  return {
    words,
    chars: text.length,
    charsNoSpaces: text.replace(/\s/g, "").length,
    lines: text ? text.split("\n").length : 0,
    sentences,
    readingSeconds: Math.round((words / 200) * 60),
  };
}

const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

const sentenceCase = (s: string) =>
  s.toLowerCase().replace(/(^\s*[a-z])|([.!?]\s+[a-z])/g, (c) => c.toUpperCase());

export default function TextToolkit() {
  const [text, setText] = useState("");
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const draft = useToolDraft("text-toolkit");
  useEffect(() => {
    draft.saveText(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, draft.saveText]);
  const stats = useMemo(() => textStats(text), [text]);

  const apply = (label: string, fn: (s: string) => string) => {
    setText((prev) => fn(prev));
    setDone(`${label} applied.`);
  };

  const dedupeLines = (s: string) => [...new Set(s.split("\n"))].join("\n");
  const replaceAll = () => {
    if (!find) {
      setDone("Type something in “Find” first.");
      return;
    }
    let count = 0;
    const next = text.split(find).join(replace);
    count = text.split(find).length - 1;
    setText(next);
    setDone(`Replaced ${count} occurrence${count === 1 ? "" : "s"}.`);
  };

  const statItems: Array<[string, string]> = [
    ["Words", String(stats.words)],
    ["Characters", stats.chars.toLocaleString()],
    ["Chars (no spaces)", stats.charsNoSpaces.toLocaleString()],
    ["Lines", String(stats.lines)],
    ["Sentences", String(stats.sentences)],
    ["Reading time", stats.readingSeconds > 0 ? `~${stats.readingSeconds}s` : "0s"],
  ];

  return (
    <div className="space-y-5">
      <DraftBanner
        draft={draft}
        onRestore={(rec) => {
          setText(rec.text ?? "");
          draft.dismiss();
        }}
      />
      <DraftToggle draft={draft} />
      <Field label="Your text">
        <TextArea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setDone(null);
          }}
          rows={10}
          spellCheck={false}
          placeholder="Paste or type your text here — counts update live, buttons transform everything at once."
        />
      </Field>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {statItems.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center">
            <dd className="text-lg font-bold text-slate-900">{value}</dd>
            <dt className="text-[11px] font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
          </div>
        ))}
      </dl>

      <div className="space-y-3">
        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-600 uppercase">Case</h3>
          <div className="flex flex-wrap gap-2">
            <GhostButton disabled={!text.trim()} onClick={() => apply("UPPERCASE", (s) => s.toUpperCase())}>UPPERCASE</GhostButton>
            <GhostButton disabled={!text.trim()} onClick={() => apply("lowercase", (s) => s.toLowerCase())}>lowercase</GhostButton>
            <GhostButton disabled={!text.trim()} onClick={() => apply("Title Case", titleCase)}>Title Case</GhostButton>
            <GhostButton disabled={!text.trim()} onClick={() => apply("Sentence case", sentenceCase)}>Sentence case</GhostButton>
          </div>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-600 uppercase">Lines</h3>
          <div className="flex flex-wrap gap-2">
            <GhostButton disabled={!text.trim()} onClick={() => apply("Trim", (s) => s.split("\n").map((l) => l.trim()).join("\n"))}>Trim each line</GhostButton>
            <GhostButton disabled={!text.trim()} onClick={() => apply("Duplicate lines removed", dedupeLines)}>Remove duplicate lines</GhostButton>
            <GhostButton disabled={!text.trim()} onClick={() => apply("Sorted A–Z", (s) => s.split("\n").sort((a, b) => a.localeCompare(b)).join("\n"))}>Sort A–Z</GhostButton>
            <GhostButton disabled={!text.trim()} onClick={() => apply("Sorted Z–A", (s) => s.split("\n").sort((a, b) => b.localeCompare(a)).join("\n"))}>Sort Z–A</GhostButton>
            <GhostButton disabled={!text.trim()} onClick={() => apply("Empty lines removed", (s) => s.split("\n").filter((l) => l.trim() !== "").join("\n"))}>Remove empty lines</GhostButton>
            <GhostButton disabled={!text.trim()} onClick={() => apply("Lines reversed", (s) => s.split("\n").reverse().join("\n"))}>Reverse lines</GhostButton>
          </div>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-600 uppercase">Find &amp; replace</h3>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-40 flex-1">
              <TextInput value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find…" aria-label="Find text" />
            </div>
            <div className="min-w-40 flex-1">
              <TextInput value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Replace with…" aria-label="Replacement text" />
            </div>
            <GhostButton onClick={replaceAll} disabled={!find}>Replace all</GhostButton>
          </div>
        </div>
      </div>

      <SuccessBox message={done} />

      <div className="flex flex-wrap gap-2">
        <PrimaryButton
          onClick={async () =>
            setDone((await copyText(text)) ? "Copied to clipboard." : "Copy was blocked — select the text and press Ctrl+C.")
          }
          disabled={!text}
        >
          <Copy className="h-4 w-4" aria-hidden /> Copy result
        </PrimaryButton>
        <GhostButton
          onClick={async () => {
            await saveText(text, `text-${stamp()}.txt`);
            setDone("Downloaded .txt file.");
          }}
          disabled={!text}
        >
          <Download className="h-4 w-4" aria-hidden /> Download .txt
        </GhostButton>
        <GhostButton
          onClick={() => {
            setText("");
            setDone(null);
          }}
          disabled={!text}
        >
          <Eraser className="h-4 w-4" aria-hidden /> Clear
        </GhostButton>
      </div>
    </div>
  );
}
