import { useState } from "react";
import { CheckCircle2, Copy, XCircle } from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import { FileList, type FileRow } from "../../components/FileList";
import { ChipButton, ErrorBox, Field, GhostButton, SectionTitle, Select, SuccessBox, TextArea, TextInput } from "../../components/ui";
import { copyText } from "../../lib/download";
import { id } from "../../lib/files";

type Algo = "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";

async function digestHex(data: ArrayBuffer | string, algo: Algo): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest(algo, bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default function HashGenerator() {
  const [source, setSource] = useState<"text" | "file">("text");
  const [algo, setAlgo] = useState<Algo>("SHA-256");
  const [text, setText] = useState("");
  const [file, setFile] = useState<FileRow | null>(null);
  const [hash, setHash] = useState("");
  const [upper, setUpper] = useState(false);
  const [expected, setExpected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const compute = async (a: Algo = algo) => {
    setBusy(true);
    setError(null);
    try {
      if (source === "text") {
        if (!text) {
          setHash("");
          return;
        }
        setHash(await digestHex(text, a));
      } else {
        if (!file) {
          setHash("");
          return;
        }
        setHash(await digestHex(await file.file.arrayBuffer(), a));
      }
    } catch {
      setError("Hashing failed in this browser/webview (Web Crypto unavailable). Try the desktop app or a newer browser.");
      setHash("");
    } finally {
      setBusy(false);
    }
  };

  const pickFile = (files: File[]) => {
    const f = files[0];
    setFile(f ? { id: id(), file: f } : null);
    setHash("");
    setError(null);
    setDone(null);
  };

  const display = upper ? hash.toUpperCase() : hash;
  const match =
    expected.trim() && hash
      ? expected.trim().toLowerCase() === hash.toLowerCase()
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <ChipButton active={source === "text"} onClick={() => { setSource("text"); setHash(""); }}>Text</ChipButton>
        <ChipButton active={source === "file"} onClick={() => { setSource("file"); setHash(""); }}>File</ChipButton>
        <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" aria-hidden />
        <Select value={algo} onChange={(e) => { const a = e.target.value as Algo; setAlgo(a); void compute(a); }} className="w-36">
          <option>SHA-256</option>
          <option>SHA-512</option>
          <option>SHA-384</option>
          <option>SHA-1</option>
        </Select>
      </div>

      {source === "text" ? (
        <Field label="Text to hash" hint="Exactly as typed — an extra trailing newline changes the hash.">
          <TextArea
            value={text}
            onChange={(e) => { setText(e.target.value); setHash(""); }}
            rows={5}
            spellCheck={false}
            placeholder="Type or paste text…"
          />
        </Field>
      ) : (
        <div className="space-y-3">
          <Dropzone accept="*" multiple={false} onFiles={pickFile} label="Drop a file to hash" hint="Works with any size your device can hold in memory — installers, disk images, archives." />
          {file ? (
            <div>
              <SectionTitle>File</SectionTitle>
              <FileList items={[file]} reorderable={false} onMove={() => undefined} onRemove={() => { setFile(null); setHash(""); }} />
            </div>
          ) : null}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <GhostButton onClick={() => compute()} disabled={busy || (source === "text" ? !text : !file)}>
          {busy ? "Hashing…" : `Hash with ${algo}`}
        </GhostButton>
        <GhostButton
          onClick={async () => setDone((await copyText(display)) ? "Hash copied." : "Copy was blocked — select the hash and press Ctrl+C.")}
          disabled={!hash}
        >
          <Copy className="h-4 w-4" aria-hidden /> Copy hash
        </GhostButton>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={upper} onChange={(e) => setUpper(e.target.checked)} className="h-4 w-4 accent-teal-700" />
          UPPERCASE
        </label>
      </div>

      {hash ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <p className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">{algo} digest</p>
          <code className="font-mono text-sm break-all text-slate-900">{display}</code>
          <p className="mt-1 text-xs text-slate-400">{hash.length / 2 * 8}-bit · {hash.length} hex chars</p>
        </div>
      ) : null}

      <ErrorBox message={error} />
      <SuccessBox message={done} />

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <Field label="Compare against an expected hash (optional)" hint="Paste the publisher's checksum — we'll tell you if they match.">
          <TextInput value={expected} onChange={(e) => setExpected(e.target.value)} placeholder="e.g. a3f5… (hex)" className="font-mono" />
        </Field>
        {match !== null ? (
          <p className={`mt-3 flex items-center gap-1.5 text-sm font-semibold ${match ? "text-teal-700" : "text-red-700"}`}>
            {match ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <XCircle className="h-4 w-4" aria-hidden />}
            {match ? "Match — this is exactly the expected content." : "No match — the content differs from the expected hash (corrupted download, or wrong algorithm)."}
          </p>
        ) : null}
      </div>
    </div>
  );
}
