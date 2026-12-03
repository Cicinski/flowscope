import type { Actor, Artefact, Flow, Step } from "../model";
import { applyScenario } from "./scenario";

/*
 * Turns a flow into a Postman collection (format v2.1), so an architect can take a demo
 * from the diagram to real requests against a test environment.
 *
 * What becomes a request: every `request` step that is HTTP, i.e. it has an `http` artefact with a
 * request line ("POST /token HTTP/1.1"), or its arrow label starts with an HTTP method ("GET /orders").
 * Other protocols (Kerberos, LDAP), human actions and internal checks are listed as skipped.
 *
 * Hosts become collection variables, one per actor (`{{idp_base_url}}`), so the whole collection can be
 * pointed at a test environment by changing a few values. The expected status code (from the response
 * step that answers the request) becomes a test, and the response artefact becomes a saved example.
 */

/**
 * Collection variable that carries the whole flow (flowscope text, compressed like a share link).
 * A collection only holds HTTP requests; this lets flowscope restore everything else on import:
 * non-HTTP steps, internal checks, explanations, break-it scenarios. Postman keeps collection variables
 * when a collection is saved and exported again.
 */
export const SOURCE_VAR = "flowscope_source";

export const POSTMAN_SCHEMA = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
const METHOD_RE = new RegExp(`^(${METHODS.join("|")})\\s+([^\\s,;]+)`);
const ELLIPSIS = /…|\.\.\./;

export interface PmHeader {
  key: string;
  value: string;
}
export interface PmUrl {
  raw: string;
  host: string[];
  path: string[];
  query?: { key: string; value: string }[];
}
export interface PmBody {
  mode: "raw" | "urlencoded";
  raw?: string;
  urlencoded?: { key: string; value: string; type: "text" }[];
  options?: { raw: { language: "json" | "xml" | "text" } };
}
export interface PmRequest {
  method: string;
  header: PmHeader[];
  url: PmUrl;
  body?: PmBody;
  description?: string;
}
export interface PmResponse {
  name: string;
  originalRequest: PmRequest;
  status: string;
  code: number;
  header: PmHeader[];
  body: string;
  _postman_previewlanguage?: string;
}
export interface PmItem {
  name: string;
  request: PmRequest;
  response: PmResponse[];
  event?: { listen: "test"; script: { type: "text/javascript"; exec: string[] } }[];
  protocolProfileBehavior?: { followRedirects: boolean };
}
export interface PmFolder {
  name: string;
  description?: string;
  item: PmItem[];
}
export interface PmCollection {
  info: { _postman_id: string; name: string; description: string; schema: string };
  item: (PmItem | PmFolder)[];
  variable: { key: string; value: string; type: "string"; description?: string }[];
}

export interface Skipped {
  step: string;
  label: string;
  reason: string;
}
export interface PostmanResult {
  collection: PmCollection;
  requests: number;
  skipped: Skipped[];
}

// ---------- HTTP artefact parsing

interface ParsedHttp {
  method?: string;
  target?: string;
  status?: number;
  reason?: string;
  headers: PmHeader[];
  body: string;
}

const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/**
 * Parses an HTTP message as written in a flow. Tolerant of what people type: the headers end at the
 * blank line, or at the first line that is not a header (a body pasted straight after them);
 * an indented line continues the previous header (folded WWW-Authenticate values).
 */
function parseHttp(text: string): ParsedHttp {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const first = lines[0] ?? "";
  const out: ParsedHttp = { headers: [], body: "" };
  const req = first.match(/^([A-Z]+)\s+(\S+)(?:\s+HTTP\/[\d.]+)?\s*$/);
  const res = first.match(/^HTTP\/[\d.]+\s+(\d{3})\s*(.*)$/);
  if (req) [out.method, out.target] = [req[1], req[2]];
  else if (res) [out.status, out.reason] = [Number(res[1]), res[2].trim()];
  let i = 1;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      break;
    }
    const last = out.headers[out.headers.length - 1];
    if (/^[ \t]/.test(line) && last) {
      last.value = `${last.value} ${line.trim()}`;
      continue;
    }
    const c = line.indexOf(":");
    const key = c > 0 ? line.slice(0, c).trim() : "";
    if (!TOKEN.test(key)) break; // not a header: the body starts here
    out.headers.push({ key, value: line.slice(c + 1).trim() });
  }
  out.body = lines.slice(i).join("\n");
  return out;
}

