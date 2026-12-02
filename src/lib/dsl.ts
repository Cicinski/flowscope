/**
 * The flow builder's text format: a small, line-based language close to Mermaid sequence diagrams,
 * so architects can sketch a flow quickly and get the full flowscope player (steps, explanation levels,
 * checks, artefacts, "break it") for demos.
 *
 *   title: Partner SSO through the API gateway
 *   actor browser: Browser [browser]
 *   actor app: Partner portal [app] Relying Party
 *   step open: browser -> app: GET /dashboard
 *     new: Plain-language explanation.
 *     check: something the receiver verifies
 *     artefact http: Request
 *       | GET /dashboard HTTP/1.1
 *       field Host: Which site.
 *   break no-check: Skip the check
 *     remove open: something the receiver verifies
 *     after open:
 *     step atk: attacker -> app: forged request
 *
 * Arrows: `->` request, `-->` response, `~>` redirect via the browser, `=>` human action.
 * An arrow from an actor to itself is internal processing. Indentation is optional.
 * Everything after the first `break` line belongs to a break scenario.
 */
import type { Actor, ActorKind, Artefact, ArtefactKind, BreakScenario, Flow, Level, Ref, Step, StepKind } from "../model";
import { ACTOR_KINDS, ARTEFACT_KINDS, LEVELS } from "./validate";

export interface ParseError {
  line: number;
  message: string;
}

export interface ParseResult {
  flow: Flow;
  errors: ParseError[];
}

const ARROWS: Record<string, StepKind> = { "->": "request", "-->": "response", "~>": "redirect", "=>": "human" };
const ARROW_OF: Record<StepKind, string> = { request: "->", response: "-->", redirect: "~>", human: "=>", internal: "->" };

const RE = {
  key: /^([a-z]+):\s*(.*)$/,
  actor: /^actor\s+([\w-]+)\s*:\s*([^[]*?)\s*(?:\[([\w-]+)\]\s*(.*))?$/,
  step: /^step(?:\s+([\w-]+))?\s*:\s*([\w-]+)\s+(-->|->|~>|=>)\s+([\w-]+)\s*:\s?(.*)$/,
  artefact: /^artefact\s+([\w-]+)\s*:\s*(.*)$/,
  field: /^field\s+(.+?):(?:\s+(.*))?$/,
  brk: /^break\s+([\w-]+)\s*:\s*(.*)$/,
  remove: /^remove\s+([\w-]+)\s*:\s*(.*)$/,
  after: /^after\s+(@start|[\w-]+)\s*:?\s*$/,
};

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "my-flow"
  );
}

function parseRef(v: string): Ref {
  const i = v.lastIndexOf("|");
  return i < 0 ? { label: v.trim(), url: v.trim() } : { label: v.slice(0, i).trim(), url: v.slice(i + 1).trim() };
}

