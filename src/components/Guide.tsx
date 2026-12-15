import { BookOpen, Lightbulb, ShieldCheck } from "lucide-react";
import type { ToolGuide } from "../tools/types";

export function Guide({ guide }: { guide: ToolGuide }) {
  return (
    <section aria-label="How to use this tool" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-900">
        <BookOpen className="h-5 w-5 text-teal-700" aria-hidden />
        How to use
      </h2>
      <ol className="space-y-2">
        {guide.steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-sm text-slate-700">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white">
              {i + 1}
            </span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>

      {guide.tips.length > 0 ? (
        <div className="mt-5 rounded-xl bg-amber-50 px-4 py-3">
          <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-amber-900">
            <Lightbulb className="h-4 w-4" aria-hidden /> Tips
          </h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900/90">
            {guide.tips.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="mt-4 flex items-center gap-1.5 text-xs text-slate-500">
        <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden />
        Private by design: this tool runs entirely on your device. Files are never uploaded.
      </p>
    </section>
  );
}