/** Header values must be Latin-1: flows shorten long tokens with "…", which would make the request fail. */
function headerSafe(h: PmHeader): { h: PmHeader; changed: boolean } {
  const value = h.value.replace(/…/g, "...").replace(/[^\x20-\x7e\xa0-\xff\t]/g, "?");
  return { h: { key: h.key, value }, changed: value !== h.value };
}

const header = (h: PmHeader[], name: string) => h.find((x) => x.key.toLowerCase() === name.toLowerCase())?.value;

const firstArtefact = (s: Step | undefined, kind: Artefact["kind"]) => s?.artefacts?.find((a) => a.kind === kind);

// ---------- names and variables

/** Variable name for an actor's base URL: `idp_base_url`. */
export function baseVar(actorId: string): string {
  return `${actorId.replace(/[^\w]/g, "_")}_base_url`;
}

function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Removes the tiny markup (`code`, **bold**, [[term]]) for places that show plain text. */
function plain(s: string): string {
  return s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b ?? a);
}

/** Postman descriptions are Markdown: keep `code` and **bold**, turn [[term]] into text. */
const md = plain;

// ---------- request building

interface Target {
  origin?: string; // https://idp.example.com
  path: string; // /token
  query: { key: string; value: string }[];
  incomplete: boolean; // the example was shortened with … in the flow
}

