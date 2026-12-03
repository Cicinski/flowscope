import type { Flow } from "../model";
import { parseFlow, serializeFlow } from "../lib/dsl";
import { applyScenario } from "../lib/scenario";

/** Long share links get cut off by some chat tools and email clients. */
export const LONG_LINK = 8000;

/** Breaks that cannot be applied (e.g. insert after a missing step) are left out of the preview. */
export function previewable(flow: Flow): Flow {
  const breaks = (flow.breaks ?? []).filter((b) => {
    try {
      applyScenario(flow, b.id);
      return true;
    } catch {
      return false;
    }
  });
  return { ...flow, breaks };
}

export function draftTitle(text: string): string {
  return parseFlow(text).flow.title || "Untitled flow";
}

export function download(name: string, text: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Accepts the text format, or a flow as JSON (converted to the text format). */
export function importText(raw: string): string {
  const t = raw.trim();
  if (!t.startsWith("{")) return raw;
  const f = JSON.parse(t) as Flow;
  if (!f || !Array.isArray(f.actors) || !Array.isArray(f.steps)) throw new Error("this JSON is not a flowscope flow (no actors or steps)");
  return serializeFlow(f);
}

