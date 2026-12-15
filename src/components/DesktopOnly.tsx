import { MonitorSmartphone } from "lucide-react";
import type { ReactNode } from "react";
import { isDesktopApp } from "../lib/download";
import { Card } from "./ui";

/**
 * File Tools need the Windows desktop shell (filesystem/registry access).
 * In a plain browser they show this notice instead of failing obscurely.
 */
export function DesktopOnly({ children }: { children: ReactNode }) {
  if (isDesktopApp()) return <>{children}</>;
  return (
    <Card>
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <MonitorSmartphone className="h-10 w-10 text-teal-700" aria-hidden />
        <h2 className="text-lg font-semibold text-slate-900">Desktop app only</h2>
        <p className="max-w-md text-sm text-slate-600">
          This tool needs direct access to your Windows files and settings, so it runs in the
          Utility Hub desktop app — not in a browser tab (browsers can't safely offer that access).
          Open the downloaded <span className="font-medium">utility-hub.exe</span> and you'll find it on the dashboard under <span className="font-medium">Files</span>.
        </p>
      </div>
    </Card>
  );
}
