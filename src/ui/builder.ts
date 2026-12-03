import type { Flow } from "../model";
import { parseFlow, serializeFlow } from "../lib/dsl";
import { fromPostman, isPostmanCollection, type ImportReport } from "../lib/postman-import";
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

/** Accepts the text format, a flow as JSON, or a Postman collection (all converted to the text format). */
export function importAny(raw: string): { text: string; postman?: ImportReport } {
  const t = raw.trim();
  if (!t.startsWith("{")) return { text: raw };
  const j = JSON.parse(t) as unknown;
  if (isPostmanCollection(j)) {
    const { flow, report } = fromPostman(j);
    return { text: serializeFlow(flow), postman: report };
  }
  const f = j as Flow;
  if (!f || !Array.isArray(f.actors) || !Array.isArray(f.steps)) throw new Error("this JSON is neither a flowscope flow nor a Postman collection");
  return { text: serializeFlow(f) };
}

export function importText(raw: string): string {
  return importAny(raw).text;
}
