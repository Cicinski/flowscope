import type { ActorKind, Flow, Step } from "../model";
import { applyScenario } from "./scenario";

export const ACTOR_KINDS: ActorKind[] = ["user", "browser", "app", "idp", "api", "service", "store", "policy", "device", "attacker"];
export const STEP_KINDS = ["request", "response", "redirect", "internal", "human"] as const;
export const ARTEFACT_KINDS = ["http", "jwt", "url", "json", "xml", "text"] as const;
export const LEVELS = ["basics", "intermediate", "advanced"] as const;

export const MAX_LABEL = 18;
export const MAX_ROLE = 25;

/**
 * Structural rules every flow must follow, built-in or user-written. The flow builder shows these
 * live; the test suite runs them over every built-in flow. Content-quality rules (explanation length,
 * every claim explained, glossary links resolve) stay in the tests: they matter for the curated flows,
 * not for an architect's quick demo.
 */
export function validateFlow(flow: Flow): string[] {
  const errors: string[] = [];
  const err = (m: string) => errors.push(m);

  if (!flow.id || !/^[\w-]+$/.test(flow.id)) err(`flow id "${flow.id}" may only contain letters, digits, "-" and "_"`);
  if (!flow.title?.trim()) err("the flow needs a title");
  if (!LEVELS.includes(flow.level)) err(`level must be one of ${LEVELS.join(", ")}`);
  if (!flow.actors.length) err("add at least one actor");
  if (!flow.steps.length) err("add at least one step");

  const actorIds = new Set<string>();
  const allActors = [...flow.actors, ...(flow.breaks ?? []).flatMap((b) => b.extraActors ?? [])];
  for (const a of flow.actors) {
    if (actorIds.has(a.id)) err(`actor "${a.id}" is defined twice`);
    actorIds.add(a.id);
  }
  for (const a of allActors) {
    if (!ACTOR_KINDS.includes(a.kind)) err(`actor "${a.id}": unknown kind "${a.kind}" (use ${ACTOR_KINDS.join(", ")})`);
    if (a.label.length > MAX_LABEL) err(`actor "${a.id}": name "${a.label}" is longer than ${MAX_LABEL} characters and will be cut off`);
    if ((a.role ?? "").length > MAX_ROLE) err(`actor "${a.id}": role "${a.role}" is longer than ${MAX_ROLE} characters and will be cut off`);
  }

  const attackSteps = (flow.breaks ?? []).flatMap((b) => (b.insert ?? []).flatMap((i) => i.steps));
  const seen = new Set<string>();
  for (const s of [...flow.steps, ...attackSteps]) {
    if (seen.has(s.id)) err(`step id "${s.id}" is used twice`);
    seen.add(s.id);
    checkStep(s, err);
  }

  for (const s of flow.steps) {
    for (const end of [s.from, s.to]) if (!actorIds.has(end)) err(`step "${s.id}": no actor "${end}"`);
  }
  const used = new Set(flow.steps.flatMap((s) => [s.from, s.to]));
  for (const a of flow.actors) if (!used.has(a.id)) err(`actor "${a.id}" never appears in a step`);

  for (const b of flow.breaks ?? []) {
    for (const [stepId, checks] of Object.entries(b.removeChecks ?? {})) {
      const step = flow.steps.find((s) => s.id === stepId);
      if (!step) {
        err(`break "${b.id}": no step "${stepId}" to remove checks from`);
        continue;
      }
      for (const c of checks) if (!step.checks?.includes(c)) err(`break "${b.id}": step "${stepId}" has no check "${c}"`);
    }
    const ids = new Set([...actorIds, ...(b.extraActors ?? []).map((a) => a.id)]);
    for (const ins of b.insert ?? []) {
      if (ins.after !== "@start" && !flow.steps.some((s) => s.id === ins.after)) err(`break "${b.id}": no step "${ins.after}" to insert after`);
      for (const s of ins.steps) for (const end of [s.from, s.to]) if (!ids.has(end)) err(`break "${b.id}", step "${s.id}": no actor "${end}"`);
    }
    if (!(b.insert ?? []).some((i) => i.steps.length) && !Object.keys(b.removeChecks ?? {}).length) err(`break "${b.id}" changes nothing: remove a check or add attack steps`);
    if (!b.outcome?.trim()) err(`break "${b.id}" needs an outcome (what goes wrong)`);
    if (!b.fix?.trim()) err(`break "${b.id}" needs a fix`);
    for (const r of b.refs ?? []) checkRef(r.url, `break "${b.id}"`, err);
  }

  for (const r of flow.refs ?? []) checkRef(r.url, "flow", err);
  if (!errors.length) {
    for (const b of flow.breaks ?? []) {
      try {
        applyScenario(flow, b.id);
      } catch (e) {
        err(String((e as Error).message));
      }
    }
  }
  return errors;
}

function checkStep(s: Step, err: (m: string) => void) {
  if (!/^[\w-]+$/.test(s.id)) err(`step id "${s.id}" may only contain letters, digits, "-" and "_"`);
  if (!STEP_KINDS.includes(s.kind)) err(`step "${s.id}": unknown kind "${s.kind}"`);
  if ((s.kind === "internal") !== (s.from === s.to)) err(`step "${s.id}": internal steps go from an actor to itself, and only internal steps do`);
  if (!s.label.trim()) err(`step "${s.id}" needs an arrow label`);
  for (const a of s.artefacts ?? []) if (!ARTEFACT_KINDS.includes(a.kind)) err(`step "${s.id}": unknown artefact kind "${a.kind}"`);
  for (const r of s.refs ?? []) checkRef(r.url, `step "${s.id}"`, err);
}

function checkRef(url: string, where: string, err: (m: string) => void) {
  if (!/^https:\/\/[^\s]+$/.test(url)) err(`${where}: reference links must start with https:// (got "${url}")`);
}
