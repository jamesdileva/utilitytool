import { Star } from "lucide-react";
import type { ToolDef } from "../tools/types";
import { cn } from "./ui";

/** Full literal class strings so Tailwind's scanner always sees them. */
export const CATEGORY_STYLES: Record<string, { iconBox: string; chip: string }> = {
  PDF: { iconBox: "bg-red-50 text-red-600", chip: "bg-red-50 text-red-700" },
  Images: { iconBox: "bg-violet-50 text-violet-600", chip: "bg-violet-50 text-violet-700" },
  Generators: { iconBox: "bg-amber-50 text-amber-600", chip: "bg-amber-50 text-amber-700" },
  Developer: { iconBox: "bg-sky-50 text-sky-600", chip: "bg-sky-50 text-sky-700" },
  Text: { iconBox: "bg-emerald-50 text-emerald-600", chip: "bg-emerald-50 text-emerald-700" },
};

export function categoryStyle(category: string) {
  return CATEGORY_STYLES[category] ?? { iconBox: "bg-teal-50 text-teal-700", chip: "bg-teal-50 text-teal-700" };
}

interface ToolCardProps {
  tool: ToolDef;
  favorite: boolean;
  onToggleFavorite: (id: string) => void;
}

export function ToolCard({ tool, favorite, onToggleFavorite }: ToolCardProps) {
  const Icon = tool.icon;
  const style = categoryStyle(tool.category);
  return (
    <article className="group relative flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-600/50 hover:shadow-md motion-safe:hover:-translate-y-0.5">
      {/* Stretched link: whole card opens the tool, favourite button stays a sibling above it. */}
      <a
        href={`#/tool/${tool.id}`}
        aria-label={`Open ${tool.name}: ${tool.tagline}`}
        className="absolute inset-0 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
      >
        <span className="sr-only">Open {tool.name}</span>
      </a>
      <div className="mb-3 flex items-start justify-between">
        <span className={cn("inline-flex h-11 w-11 items-center justify-center rounded-xl", style.iconBox)}>
          <Icon className="h-6 w-6" aria-hidden />
        </span>
        <button
          type="button"
          aria-label={favorite ? `Remove ${tool.name} from favorites` : `Add ${tool.name} to favorites`}
          aria-pressed={favorite}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(tool.id);
          }}
          className={cn(
            "relative z-10 inline-flex h-8 w-8 items-center justify-center rounded-full transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600",
            favorite ? "text-amber-500" : "text-slate-300 hover:text-amber-500",
          )}
        >
          <Star className="h-5 w-5" fill={favorite ? "currentColor" : "none"} aria-hidden />
        </button>
      </div>
      <h3 className="text-base font-semibold text-slate-900 group-hover:text-teal-800">{tool.name}</h3>
      <p className="mt-1 flex-1 text-sm text-slate-600">{tool.tagline}</p>
      <div className="mt-4 flex items-center justify-between">
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", style.chip)}>{tool.category}</span>
        <span className="text-sm font-medium text-teal-700 group-hover:underline">Open →</span>
      </div>
    </article>
  );
}