export function parseFlow(text: string): ParseResult {
  const errors: ParseError[] = [];
  const flow: Flow = { id: "", title: "", category: "My flows", level: "intermediate", summary: "", whereYouSeeIt: "", actors: [], steps: [] };
  let step: Step | undefined;
  let artefact: Artefact | undefined;
  let brk: BreakScenario | undefined;
  let group: { after: string; steps: Step[] } | undefined;
  let auto = 0;

  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  lines.forEach((raw, i): void => {
    const n = i + 1;
    const fail = (message: string): void => void errors.push({ line: n, message });
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;

    if (line.startsWith("|")) {
      if (!artefact) return fail("a `|` line must follow an `artefact` line");
      // Keep trailing spaces: artefact content is shown exactly as written.
      const lead = raw.trimStart();
      const content = lead === "|" ? "" : lead.startsWith("| ") ? lead.slice(2) : lead.slice(1);
      artefact.value = artefact.value === "\u0000" ? content : `${artefact.value}\n${content}`;
      return;
    }
    if (artefact?.value === "\u0000") artefact.value = "";

    let m: RegExpMatchArray | null;
    if ((m = line.match(RE.actor))) {
      const kind = (m[3] ?? "app") as ActorKind;
      if (!ACTOR_KINDS.includes(kind)) fail(`unknown actor kind "${kind}" (use ${ACTOR_KINDS.join(", ")})`);
      const actor: Actor = { id: m[1], label: m[2] || m[1], kind };
      if (m[4]) actor.role = m[4];
      if (brk) (brk.extraActors ??= []).push(actor);
      else flow.actors.push(actor);
      step = artefact = undefined;
      return;
    }
    if ((m = line.match(RE.step))) {
      const [, id, from, arrow, to, label] = m;
      const s: Step = {
        id: id ?? `s${++auto}`,
        from,
        to,
        kind: from === to ? "internal" : ARROWS[arrow],
        label,
        title: label,
        explain: { new: "", engineer: "" },
      };
      if (brk) {
        if (!group) return fail("in a break, write `after <step id>:` (or `after @start:`) before its attack steps");
        group.steps.push(s);
      } else flow.steps.push(s);
      step = s;
      artefact = undefined;
      return;
    }
    if ((m = line.match(RE.brk))) {
      brk = { id: m[1], title: m[2], change: "", outcome: "", fix: "" };
      (flow.breaks ??= []).push(brk);
      step = artefact = group = undefined;
      return;
    }
    if ((m = line.match(RE.after))) {
      if (!brk) return fail("`after` only makes sense inside a break");
      group = { after: m[1], steps: [] };
      (brk.insert ??= []).push(group);
      step = artefact = undefined;
      return;
    }
    if ((m = line.match(RE.remove))) {
      if (!brk) return fail("`remove` only makes sense inside a break");
      ((brk.removeChecks ??= {})[m[1]] ??= []).push(m[2]);
      return;
    }
    if ((m = line.match(RE.artefact))) {
      if (!step) return fail("an artefact belongs to a step: put it under a `step` line");
      const kind = m[1] as ArtefactKind;
      if (!ARTEFACT_KINDS.includes(kind)) fail(`unknown artefact kind "${kind}" (use ${ARTEFACT_KINDS.join(", ")})`);
      artefact = { kind, label: m[2], value: "\u0000" };
      (step.artefacts ??= []).push(artefact);
      return;
    }
    if ((m = line.match(RE.field))) {
      if (!artefact) return fail("a `field` belongs to an artefact");
      (artefact.fields ??= {})[m[1].trim()] = m[2] ?? "";
      return;
    }
    if ((m = line.match(RE.key))) {
      const [, key, value] = m;
      // Step-level keys while a step is open (normal or attack step).
      if (step && ["title", "new", "engineer", "security", "check", "ref"].includes(key)) {
        if (key === "title") step.title = value;
        else if (key === "check") (step.checks ??= []).push(value);
        else if (key === "ref") (step.refs ??= []).push(parseRef(value));
        else step.explain[key as "new" | "engineer" | "security"] = value;
        return;
      }
      if (brk && ["change", "outcome", "fix", "ref"].includes(key)) {
        if (key === "ref") (brk.refs ??= []).push(parseRef(value));
        else brk[key as "change" | "outcome" | "fix"] = value;
        return;
      }
      if (!step && !brk) {
        switch (key) {
          case "flow":
          case "id":
            flow.id = value;
            return;
          case "title":
            flow.title = value;
            return;
          case "category":
            flow.category = value;
            return;
          case "level":
            if (!LEVELS.includes(value as Level)) fail(`level must be one of ${LEVELS.join(", ")}`);
            flow.level = value as Level;
            return;
          case "summary":
            flow.summary = value;
            return;
          case "where":
            flow.whereYouSeeIt = value;
            return;
          case "ref":
            (flow.refs ??= []).push(parseRef(value));
            return;
        }
      }
      return fail(`"${key}:" is not allowed here`);
    }
    fail(`cannot read this line. Expected e.g. \`actor id: Name [kind]\`, \`step id: a -> b: label\` or \`key: value\``);
  });
  if (artefact?.value === "\u0000") artefact.value = "";

  if (!flow.id) flow.id = slug(flow.title);
  return { flow, errors };
}

// ---------- serializer: Flow -> text (used for "start from a built-in flow" and JSON import)

function oneLine(s: string): string {
  return s.replace(/\s*\n\s*/g, " ");
}

function actorLine(a: Actor): string {
  return `actor ${a.id}: ${a.label} [${a.kind}]${a.role ? ` ${a.role}` : ""}`;
}

function stepLines(s: Step, ind: string): string[] {
  const out = [`${ind}step ${s.id}: ${s.from} ${ARROW_OF[s.kind]} ${s.to}: ${oneLine(s.label)}`];
  const i2 = ind + "  ";
  if (s.title !== s.label) out.push(`${i2}title: ${oneLine(s.title)}`);
  for (const k of ["new", "engineer", "security"] as const) if (s.explain[k]) out.push(`${i2}${k}: ${oneLine(s.explain[k]!)}`);
  for (const c of s.checks ?? []) out.push(`${i2}check: ${oneLine(c)}`);
  for (const a of s.artefacts ?? []) {
    out.push(`${i2}artefact ${a.kind}: ${oneLine(a.label)}`);
    for (const l of a.value.split("\n")) out.push(l ? `${i2}  | ${l}` : `${i2}  |`);
    for (const [k, v] of Object.entries(a.fields ?? {})) out.push(`${i2}  field ${k}: ${oneLine(v)}`);
  }
  for (const r of s.refs ?? []) out.push(`${i2}ref: ${r.label} | ${r.url}`);
  return out;
}

