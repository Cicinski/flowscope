import type { Flow } from "../model";
import { parseFlow, serializeFlow } from "../lib/dsl";
import { toPostman } from "../lib/postman";
import { embeddedSource, fromPostman, isPostmanCollection, requestSignature, type ImportReport } from "../lib/postman-import";
import { decodeShare } from "../lib/share";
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

export interface ImportResult {
  text: string;
  postman?: ImportReport;
  /**
   * For a collection flowscope exported: "exact" when the embedded flow was restored, or "changed"
   * when the requests were edited in Postman since, so the draft was rebuilt from them and `original`
   * holds the embedded flow to restore instead.
   */
  restored?: "exact" | "changed";
  original?: string;
}

function fromJson(raw: string): { json: unknown; postman: boolean } {
  const t = raw.trim();
  if (!t.startsWith("{")) return { json: undefined, postman: false };
  const json = JSON.parse(t) as unknown;
  return { json, postman: isPostmanCollection(json) };
}

/** Synchronous import: the text format, a flow as JSON, or a Postman collection (rebuilt from its requests). */
export function importAny(raw: string): ImportResult {
  const { json, postman } = fromJson(raw);
  if (json === undefined) return { text: raw };
  if (postman) {
    const { flow, report } = fromPostman(json);
    return { text: serializeFlow(flow), postman: report };
  }
  const f = json as Flow;
  if (!f || !Array.isArray(f.actors) || !Array.isArray(f.steps)) throw new Error("this JSON is neither a flowscope flow nor a Postman collection");
  return { text: serializeFlow(f) };
}

/**
 * Like importAny, and for a collection flowscope exported, restores the flow embedded in it: a collection
 * alone cannot carry steps that are not HTTP, internal checks, explanations or break-it scenarios.
 */
export async function importFull(raw: string): Promise<ImportResult> {
  const base = importAny(raw);
  if (!base.postman) return base;
  const { json } = fromJson(raw);
  const src = embeddedSource(json);
  if (!src) return base;
  let original: string;
  try {
    original = await decodeShare(src);
  } catch {
    return { ...base, postman: { ...base.postman, notes: ["The flowscope flow embedded in this collection could not be read, so it was rebuilt from the requests.", ...base.postman.notes] } };
  }
  const { flow } = parseFlow(original);
  const unchanged = requestSignature(toPostman(previewable(flow)).collection) === requestSignature(json);
  return unchanged ? { ...base, text: original, restored: "exact" } : { ...base, restored: "changed", original };
}

export function importText(raw: string): string {
  return importAny(raw).text;
}
