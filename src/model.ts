/**
 * Flow definitions are plain data. Adding a flow means adding one file in src/flows/
 * and listing it in src/flows/index.ts: no rendering code needed.
 *
 * Text fields support a tiny markup:
 *   `code`        inline code
 *   **bold**      strong emphasis
 *   *italic*      emphasis
 *   [[term]]      glossary link (term must exist in src/glossary.ts; tests enforce it)
 */

export type ActorKind =
  | "user" // a human
  | "browser" // user agent
  | "app" // relying party / client / service provider backend
  | "idp" // identity provider / authorization server
  | "api" // resource server
  | "service" // a backend service acting for itself
  | "store" // database / directory
  | "policy" // policy decision point
  | "device" // TV, CLI, IoT device
  | "attacker";

export interface Actor {
  id: string;
  label: string;
  kind: ActorKind;
  /** Role name in the spec, e.g. "Relying Party", "Service Provider". */
  role?: string;
}

export type ArtefactKind =
  | "http" // raw HTTP request/response
  | "jwt" // compact JWS: decoded and explained in the UI
  | "url" // a URL whose query string is split and explained
  | "json"
  | "xml"
  | "text";

export interface Artefact {
  kind: ArtefactKind;
  label: string;
  value: string;
  /** Explanation per field / claim / parameter, keyed by name. */
  fields?: Record<string, string>;
}

export interface Explain {
  /** Plain language, no jargon without a [[glossary]] link. */
  new: string;
  /** Exact parameters, what the spec requires. */
  engineer: string;
  /** What attack this step prevents or enables. Optional. */
  security?: string;
}

export type StepKind = "request" | "response" | "redirect" | "internal" | "human";

export interface Step {
  id: string;
  from: string;
  /** Same as `from` for internal processing (drawn as a self-arrow). */
  to: string;
  kind: StepKind;
  /** Short arrow label shown on the diagram. */
  label: string;
  title: string;
  explain: Explain;
  /** What the receiving side checks in the backend before continuing. */
  checks?: string[];
  artefacts?: Artefact[];
  refs?: Ref[];
  /** Set by "break it" scenarios at runtime. */
  attack?: boolean;
  weakened?: boolean;
}

export interface Ref {
  label: string;
  url: string;
}

/**
 * A "break it" scenario: remove a protection (or describe a real attack) and show what goes wrong.
 */
export interface BreakScenario {
  id: string;
  title: string;
  /** What was removed / skipped, in one sentence. */
  change: string;
  /** Checks to strike out, keyed by step id. Each string must match a check exactly. */
  removeChecks?: Record<string, string[]>;
  /** Actors that only appear in this scenario (usually the attacker). */
  extraActors?: Actor[];
  /** Attack steps, inserted after the step with id `after` (`@start` = before the first step). */
  insert?: { after: string; steps: Step[] }[];
  outcome: string;
  fix: string;
  refs?: Ref[];
}

export type Level = "basics" | "intermediate" | "advanced";

export interface Flow {
  id: string;
  title: string;
  category: string;
  level: Level;
  /** One or two sentences: what problem this flow solves. */
  summary: string;
  /** When you will meet this flow in real life. */
  whereYouSeeIt: string;
  actors: Actor[];
  steps: Step[];
  breaks?: BreakScenario[];
  refs?: Ref[];
}
