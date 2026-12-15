import type { ComponentType } from "react";
import type { LucideIcon } from "lucide-react";

export interface ToolGuide {
  steps: string[];
  tips: string[];
}

export interface ToolDef {
  id: string;
  name: string;
  tagline: string;
  category: string;
  icon: LucideIcon;
  /** Search synonyms — what users actually type ("join pdf", "shrink image"). */
  keywords: string[];
  guide: ToolGuide;
  /** Lazy loader so heavy libraries (pdf-lib, qrcode) only download when the tool opens. */
  load: () => Promise<{ default: ComponentType }>;
}