function splitTarget(raw: string): Target {
  let origin: string | undefined;
  let rest = raw;
  const abs = raw.match(/^(https?:\/\/[^/?#\s]+)(.*)$/i);
  if (abs) [origin, rest] = [abs[1], abs[2] || "/"];
  const q = rest.indexOf("?");
  const path = (q >= 0 ? rest.slice(0, q) : rest) || "/";
  const qs = q >= 0 ? rest.slice(q + 1) : "";
  const incomplete = ELLIPSIS.test(raw);
  const query = incomplete
    ? []
    : qs
        .split("&")
        .filter(Boolean)
        .map((kv) => {
          const i = kv.indexOf("=");
          return i < 0 ? { key: kv, value: "" } : { key: kv.slice(0, i), value: kv.slice(i + 1) };
        });
  return { origin, path: ELLIPSIS.test(path) ? path.replace(/[…]|\.\.\./g, "") : path, query, incomplete };
}

function buildUrl(variable: string, t: Target): PmUrl {
  const qs = t.query.map((p) => (p.value === "" ? p.key : `${p.key}=${p.value}`)).join("&");
  return {
    raw: `{{${variable}}}${t.path}${qs ? `?${qs}` : ""}`,
    host: [`{{${variable}}}`],
    path: t.path.split("/").filter(Boolean),
    ...(t.query.length ? { query: t.query } : {}),
  };
}

function buildBody(headers: PmHeader[], body: string): PmBody | undefined {
  if (!body.trim()) return undefined;
  const ct = (header(headers, "content-type") ?? "").toLowerCase();
  if (ct.includes("application/x-www-form-urlencoded") && !ELLIPSIS.test(body)) {
    return {
      mode: "urlencoded",
      urlencoded: body
        .trim()
        .split("&")
        .map((kv) => {
          const i = kv.indexOf("=");
          const [k, v] = i < 0 ? [kv, ""] : [kv.slice(0, i), kv.slice(i + 1)];
          return { key: decodeURIComponent(k.replace(/\+/g, " ")), value: decodeURIComponent(v.replace(/\+/g, " ")), type: "text" as const };
        }),
    };
  }
  const language = ct.includes("json") ? "json" : ct.includes("xml") ? "xml" : "text";
  return { mode: "raw", raw: body, options: { raw: { language } } };
}

/** The response step that answers `req` (first response/redirect from its target back to its sender). */
function answerOf(steps: Step[], i: number): Step | undefined {
  const req = steps[i];
  for (let j = i + 1; j < steps.length; j++) {
    const s = steps[j];
    if ((s.kind === "response" || s.kind === "redirect") && s.from === req.to && s.to === req.from) return s;
    if (s.kind === "request" && s.from === req.from) return undefined; // the sender moved on
  }
  return undefined;
}

/** The redirect that sent the browser here, if its Location matches the path (gives the full URL). */
function locationBefore(steps: Step[], i: number, path: string): string | undefined {
  const req = steps[i];
  for (let j = i - 1; j >= 0 && j >= i - 3; j--) {
    const s = steps[j];
    if (s.kind !== "redirect" || s.to !== req.from) continue;
    const url = firstArtefact(s, "url")?.value ?? (firstArtefact(s, "http") && header(parseHttp(firstArtefact(s, "http")!.value).headers, "location"));
    if (url && splitTarget(url).path === path) return url;
  }
  return undefined;
}

function describe(step: Step, actors: Actor[], answer: Step | undefined, note: string[]): string {
  const name = (id: string) => actors.find((a) => a.id === id)?.label ?? id;
  const out = [`**${name(step.from)} → ${name(step.to)}**: ${md(step.explain.new)}`, "", md(step.explain.engineer)];
  if (step.explain.security) out.push("", `**Security:** ${md(step.explain.security)}`);
  if (answer?.checks?.length || step.checks?.length) {
    out.push("", `**What ${name(step.to)} must check:**`);
    for (const c of [...(step.checks ?? []), ...(answer?.checks ?? [])]) out.push(`- ${md(c)}`);
  }
  if (note.length) out.push("", ...note.map((n) => `> ${n}`));
  if (step.refs?.length) out.push("", ...step.refs.map((r) => `- [${r.label}](${r.url})`));
  return out.join("\n");
}

interface Ctx {
  flow: Flow;
  actors: Actor[];
  hosts: Map<string, string>; // actor id → origin
  skipped: Skipped[];
}

function stepToItem(ctx: Ctx, steps: Step[], i: number, n: number): PmItem | undefined {
  const step = steps[i];
  const skip = (reason: string) => (ctx.skipped.push({ step: step.id, label: step.label, reason }), undefined);
  if (step.kind !== "request") return undefined; // responses, redirects, human actions, internal checks
  if (step.from === step.to) return undefined;

  const art = firstArtefact(step, "http");
  const parsed = art ? parseHttp(art.value) : undefined;
  let method = parsed?.method;
  let rawTarget = parsed?.target;
  if (!method) {
    const m = step.label.match(METHOD_RE);
    if (!m) return skip("not an HTTP request (no request line, and the arrow label does not start with an HTTP method)");
    [method, rawTarget] = [m[1], m[2]];
  }
  if (!METHODS.includes(method as (typeof METHODS)[number])) return skip(`unsupported HTTP method ${method}`);

  const note: string[] = [];
  let target = splitTarget(rawTarget!);
  // Only an arrow label ("GET /callback?code&state", "GET /authorize?…"): if a redirect just sent the
  // browser here, its Location header has the full URL with real example values.
  if (!parsed) {
    const loc = locationBefore(steps, i, target.path);
    if (loc) target = splitTarget(loc);
  }
  if (target.incomplete) note.push("The flow shortened this example with …: fill in the missing parameters before sending.");

  const safe = (parsed?.headers ?? []).filter((h) => !/^(host|content-length)$/i.test(h.key)).map(headerSafe);
  const headers = safe.map((x) => x.h);
  const shortened = safe.filter((x) => x.changed).map((x) => `\`${x.h.key}\``);
  if (shortened.length) note.push(`The flow shortened ${shortened.join(", ")} with …: put a real value in before sending.`);
  const host = parsed && header(parsed.headers, "host");
  const origin = target.origin ?? (host ? `https://${host}` : undefined);
  const known = ctx.hosts.get(step.to);
  if (origin && !known) ctx.hosts.set(step.to, origin);
  else if (origin && known && origin !== known) note.push(`This request goes to ${origin}, not the usual address of this actor (${known}); adjust if needed.`);
  const variable = baseVar(step.to);

  const request: PmRequest = { method, header: headers, url: buildUrl(variable, { ...target, origin: undefined }) };
  const body = parsed ? buildBody(parsed.headers, parsed.body) : undefined;
  if (body) request.body = body;

  const answer = answerOf(steps, i);
  request.description = describe(step, ctx.actors, answer, note);

  // Expected status: the answer's http artefact, else a leading status code in its arrow label ("302 → …").
  const resArt = firstArtefact(answer, "http");
  const res = resArt ? parseHttp(resArt.value) : undefined;
  const code = res?.status ?? (answer ? Number(answer.label.match(/^(\d{3})\b/)?.[1]) || undefined : undefined);

  const item: PmItem = { name: `${String(n).padStart(2, "0")} ${plain(step.title)}`, request, response: [] };
  if (code) {
    item.event = [
      {
        listen: "test",
        script: {
          type: "text/javascript",
          exec: [`// Expected by the flow: ${plain(answer!.title)}`, `pm.test("status is ${code}", () => pm.response.to.have.status(${code}));`],
        },
      },
    ];
    if (code >= 300 && code < 400) item.protocolProfileBehavior = { followRedirects: false };
    const bodyArt = res?.body ? undefined : answer?.artefacts?.find((a) => a.kind === "json" || a.kind === "xml");
    item.response.push({
      name: plain(answer!.title),
      originalRequest: { method: request.method, header: request.header, url: request.url, ...(request.body ? { body: request.body } : {}) },
      status: res?.reason || STATUS_TEXT[code] || "",
      code,
      header: (res?.headers ?? []).map((h) => headerSafe(h).h),
      body: res?.body || bodyArt?.value || "",
      ...(bodyArt ? { _postman_previewlanguage: bodyArt.kind } : {}),
    });
  }
  return item;
}

const STATUS_TEXT: Record<number, string> = {
  200: "OK",
  201: "Created",
  204: "No Content",
  302: "Found",
  303: "See Other",
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
};

function itemsFor(ctx: Ctx, steps: Step[], only?: (s: Step) => boolean): PmItem[] {
  const out: PmItem[] = [];
  steps.forEach((s, i) => {
    if (only && !only(s)) return;
    const item = stepToItem(ctx, steps, i, out.length + 1);
    if (item) out.push(item);
  });
  return out;
}

/** `source`: the flow's text compressed with encodeShare, embedded so flowscope can import it back exactly. */
export function toPostman(flow: Flow, opts: { source?: string } = {}): PostmanResult {
  const ctx: Ctx = { flow, actors: flow.actors, hosts: new Map(), skipped: [] };
  const main = itemsFor(ctx, flow.steps);

  // Each break scenario with HTTP attack steps becomes a folder with just those requests.
  const folders: PmFolder[] = [];
  for (const b of flow.breaks ?? []) {
    let eff;
    try {
      eff = applyScenario(flow, b.id);
    } catch {
      continue; // a scenario that cannot be applied is skipped in the builder preview too
    }
    const before = ctx.skipped.length;
    const items = itemsFor({ ...ctx, actors: eff.actors }, eff.steps, (s) => !!s.attack);
    ctx.skipped.splice(before); // attack steps that are not HTTP are expected; don't report them twice
    if (!items.length) continue;
    folders.push({
      name: `Break it: ${plain(b.title)}`,
      description: [`**What is switched off:** ${md(b.change)}`, "", `**Outcome:** ${md(b.outcome)}`, "", `**Fix:** ${md(b.fix)}`, "", "Run these only against a test environment you own."].join("\n"),
      item: items,
    });
  }

  const used = new Set<string>();
  const collect = (items: PmItem[]) => items.forEach((it) => used.add(it.request.url.host[0].slice(2, -2)));
  collect(main);
  folders.forEach((f) => collect(f.item));
  const allActors = [...flow.actors, ...(flow.breaks ?? []).flatMap((b) => b.extraActors ?? [])];
  const variable = allActors
    .filter((a, i) => used.has(baseVar(a.id)) && allActors.findIndex((x) => x.id === a.id) === i)
    .map((a) => ({
      key: baseVar(a.id),
      value: ctx.hosts.get(a.id) ?? `https://${a.id}.example.com`,
      type: "string" as const,
      description: `${a.label}${a.role ? ` (${a.role})` : ""}`,
    }));

  const description = [
    md(flow.summary),
    "",
    md(flow.whereYouSeeIt),
    "",
    "Generated by flowscope (https://flowscope.cicinski.dev) from the flow builder. The values are the flow's examples:",
    "point the `*_base_url` collection variables at a test environment and replace example codes, tokens and credentials with your own.",
    ...(ctx.skipped.length ? ["", "Steps left out (not HTTP):", ...ctx.skipped.map((s) => `- ${plain(s.label)}`)] : []),
  ].join("\n");

  if (opts.source)
    variable.push({
      key: SOURCE_VAR,
      value: opts.source,
      type: "string",
      description: "The complete flowscope flow, compressed: lets flowscope import this collection back exactly (steps that are not HTTP, explanations, break-it scenarios). Not used by any request; safe to delete.",
    });

  return {
    collection: {
      info: { _postman_id: uuid(), name: plain(flow.title) || "flowscope flow", description, schema: POSTMAN_SCHEMA },
      item: folders.length ? [{ name: "Flow", item: main }, ...folders] : main,
      variable,
    },
    requests: main.length + folders.reduce((n, f) => n + f.item.length, 0),
    skipped: ctx.skipped,
  };
}