export function serializeFlow(f: Flow): string {
  const out: string[] = [
    `title: ${oneLine(f.title)}`,
    `flow: ${f.id}`,
    `category: ${f.category}`,
    `level: ${f.level}`,
    `summary: ${oneLine(f.summary)}`,
  ];
  if (f.whereYouSeeIt) out.push(`where: ${oneLine(f.whereYouSeeIt)}`);
  for (const r of f.refs ?? []) out.push(`ref: ${r.label} | ${r.url}`);
  out.push("");
  for (const a of f.actors) out.push(actorLine(a));
  for (const s of f.steps) out.push("", ...stepLines(s, ""));
  for (const b of f.breaks ?? []) {
    out.push("", `break ${b.id}: ${oneLine(b.title)}`, `  change: ${oneLine(b.change)}`);
    for (const [sid, checks] of Object.entries(b.removeChecks ?? {})) for (const c of checks) out.push(`  remove ${sid}: ${oneLine(c)}`);
    for (const a of b.extraActors ?? []) out.push(`  ${actorLine(a)}`);
    out.push(`  outcome: ${oneLine(b.outcome)}`, `  fix: ${oneLine(b.fix)}`);
    for (const r of b.refs ?? []) out.push(`  ref: ${r.label} | ${r.url}`);
    for (const ins of b.insert ?? []) {
      out.push(`  after ${ins.after}:`);
      for (const s of ins.steps) out.push(...stepLines(s, "    "));
    }
  }
  return out.join("\n") + "\n";
}

/** Starting point for a new draft: short, but shows every feature of the format. */
export const TEMPLATE = `# Lines starting with # are comments. The preview updates as you type.
title: Partner login through our API gateway
category: My flows
level: intermediate
summary: How a partner's employees reach our portal with their own company login, and what the gateway checks.
where: Use this in the partner onboarding workshop.

# actor <id>: <name> [<kind>] <role>
# kinds: user browser app idp api service store policy device attacker
actor browser: Browser [browser]
actor portal: Partner portal [app] Relying Party
actor idp: Partner IdP [idp] Their Entra ID
actor gw: API gateway [service] Policy enforcement

# step <id>: <from> <arrow> <to>: <arrow label>
# arrows: -> request   --> response   ~> redirect   => human action
# an arrow from an actor to itself is an internal check
step start: browser -> portal: GET /dashboard
  title: The partner's employee opens our portal
  new: They have no session yet, so the portal sends them to their own company's login.
  engineer: Home-realm discovery by email domain picks the partner IdP.

step to-idp: portal ~> browser: 302 to partner IdP /authorize
  new: The browser is sent to the partner's identity provider.
  engineer: Authorization code flow with PKCE, state and nonce.
  artefact url: Location header
    | https://login.partner.example/authorize?client_id=portal&state=xyz
    field client_id: Our portal's registration at the partner.
    field state: CSRF protection.

step login: browser -> idp: sign in (password + MFA)
  new: The employee signs in with their normal work account.

step back: idp ~> browser: 302 back with ?code
  new: The partner IdP returns a one-time code.

step validate: portal -> portal: validate tokens, map partner groups
  new: The portal checks the tokens and turns the partner's groups into our roles.
  check: ID token signed by the partner IdP
  check: tenant ID is on the allowlist

step api: portal -> gw: GET /orders (access token)
  new: Every API call goes through the gateway.
  security: The gateway is where tenant isolation is enforced.
  check: token audience is our API
  check: tenant in token matches the orders requested

step ok: gw --> portal: 200 orders for this partner only
  new: The partner sees only its own orders.

# break <id>: <title>   (everything below belongs to the break)
break any-tenant: Gateway skips the tenant check
  change: The gateway validates the token but not which partner it belongs to.
  remove api: tenant in token matches the orders requested
  actor attacker: Other partner [attacker] Valid user, wrong tenant
  outcome: Any partner can read every other partner's orders.
  fix: Enforce the tenant match at the gateway and again in the API.
  after ok:
    step atk: attacker -> gw: GET /orders?partner=competitor
      new: A user from another partner asks for a competitor's orders, and gets them.
`;
