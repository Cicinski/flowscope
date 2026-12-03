import type { Actor, ActorKind, Artefact, Flow, Step } from "../model";
import { slug } from "./dsl";
import { MAX_LABEL, MAX_ROLE } from "./validate";

/*
 * Postman collection (v2.0 / v2.1) → flow. The reverse of postman.ts, for seeing an existing API
 * collection as a sequence diagram.
 *
 *   sender ──request──▶ host actor      one actor per host ({{baseUrl}} variable or hostname)
 *   sender ◀─response── host actor      from the first saved example, or the status a test expects
 *
 * Postman auth (bearer, basic, API key, OAuth 2.0), inherited from folders and the collection, is shown
 * as the header it produces. pm.test names become the checks on the response; variables a script saves
 * and later requests use are pointed out, so the hand-over of tokens between requests is visible.
 * JWTs in requests and responses get their own artefact, which the player decodes.
 *
 * Everything read here is untrusted input: it only ever becomes flow text, which the player escapes.
 */

export const MAX_IMPORTED_REQUESTS = 60;
const MAX_BODY = 3000;

// ---------- the parts of the Postman format we read (everything optional: real files vary)

interface KV {
  key?: string;
  value?: unknown;
  disabled?: boolean;
  type?: string;
  src?: unknown;
  description?: unknown;
}
interface PmAuth {
  type?: string;
  [k: string]: unknown;
}
interface PmUrlObj {
  raw?: string;
  protocol?: string;
  host?: string[] | string;
  port?: string;
  path?: (string | { value?: string })[] | string;
  query?: KV[];
}
interface PmReq {
  method?: string;
  header?: KV[] | string;
  url?: string | PmUrlObj;
  body?: { mode?: string; raw?: string; urlencoded?: KV[]; formdata?: KV[]; graphql?: { query?: string; variables?: string }; file?: { src?: string } };
  auth?: PmAuth;
  description?: unknown;
}
interface PmRes {
  name?: string;
  code?: number;
  status?: string;
  header?: KV[] | string;
  body?: string;
}
interface PmEvent {
  listen?: string;
  script?: { exec?: string[] | string };
}
interface PmNode {
  name?: string;
  description?: unknown;
  item?: PmNode[];
  request?: PmReq | string;
  response?: PmRes[];
  event?: PmEvent[];
  auth?: PmAuth;
}
interface PmFile extends PmNode {
  info?: { name?: string; description?: unknown; schema?: string };
  variable?: KV[];
}

export interface ImportReport {
  requests: number;
  actors: number;
  /** Things the reader should know: truncation, skipped folders, unsupported parts. */
  notes: string[];
}

/** The flow flowscope embedded when it exported this collection (compressed text), if any. */
export function embeddedSource(file: unknown): string | undefined {
  if (!isPostmanCollection(file)) return undefined;
  const v = (file.variable ?? []).find((x) => x && str(x.key) === "flowscope_source");
  const value = str(v?.value);
  return /^[A-Za-z0-9_-]{8,}$/.test(value) ? value : undefined;
}

/**
 * What the requests of a collection say, in a form that survives Postman re-saving the file
 * (it adds `type` fields, rebuilds URL objects, and so on). Used to tell whether the requests were
 * edited in Postman after flowscope exported them. Base-URL variables are not part of it: pointing the
 * collection at a test environment is expected and is not an edit.
 */
export function requestSignature(file: unknown): string {
  if (!isPostmanCollection(file)) return "";
  const out: string[] = [];
  const visit = (nodes: PmNode[]) => {
    for (const n of nodes ?? []) {
      if (!n || typeof n !== "object") continue;
      if (Array.isArray(n.item)) {
        visit(n.item);
        continue;
      }
      if (!n.request) continue;
      const r: PmReq = typeof n.request === "string" ? { method: "GET", url: n.request } : n.request;
      const b = r.body;
      const body = !b?.mode ? "" : b.mode === "urlencoded" ? kvList(b.urlencoded).map((x) => `${x.key}=${x.value}`).join("&") : b.mode === "raw" ? str(b.raw) : JSON.stringify(b);
      out.push([str(r.method).toUpperCase() || "GET", urlString(r.url), kvList(r.header).map((h) => `${h.key}:${h.value}`).join("\n"), body].join("\u0000"));
    }
  };
  visit(file.item ?? []);
  return out.join("\u0001");
}

