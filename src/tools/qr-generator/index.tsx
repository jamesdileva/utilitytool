import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download } from "lucide-react";
import { ChipButton, ErrorBox, Field, GhostButton, PrimaryButton, Select, TextInput } from "../../components/ui";
import { saveBlob, saveText } from "../../lib/download";
import { stamp } from "../../lib/files";

type Kind = "text" | "wifi";

function wifiPayload(ssid: string, password: string, encryption: string): string {
  const esc = (s: string) => s.replace(/([\\;,:"'])/g, "\\$1");
  return `WIFI:T:${encryption};S:${esc(ssid)};P:${esc(password)};;`;
}

export default function QrGenerator() {
  const [kind, setKind] = useState<Kind>("text");
  const [text, setText] = useState("https://example.com");
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [encryption, setEncryption] = useState("WPA");
  const [size, setSize] = useState(1024);
  const [fg, setFg] = useState("#111827");
  const [bg, setBg] = useState("#ffffff");
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const payload = kind === "wifi" ? wifiPayload(ssid, password, encryption) : text.trim();

  useEffect(() => {
    let cancelled = false;
    if (!payload) {
      setPreview(null);
      return;
    }
    QRCode.toDataURL(payload, { width: 512, margin: 2, color: { dark: fg, light: bg } })
      .then((url) => {
        if (!cancelled) {
          setPreview(url);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreview(null);
          setError("That content is too long to encode as a QR code. Shorten it (a short link works best).");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [payload, fg, bg]);

  const downloadPng = async () => {
    try {
      const url = await QRCode.toDataURL(payload, { width: size, margin: 2, color: { dark: fg, light: bg } });
      const blob = await (await fetch(url)).blob();
      await saveBlob(blob, `qr-${stamp()}.png`);
    } catch {
      setError("Couldn't render that QR code. Shorten the content and try again.");
    }
  };

  const downloadSvg = async () => {
    try {
      const svg = await QRCode.toString(payload, { type: "svg", margin: 2, color: { dark: fg, light: bg } });
      await saveText(svg, `qr-${stamp()}.svg`, "image/svg+xml;charset=utf-8");
    } catch {
      setError("Couldn't render that QR code. Shorten the content and try again.");
    }
  };

  const canDownload = payload.length > 0 && !error;

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <div className="flex gap-2">
          <ChipButton active={kind === "text"} onClick={() => setKind("text")}>Link / text</ChipButton>
          <ChipButton active={kind === "wifi"} onClick={() => setKind("wifi")}>Wi-Fi network</ChipButton>
        </div>

        {kind === "text" ? (
          <Field label="Content" hint={`A link, text, email, or phone number — ${text.length} characters. Shorter scans more reliably.`}>
            <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder="https://your-link.com" />
          </Field>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Network name (SSID)">
              <TextInput value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder="HomeWiFi" />
            </Field>
            <Field label="Password">
              <TextInput value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </Field>
            <Field label="Security type">
              <Select value={encryption} onChange={(e) => setEncryption(e.target.value)}>
                <option value="WPA">WPA/WPA2</option>
                <option value="WEP">WEP</option>
                <option value="nopass">No password (open)</option>
              </Select>
            </Field>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Download size">
            <Select value={size} onChange={(e) => setSize(Number(e.target.value))}>
              <option value={512}>512 px (chat/email)</option>
              <option value={1024}>1024 px (documents)</option>
              <option value={2048}>2048 px (large print)</option>
            </Select>
          </Field>
          <Field label="Code colour">
            <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} className="h-10 w-full cursor-pointer rounded-lg border border-slate-300 bg-white" aria-label="QR code colour" />
          </Field>
          <Field label="Background">
            <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="h-10 w-full cursor-pointer rounded-lg border border-slate-300 bg-white" aria-label="QR background colour" />
          </Field>
        </div>

        <ErrorBox message={error} />

        <div className="flex flex-wrap gap-2">
          <PrimaryButton onClick={downloadPng} disabled={!canDownload}>
            <Download className="h-4 w-4" aria-hidden /> Download PNG
          </PrimaryButton>
          <GhostButton onClick={downloadSvg} disabled={!canDownload}>
            <Download className="h-4 w-4" aria-hidden /> Download SVG
          </GhostButton>
        </div>
      </div>

      <div className="flex flex-col items-center gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          {preview ? (
            <img src={preview} alt="QR code preview" className="h-64 w-64" />
          ) : (
            <div className="flex h-64 w-64 items-center justify-center rounded-lg bg-slate-50 text-center text-sm text-slate-400">
              {payload ? "Encoding…" : "Type something to\npreview your QR code"}
            </div>
          )}
        </div>
        <p className="text-center text-xs text-slate-500">Test-scan it with your phone camera before printing.</p>
      </div>
    </div>
  );
}
