import type { Actor, BreakScenario, Flow, Step } from "../model";

export interface EffectiveFlow {
  flow: Flow;
  scenario?: BreakScenario;
  actors: Actor[];
  steps: Step[];
  /** Per step id: checks that the scenario removed. */
  removed: Record<string, string[]>;
}

/** Applies a "break it" scenario to a flow. Pure: the original flow is not modified. */
export function applyScenario(flow: Flow, scenarioId?: string | null): EffectiveFlow {
  const scenario = scenarioId ? flow.breaks?.find((b) => b.id === scenarioId) : undefined;
  if (!scenario) return { flow, actors: flow.actors, steps: flow.steps, removed: {} };

  const removed = scenario.removeChecks ?? {};
  let steps: Step[] = flow.steps.map((s) => (removed[s.id]?.length ? { ...s, weakened: true } : s));

  for (const ins of scenario.insert ?? []) {
    const attackSteps = ins.steps.map((s) => ({ ...s, attack: true }));
    if (ins.after === "@start") {
      steps = [...attackSteps, ...steps];
    } else {
      const i = steps.findIndex((s) => s.id === ins.after);
      if (i < 0) throw new Error(`${flow.id}/${scenario.id}: no step "${ins.after}" to insert after`);
      steps = [...steps.slice(0, i + 1), ...attackSteps, ...steps.slice(i + 1)];
    }
  }

  // Attacker columns go on the far right of the diagram.
  const actors = [...flow.actors, ...(scenario.extraActors ?? []).filter((a) => !flow.actors.some((b) => b.id === a.id))];
  return { flow, scenario, actors, steps, removed };
}