export function isPostmanCollection(v: unknown): v is PmFile {
  const o = v as PmFile;
  return !!o && typeof o === "object" && !!o.info && Array.isArray(o.item) && (typeof o.info.schema !== "string" || o.info.schema.includes("collection"));
}

// ---------- small helpers

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "");
const desc = (v: unknown): string => (typeof v === "string" ? v : str((v as { content?: unknown })?.content));

/** One line of plain text from Postman Markdown, for explanations. */
function plainText(md: string, max = 600): string {
  const t = md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/\[\[|\]\]/g, "") // flowscope's glossary markup must not be injected by a file
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Actor names and roles go into `actor id: Name [kind] Role`: keep the characters that line uses out of them. */
const clean = (s: string) => s.replace(/[[\]:]/g, "").replace(/\s+/g, " ").trim();

function cut(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function kvList(v: KV[] | string | undefined): { key: string; value: string }[] {
  if (typeof v === "string") {
    return v
      .split("\n")
      .map((l) => l.match(/^([^:]+):\s*(.*)$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => ({ key: m[1].trim(), value: m[2].trim() }));
  }
  return (v ?? []).filter((h) => h && !h.disabled && str(h.key)).map((h) => ({ key: str(h.key), value: str(h.value) }));
}

function scriptOf(node: PmNode, listen: string): string {
  return (node.event ?? [])
    .filter((e) => e?.listen === listen)
    .map((e) => (Array.isArray(e.script?.exec) ? e.script!.exec.join("\n") : str(e.script?.exec)))
    .join("\n");
}

const JWT = /eyJ[\w-]{4,}\.eyJ[\w-]{4,}\.[\w-]*/g;

// ---------- URL and host

interface UrlParts {
  hostKey: string; // what identifies the actor: a variable name or a hostname
  hostVar?: string; // {{var}} the URL starts with
  hostname?: string;
  pathQuery: string; // /path?query
}

function urlString(u: PmReq["url"]): string {
  if (typeof u === "string") return u;
  if (!u) return "";
  if (u.raw) return u.raw;
  const host = Array.isArray(u.host) ? u.host.join(".") : str(u.host);
  const path = Array.isArray(u.path) ? u.path.map((p) => (typeof p === "string" ? p : str(p?.value))).join("/") : str(u.path);
  const q = (u.query ?? []).filter((x) => !x.disabled).map((x) => `${str(x.key)}=${str(x.value)}`).join("&");
  return `${u.protocol ? `${u.protocol}://` : ""}${host}${u.port ? `:${u.port}` : ""}/${path}${q ? `?${q}` : ""}`;
}

function splitUrl(raw: string, vars: Map<string, string>): UrlParts {
  const r = raw.trim();
  const v = r.match(/^\{\{([^}]+)\}\}(.*)$/);
  if (v) {
    const value = vars.get(v[1]) ?? "";
    const host = value.match(/^(?:https?:\/\/)?([^/:?#]+)/i)?.[1];
    return { hostKey: `var:${v[1]}`, hostVar: v[1], hostname: host, pathQuery: v[2].startsWith("/") ? v[2] : `/${v[2]}` };
  }
  const m = r.match(/^(?:([a-z][\w+.-]*):\/\/)?([^/?#]+)(.*)$/i);
  const host = (m?.[2] ?? "").replace(/:\d+$/, "") || "server";
  const rest = m?.[3] ?? "";
  return { hostKey: `host:${host.toLowerCase()}`, hostname: host, pathQuery: rest.startsWith("/") ? rest : `/${rest}` };
}

// ---------- actors

const IDP_HINT = /oauth|oidc|openid|token|authori[sz]e|auth\b|auth[._-]|\bsso\b|saml|login|idp|keycloak|okta|auth0|entra|microsoftonline|cognito|identity|\bsts\b|realms/i;

function actorFromHost(p: UrlParts, varDescription: string | undefined, paths: string[], taken: Set<string>): Actor {
  // A collection exported by flowscope describes each base-URL variable as "Name (Role)".
  const named = varDescription?.match(/^(.+?)(?: \((.+)\))?$/);
  // {{authUrl}} → "auth"; {{baseUrl}} says nothing, so use the host it points to (orders.example.com → "orders").
  const fromVar = p.hostVar?.replace(/[_-]?(base[_-]?url|url|host|base)$/i, "") ?? "";
  const fromHost = (p.hostname ?? "").split(".").find((x) => x && !/^(www|api\d*|v\d+)$/i.test(x)) ?? "";
  const base = (/[a-z0-9]/i.test(fromVar) ? fromVar : "") || fromHost || p.hostVar || "server";
  let id = /[a-z0-9]/i.test(base) ? slug(base).replace(/-/g, "_").slice(0, 24) : "server";
  for (let i = 2; taken.has(id); i++) id = `${id.replace(/_\d+$/, "")}_${i}`;
  taken.add(id);
  const kind: ActorKind = IDP_HINT.test([p.hostVar, p.hostname, varDescription, ...paths].join(" ")) ? "idp" : "api";
  const label = cut(clean(named?.[1] || p.hostname || p.hostVar || id), MAX_LABEL) || id;
  const role = named?.[2] ? cut(clean(named[2]), MAX_ROLE) : p.hostname && label !== p.hostname ? cut(clean(p.hostname), MAX_ROLE) : kind === "idp" ? "Identity provider" : "API";
  return { id, label, kind, role };
}

// ---------- auth → header

function authParams(a: PmAuth): Map<string, string> {
  const list = a[a.type ?? ""];
  const out = new Map<string, string>();
  if (Array.isArray(list)) for (const kv of list as KV[]) out.set(str(kv.key), str(kv.value));
  else if (list && typeof list === "object") for (const [k, v] of Object.entries(list)) out.set(k, str(v));
  return out;
}

function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** The header (or query parameter) Postman adds for this auth, and a sentence about it. */
function authEffect(a: PmAuth | undefined): { header?: [string, string]; query?: [string, string]; note?: string } {
  if (!a?.type || a.type === "noauth") return {};
  const p = authParams(a);
  switch (a.type) {
    case "bearer":
      return { header: ["Authorization", `Bearer ${p.get("token") || "{{token}}"}`], note: "Postman adds a bearer token (`Authorization: Bearer …`)." };
    case "basic": {
      const user = p.get("username") ?? "";
      const pass = p.get("password") ?? "";
      const literal = !/\{\{/.test(user + pass);
      return {
        header: ["Authorization", `Basic ${literal ? b64(`${user}:${pass}`) : `base64(${user}:${pass})`}`],
        note: "HTTP Basic authentication: the username and password, base64-encoded (not encrypted).",
      };
    }
    case "apikey": {
      const key = p.get("key") || "X-API-Key";
      const value = p.get("value") || "{{api_key}}";
      return p.get("in") === "query"
        ? { query: [key, value], note: `An API key in the query string (\`${key}\`): it ends up in logs and browser history.` }
        : { header: [key, value], note: `An API key in the \`${key}\` header.` };
    }
    case "oauth2": {
      const token = p.get("accessToken");
      const prefix = p.get("headerPrefix") || "Bearer";
      return {
        header: ["Authorization", `${prefix} ${token || "<access token Postman obtained>"}`],
        note: `Postman obtains an OAuth 2.0 access token${p.get("grant_type") ? ` (${p.get("grant_type")} grant)` : ""} and sends it as a bearer token.`,
      };
    }
    default:
      return { note: `Postman authenticates with \`${a.type}\` (shown in Postman, not as a header here).` };
  }
}

// ---------- messages

function bodyText(b: PmReq["body"]): { text: string; type?: string } {
  if (!b?.mode) return { text: "" };
  switch (b.mode) {
    case "raw":
      return { text: str(b.raw) };
    case "urlencoded":
      return {
        text: kvList(b.urlencoded)
          .map((x) => `${encodeURIComponent(x.key)}=${x.value.includes("{{") ? x.value : encodeURIComponent(x.value)}`)
          .join("&"),
        type: "application/x-www-form-urlencoded",
      };
    case "formdata":
      return {
        text: (b.formdata ?? [])
          .filter((x) => x && !x.disabled)
          .map((x) => `${str(x.key)}=${x.type === "file" ? `<file ${str(x.src)}>` : str(x.value)}`)
          .join("\n"),
        type: "multipart/form-data",
      };
    case "graphql":
      return { text: JSON.stringify({ query: str(b.graphql?.query), variables: safeJson(str(b.graphql?.variables)) }, null, 2), type: "application/json" };
    case "file":
      return { text: `<file ${str(b.file?.src)}>` };
    default:
      return { text: "" };
  }
}

function safeJson(s: string): unknown {
  try {
    return s.trim() ? JSON.parse(s) : {};
  } catch {
    return s;
  }
}

function prettyBody(s: string): string {
  const t = s.trim();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      return JSON.stringify(JSON.parse(t), null, 2);
    } catch {
      /* keep as is */
    }
  }
  return s;
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ");

function jwtArtefacts(text: string, label: string): Artefact[] {
  const found = [...new Set(text.match(JWT) ?? [])].slice(0, 2);
  return found.map((value, i) => ({ kind: "jwt" as const, label: found.length > 1 ? `${label} ${i + 1}` : label, value }));
}

// ---------- the import

interface Ctx {
  vars: Map<string, string>;
  varDesc: Map<string, string>;
  actors: Map<string, Actor>; // hostKey → actor
  taken: Set<string>;
  stepIds: Set<string>;
  steps: Step[];
  senders: Map<string, Actor>;
  notes: string[];
  count: number;
  truncated: boolean;
  saved: Map<string, string>; // variable → title of the request that saved it
}

function stepId(ctx: Ctx, name: string, suffix = ""): string {
  const base = (slug(name).slice(0, 36) || "step") + suffix;
  let id = base;
  for (let i = 2; ctx.stepIds.has(id); i++) id = `${base}-${i}`;
  ctx.stepIds.add(id);
  return id;
}

/** flowscope's own export starts each description with "**Sender → Receiver**: …". */
function senderFor(ctx: Ctx, description: string): Actor {
  const m = description.match(/^\*\*(.{1,40}?) → (.{1,40}?)\*\*/);
  const label = (m && cut(clean(m[1]), MAX_LABEL)) || "Client";
  const key = label.toLowerCase();
  let a = ctx.senders.get(key) ?? [...ctx.actors.values()].find((x) => x.label.toLowerCase() === key);
  if (a && a.kind === "api") a.kind = "app"; // it also calls others: a backend, not only an API
  if (!a) {
    let id = slug(label).replace(/-/g, "_") || "client";
    for (let i = 2; ctx.taken.has(id); i++) id = `${id.replace(/_\d+$/, "")}_${i}`;
    ctx.taken.add(id);
    const kind: ActorKind = /browser/i.test(label) ? "browser" : "app";
    a = { id, label, kind, role: m ? undefined : "Postman / your app" };
  }
  ctx.senders.set(key, a);
  return a;
}

function walk(ctx: Ctx, nodes: PmNode[], folder: string[], auth: PmAuth | undefined) {
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    // "01 Get token": numbering (flowscope's export adds it) is the diagram's job, not the title's.
    const name = str(node.name).trim().replace(/^\d{1,3}[.)]?\s+(?=\S)/, "") || "Request";
    if (Array.isArray(node.item)) {
      if (/^Break it: /.test(name)) {
        ctx.notes.push(`Folder "${name}" left out: break-it attack steps are not rebuilt from a collection.`);
        continue;
      }
      const a = node.auth && node.auth.type !== "inherit" ? node.auth : auth;
      walk(ctx, node.item, [...folder, name], a);
      continue;
    }
    if (!node.request) continue;
    if (ctx.count >= MAX_IMPORTED_REQUESTS) {
      ctx.truncated = true;
      continue;
    }
    ctx.count++;
    addRequest(ctx, node, name, folder, node.request && typeof node.request === "object" && node.request.auth && node.request.auth.type !== "inherit" ? node.request.auth : auth);
  }
}

function addRequest(ctx: Ctx, node: PmNode, name: string, folder: string[], auth: PmAuth | undefined) {
  const req: PmReq = typeof node.request === "string" ? { method: "GET", url: node.request } : (node.request as PmReq);
  const method = (str(req.method) || "GET").toUpperCase();
  const raw = urlString(req.url);
  const u = splitUrl(raw, ctx.vars);
  const effect = authEffect(auth);
  let pathQuery = u.pathQuery;
  if (effect.query) pathQuery += `${pathQuery.includes("?") ? "&" : "?"}${effect.query[0]}=${effect.query[1]}`;

  let host = ctx.actors.get(u.hostKey);
  if (!host) {
    host = actorFromHost(u, u.hostVar ? ctx.varDesc.get(u.hostVar) : undefined, [pathQuery], ctx.taken);
    // The same party can be called and also call others (a backend): one actor, not two.
    const same = ctx.senders.get(host.label.toLowerCase());
    if (same) {
      ctx.taken.delete(host.id);
      host = same;
    }
    ctx.actors.set(u.hostKey, host);
  }
  const description = desc(req.description) || desc(node.description);
  const sender = senderFor(ctx, description);

  // The request as it goes over the wire.
  const headers = kvList(req.header);
  const body = bodyText(req.body);
  if (effect.header && !headers.some((h) => h.key.toLowerCase() === effect.header![0].toLowerCase())) headers.unshift({ key: effect.header[0], value: effect.header[1] });
  if (body.type && !headers.some((h) => h.key.toLowerCase() === "content-type")) headers.push({ key: "Content-Type", value: body.type });
  const hostHeader = u.hostname ?? (u.hostVar ? `{{${u.hostVar}}}` : "server");
  const httpReq = [`${method} ${oneLine(pathQuery)} HTTP/1.1`, `Host: ${hostHeader}`, ...headers.map((h) => `${oneLine(h.key)}: ${oneLine(h.value)}`)].join("\n");
  const reqBody = cut(prettyBody(body.text), MAX_BODY);
  const reqArtefacts: Artefact[] = [{ kind: "http", label: "Request", value: reqBody ? `${httpReq}\n\n${reqBody}` : httpReq }, ...jwtArtefacts(`${httpReq}\n${reqBody}`, "Token sent")];

  // What the request uses from earlier requests, and what its scripts do.
  const uses = [...new Set([...`${raw} ${httpReq} ${reqBody}`.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]))].filter((v) => ctx.saved.has(v));
  const tests = scriptOf(node, "test");
  const pre = scriptOf(node, "prerequest");
  const saves = [...new Set([...tests.matchAll(/pm\.(?:collectionVariables|environment|globals|variables)\.set\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]))];
  const checks = [...new Set([...tests.matchAll(/pm\.test\(\s*(["'`])((?:(?!\1).){1,160})\1/g)].map((m) => plainText(m[2], 160)))];

  const engineer = [
    `\`${method} ${cut(oneLine(pathQuery), 120)}\` to ${host.label}.`,
    folder.length ? `In the Postman folder *${plainText(folder.join(" / "), 120)}*.` : "",
    effect.note ?? "",
    uses.length ? `Uses ${uses.map((v) => `\`${v}\` (saved by *${plainText(ctx.saved.get(v)!, 80)}*)`).join(", ")}.` : "",
    pre.trim() ? "A pre-request script runs first." : "",
  ]
    .filter(Boolean)
    .join(" ");
  const plainDesc = plainText(description.replace(/^\*\*[^*]{1,90}\*\*:\s*/, ""));
  const reqLabel = cut(`${method} ${oneLine(pathQuery).split("?")[0]}`, 48);

  ctx.steps.push({
    id: stepId(ctx, name),
    from: sender.id,
    to: host.id,
    kind: "request",
    label: reqLabel,
    title: plainText(name, 120),
    explain: { new: plainDesc || `${sender.label} sends a \`${method}\` request to ${host.label}.`, engineer },
    artefacts: reqArtefacts,
  });

  // The answer: first saved example, else the status a test expects, else a plain response.
  const ex = (node.response ?? []).find((r) => r && typeof r === "object");
  const expected = Number(tests.match(/to\.have\.status\(\s*(\d{3})\s*\)/)?.[1] ?? tests.match(/\.code\)\.to\.(?:eql|equal)\(\s*(\d{3})/)?.[1]) || undefined;
  const code = (typeof ex?.code === "number" ? ex.code : undefined) ?? expected;
  const status = str(ex?.status);
  const resHeaders = kvList(ex?.header);
  const resBody = cut(prettyBody(str(ex?.body)), MAX_BODY);
  const resArtefacts: Artefact[] = [];
  if (code) {
    const head = [`HTTP/1.1 ${code}${status ? ` ${oneLine(status)}` : ""}`, ...resHeaders.map((h) => `${oneLine(h.key)}: ${oneLine(h.value)}`)].join("\n");
    resArtefacts.push({ kind: "http", label: ex ? `Example: ${cut(plainText(str(ex.name) || "response", 60), 60)}` : "Expected", value: resBody ? `${head}\n\n${resBody}` : head });
    resArtefacts.push(...jwtArtefacts(`${head}\n${resBody}`, "Token received"));
  }
  for (const v of saves) ctx.saved.set(v, name);
  const redirect = !!code && code >= 300 && code < 400 && sender.kind === "browser";
  ctx.steps.push({
    id: stepId(ctx, name, "-res"),
    from: host.id,
    to: sender.id,
    kind: redirect ? "redirect" : "response",
    label: code ? cut(`${code} ${oneLine(status) || ""}`.trim(), 48) : "response",
    title: ex && str(ex.name).trim() && !/^(ok|response|example|default|success)$/i.test(str(ex.name).trim()) ? plainText(str(ex.name), 120) : `${host.label} answers`,
    explain: {
      new: code ? `${host.label} answers with HTTP ${code}${status ? ` (${oneLine(status)})` : ""}.` : `${host.label} answers. The collection has no saved example for this request.`,
      engineer: [
        ex ? "From the example response saved in the collection." : expected ? "No example saved; the status is the one the collection's test expects." : "",
        saves.length ? `A test script saves ${saves.map((v) => `\`${v}\``).join(", ")} for later requests.` : "",
      ]
        .filter(Boolean)
        .join(" ") || "Add an example response in Postman to see it here.",
    },
    ...(checks.length ? { checks } : {}),
    ...(resArtefacts.length ? { artefacts: resArtefacts } : {}),
  });
}

export function fromPostman(file: unknown): { flow: Flow; report: ImportReport } {
  if (!isPostmanCollection(file)) throw new Error("this JSON is not a Postman collection (no info and item)");
  const vars = new Map<string, string>();
  const varDesc = new Map<string, string>();
  for (const v of file.variable ?? []) {
    if (!str(v?.key)) continue;
    vars.set(str(v.key), str(v.value));
    if (desc(v.description)) varDesc.set(str(v.key), desc(v.description));
  }
  const ctx: Ctx = {
    vars,
    varDesc,
    actors: new Map(),
    taken: new Set(),
    stepIds: new Set(),
    steps: [],
    senders: new Map(),
    notes: [],
    count: 0,
    truncated: false,
    saved: new Map(),
  };
  walk(ctx, file.item ?? [], [], file.auth && file.auth.type !== "inherit" ? file.auth : undefined);
  if (ctx.truncated) ctx.notes.unshift(`Only the first ${MAX_IMPORTED_REQUESTS} requests were imported: a longer diagram is hard to follow. Split the collection by folder for the rest.`);
  if (!ctx.count) throw new Error("the collection has no requests");

  const name = plainText(str(file.info?.name), 80) || "Imported collection";
  const info = plainText(desc(file.info?.description).split(/\n\s*\n/)[0] ?? "", 400);
  const actors = [...new Set([...ctx.senders.values(), ...ctx.actors.values()])];
  const flow: Flow = {
    id: slug(name),
    title: name,
    category: "My flows",
    level: "intermediate",
    summary: info && !/^Generated by flowscope/.test(info) ? info : `The Postman collection "${name}" as a sequence: ${ctx.count} request${ctx.count === 1 ? "" : "s"} across ${ctx.actors.size} host${ctx.actors.size === 1 ? "" : "s"}.`,
    whereYouSeeIt: "Imported from a Postman collection. Edit the text to explain each step, and add break-it scenarios to show what goes wrong.",
    actors,
    steps: ctx.steps,
  };
  return { flow, report: { requests: ctx.count, actors: actors.length, notes: ctx.notes } };
}
