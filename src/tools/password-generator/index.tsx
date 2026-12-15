import { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { Checkbox, ChipButton, Field, GhostButton, PrimaryButton, Select, SuccessBox } from "../../components/ui";
import { copyText } from "../../lib/download";

/** Unbiased random integer in [0, max) via rejection sampling. */
function randInt(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  let x = 0;
  do {
    crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return x % max;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const SETS = {
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{}<>?",
};
const AMBIGUOUS = /[l1IO0]/g;

const WORDS = (
  "correct horse battery staple river mountain window garden silver velvet harbor lantern meadow compass " +
  "voyage whisper thunder pillow rocket sunset marble falcon copper willow bracket castle jungle kernel " +
  "lemon magnet nectar orbit pebble quiver riddle saddle timber tundra umbrella velvet walnut xenon yellow " +
  "zephyr anchor beacon cinder dagger ember fjord glacier harvest island juniper kettle lagoon mosaic nutmeg " +
  "onyx prairie quartz raven saffron topaz"
).split(" ");

const entropyLabel = (bits: number) =>
  bits < 40 ? "Weak — add length" : bits < 60 ? "Okay for low-value accounts" : bits < 90 ? "Strong" : "Excellent";

export default function PasswordGenerator() {
  const [mode, setMode] = useState<"password" | "passphrase">("password");
  const [length, setLength] = useState(16);
  const [lower, setLower] = useState(true);
  const [upper, setUpper] = useState(true);
  const [digits, setDigits] = useState(true);
  const [symbols, setSymbols] = useState(true);
  const [noAmbiguous, setNoAmbiguous] = useState(false);
  const [wordCount, setWordCount] = useState(5);
  const [separator, setSeparator] = useState("-");
  const [capitalize, setCapitalize] = useState(true);
  const [appendNumber, setAppendNumber] = useState(true);

  const [secret, setSecret] = useState("");
  const [bits, setBits] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);

  const generate = useCallback(() => {
    if (mode === "password") {
      const pools: string[] = [];
      if (lower) pools.push(SETS.lower);
      if (upper) pools.push(SETS.upper);
      if (digits) pools.push(SETS.digits);
      if (symbols) pools.push(SETS.symbols);
      if (pools.length === 0) {
        setSecret("");
        setBits(0);
        return;
      }
      const clean = (s: string) => (noAmbiguous ? s.replace(AMBIGUOUS, "") : s);
      const poolList = pools.map(clean).filter(Boolean);
      const pool = poolList.join("");
      // Guarantee one char from each selected pool, fill the rest from the union.
      const chars = poolList.map((p) => p[randInt(p.length)]);
      while (chars.length < length) chars.push(pool[randInt(pool.length)]);
      const result = shuffle(chars.slice(0, length)).join("");
      setSecret(result);
      setBits(Math.round(length * Math.log2(pool.length)));
    } else {
      const picked = Array.from({ length: wordCount }, () => WORDS[randInt(WORDS.length)]);
      const words = picked.map((w) => (capitalize ? w[0].toUpperCase() + w.slice(1) : w));
      let result = words.join(separator);
      if (appendNumber) result += separator + String(randInt(100));
      setSecret(result);
      setBits(Math.round(wordCount * Math.log2(WORDS.length) + (appendNumber ? Math.log2(100) : 0)));
    }
    setDone(null);
  }, [mode, length, lower, upper, digits, symbols, noAmbiguous, wordCount, separator, capitalize, appendNumber]);

  useEffect(() => {
    generate();
    // Regenerate only on mount / mode switch; settings changes apply on next Generate click.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const useSecret = async () => {
    const ok = await copyText(secret);
    if (ok) {
      setHistory((prev) => [secret, ...prev.filter((s) => s !== secret)].slice(0, 5));
      setDone("Copied. Paste it into your password manager — then it only lives there, not here.");
    } else {
      setDone("Copy was blocked — select the password above and press Ctrl+C.");
    }
  };

  const pct = Math.min(100, Math.round((bits / 128) * 100));
  const barColor = bits < 40 ? "bg-red-500" : bits < 60 ? "bg-amber-500" : "bg-teal-600";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <ChipButton active={mode === "password"} onClick={() => setMode("password")}>Random password</ChipButton>
        <ChipButton active={mode === "passphrase"} onClick={() => setMode("passphrase")}>Passphrase</ChipButton>
      </div>

      {mode === "password" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Length: ${length} characters`} hint="16+ is a good default. Longer beats more symbols.">
            <input
              type="range"
              min={8}
              max={64}
              value={length}
              onChange={(e) => setLength(Number(e.target.value))}
              className="h-10 w-full"
              aria-label="Password length"
            />
          </Field>
          <div className="grid grid-cols-2 content-start gap-2 pt-6">
            <Checkbox label="Lowercase (a–z)" checked={lower} onChange={setLower} />
            <Checkbox label="Uppercase (A–Z)" checked={upper} onChange={setUpper} />
            <Checkbox label="Digits (0–9)" checked={digits} onChange={setDigits} />
            <Checkbox label="Symbols (!@#…)" checked={symbols} onChange={setSymbols} />
            <Checkbox label="Exclude ambiguous (l, 1, O, 0)" checked={noAmbiguous} onChange={setNoAmbiguous} />
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={`Words: ${wordCount}`} hint="5 words ≈ 50+ bits of entropy and easy to type.">
            <input
              type="range"
              min={3}
              max={8}
              value={wordCount}
              onChange={(e) => setWordCount(Number(e.target.value))}
              className="h-10 w-full"
              aria-label="Passphrase word count"
            />
          </Field>
          <Field label="Separator">
            <Select value={separator} onChange={(e) => setSeparator(e.target.value)}>
              <option value="-">Hyphen (-)</option>
              <option value="_">Underscore (_)</option>
              <option value=" ">Space</option>
              <option value=".">Dot (.)</option>
            </Select>
          </Field>
          <div className="grid content-start gap-2 pt-6">
            <Checkbox label="Capitalize each word" checked={capitalize} onChange={setCapitalize} />
            <Checkbox label="Append a number" checked={appendNumber} onChange={setAppendNumber} />
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 rounded-lg bg-white px-3 py-2.5 font-mono text-base break-all text-slate-900 shadow-sm">
            {secret || "— select at least one character type —"}
          </code>
          <PrimaryButton onClick={useSecret} disabled={!secret}>
            <Copy className="h-4 w-4" aria-hidden /> Copy
          </PrimaryButton>
          <GhostButton onClick={generate}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Generate
          </GhostButton>
        </div>
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={bits} aria-valuemin={0} aria-valuemax={128} aria-label="Password strength">
            <div className={`h-full ${barColor} transition-all`} style={{ width: `${Math.max(pct, bits > 0 ? 4 : 0)}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {bits} bits of entropy — {entropyLabel(bits)}. Generated with your device's secure random; never sent or stored anywhere.
          </p>
        </div>
      </div>

      <SuccessBox message={done} />

      {history.length > 0 ? (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-slate-600 uppercase">Copied this session (clears when you leave)</h3>
            <GhostButton type="button" onClick={() => setHistory([])}>Clear list</GhostButton>
          </div>
          <ul className="space-y-1">
            {history.map((h) => (
              <li key={h} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5">
                <code className="min-w-0 flex-1 truncate font-mono text-sm text-slate-700">{h}</code>
                <button
                  type="button"
                  className="text-sm font-medium text-teal-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                  onClick={async () => setDone((await copyText(h)) ? "Copied again." : "Copy was blocked.")}
                >
                  Copy
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
