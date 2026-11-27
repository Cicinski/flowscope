import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { flows } from "../src/flows";
import { PKCE_CHALLENGE, PKCE_VERIFIER } from "../src/flows/oidc-code-pkce";
import { AUTHN_REQUEST_DEFLATED, AUTHN_REQUEST_XML, SAML_RESPONSE_XML } from "../src/flows/saml-sp-initiated";
import { ALG_NONE_TOKEN } from "../src/flows/api-authorization";
import { lookup } from "../src/glossary";
import { decodeJwt, queryParams, unbase64 } from "../src/lib/encode";
import { glossaryRefs, renderMarkup } from "../src/lib/markup";
import { applyScenario } from "../src/lib/scenario";
import type { Flow, Step } from "../src/model";

/** Every text field of a step that supports markup. */
function texts(s: Step): string[] {
  return [s.explain.new, s.explain.engineer, s.explain.security ?? "", ...(s.checks ?? []), ...(s.artefacts ?? []).flatMap((a) => Object.values(a.fields ?? {}))];
}

function allTexts(f: Flow): string[] {
  const steps = [...f.steps, ...(f.breaks ?? []).flatMap((b) => (b.insert ?? []).flatMap((i) => i.steps))];
  return [f.summary, f.whereYouSeeIt, ...steps.flatMap(texts), ...(f.breaks ?? []).flatMap((b) => [b.change, b.outcome, b.fix])];
}

describe("flow catalogue", () => {
  it("has unique flow ids", () => {
    const ids = flows.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe.each(flows.map((f) => [f.id, f] as const))("flow %s", (_id, flow) => {
  it("has unique step ids, including attack steps", () => {
    const ids = [...flow.steps, ...(flow.breaks ?? []).flatMap((b) => (b.insert ?? []).flatMap((i) => i.steps))].map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("only references actors that exist, and every actor is used", () => {
    const actorIds = new Set(flow.actors.map((a) => a.id));
    for (const s of flow.steps) {
      expect(actorIds, `step ${s.id} from`).toContain(s.from);
      expect(actorIds, `step ${s.id} to`).toContain(s.to);
    }
    const used = new Set(flow.steps.flatMap((s) => [s.from, s.to]));
    for (const a of flow.actors) expect(used, `actor ${a.id} is never used`).toContain(a.id);
  });

  it("actor names fit in the diagram header without being cut off", () => {
    const actors = [...flow.actors, ...(flow.breaks ?? []).flatMap((b) => b.extraActors ?? [])];
    for (const a of actors) {
      expect(a.label.length, a.label).toBeLessThanOrEqual(18);
      expect((a.role ?? "").length, a.role).toBeLessThanOrEqual(25);
    }
  });

  it("internal steps are self-arrows and self-arrows are internal", () => {
    for (const s of flow.steps) expect(s.kind === "internal", s.id).toBe(s.from === s.to);
  });

  it("explains every step for beginners and engineers", () => {
    for (const s of flow.steps) {
      expect(s.explain.new.length, `${s.id} new`).toBeGreaterThan(30);
      expect(s.explain.engineer.length, `${s.id} engineer`).toBeGreaterThan(20);
    }
  });

  it("links only to glossary terms that exist", () => {
    for (const t of allTexts(flow)) for (const term of glossaryRefs(t)) expect(lookup(term), `[[${term}]]`).toBeDefined();
  });

  it("has sample JWTs that decode, with an explanation for every claim", () => {
    const steps = [...flow.steps, ...(flow.breaks ?? []).flatMap((b) => (b.insert ?? []).flatMap((i) => i.steps))];
    for (const a of steps.flatMap((s) => s.artefacts ?? []).filter((a) => a.kind === "jwt")) {
      const d = decodeJwt(a.value);
      expect(typeof d.header.alg).toBe("string");
      if (typeof d.payload.exp === "number" && typeof d.payload.iat === "number") expect(d.payload.exp).toBeGreaterThan(d.payload.iat);
      for (const claim of [...Object.keys(d.header), ...Object.keys(d.payload)]) {
        expect(a.fields?.[claim] ?? (d.header.alg === "none" ? "ok" : undefined), `${a.label}: claim "${claim}" is not explained`).toBeDefined();
      }
    }
  });

  it("explains every parameter of every URL artefact", () => {
    for (const a of flow.steps.flatMap((s) => s.artefacts ?? []).filter((a) => a.kind === "url")) {
      for (const [k] of queryParams(a.value)) expect(a.fields?.[k], `${a.label}: parameter "${k}"`).toBeDefined();
    }
  });

  it("has JSON artefacts that are valid JSON", () => {
    for (const a of flow.steps.flatMap((s) => s.artefacts ?? []).filter((a) => a.kind === "json")) {
      expect(() => JSON.parse(a.value), a.label).not.toThrow();
    }
  });

  it("break scenarios remove checks that exist and insert after steps that exist", () => {
    for (const b of flow.breaks ?? []) {
      for (const [stepId, checks] of Object.entries(b.removeChecks ?? {})) {
        const step = flow.steps.find((s) => s.id === stepId);
        expect(step, `${b.id}: step ${stepId}`).toBeDefined();
        for (const c of checks) expect(step!.checks, `${b.id}: check "${c}"`).toContain(c);
      }
      const eff = applyScenario(flow, b.id);
      const actorIds = new Set(eff.actors.map((a) => a.id));
      for (const s of eff.steps) {
        expect(actorIds).toContain(s.from);
        expect(actorIds).toContain(s.to);
      }
      expect(eff.steps.some((s) => s.attack) || Object.keys(b.removeChecks ?? {}).length > 0, `${b.id} changes nothing`).toBe(true);
    }
  });

  it("has only https reference links", () => {
    const refs = [...(flow.refs ?? []), ...flow.steps.flatMap((s) => s.refs ?? []), ...(flow.breaks ?? []).flatMap((b) => b.refs ?? [])];
    for (const r of refs) expect(r.url).toMatch(/^https:\/\//);
  });
});

describe("artefacts are real, not just plausible", () => {
  it("PKCE challenge is BASE64URL(SHA256(verifier))", () => {
    expect(createHash("sha256").update(PKCE_VERIFIER).digest("base64url")).toBe(PKCE_CHALLENGE);
  });

  it("PKCE verifier has the length RFC 7636 requires", () => {
    expect(PKCE_VERIFIER.length).toBeGreaterThanOrEqual(43);
    expect(PKCE_VERIFIER.length).toBeLessThanOrEqual(128);
    expect(PKCE_VERIFIER).toMatch(/^[A-Za-z0-9\-._~]+$/);
  });

  it("SAMLRequest in the redirect inflates to the AuthnRequest shown", () => {
    expect(inflateRawSync(Buffer.from(AUTHN_REQUEST_DEFLATED, "base64")).toString("utf8")).toBe(AUTHN_REQUEST_XML);
  });

  it("SAML Response references the AuthnRequest ID and signs the assertion it contains", () => {
    const reqId = AUTHN_REQUEST_XML.match(/ID="([^"]+)"/)![1];
    expect(SAML_RESPONSE_XML).toContain(`InResponseTo="${reqId}"`);
    const assertionId = SAML_RESPONSE_XML.match(/<saml:Assertion ID="([^"]+)"/)![1];
    expect(SAML_RESPONSE_XML).toContain(`<ds:Reference URI="#${assertionId}">`);
  });

  it("alg:none sample really has no signature", () => {
    const d = decodeJwt(ALG_NONE_TOKEN);
    expect(d.header.alg).toBe("none");
    expect(d.signature).toBe("");
  });

  it("ID token nonce and aud match the authorization request", () => {
    const f = flows.find((x) => x.id === "oidc-code-pkce")!;
    const url = f.steps.find((s) => s.id === "redirect-authorize")!.artefacts![0].value;
    const params = Object.fromEntries(queryParams(url));
    const idt = f.steps.find((s) => s.id === "token-response")!.artefacts!.find((a) => a.kind === "jwt")!;
    const p = decodeJwt(idt.value).payload;
    expect(p.nonce).toBe(params.nonce);
    expect(p.aud).toBe(params.client_id);
    expect(params.code_challenge).toBe(PKCE_CHALLENGE);
  });

  it("basic-auth header in the token request decodes to client_id:secret", () => {
    const f = flows.find((x) => x.id === "oidc-code-pkce")!;
    const http = f.steps.find((s) => s.id === "token-request")!.artefacts![0].value;
    const b64 = http.match(/Authorization: Basic (\S+)/)![1];
    expect(unbase64(b64).startsWith("webshop:")).toBe(true);
  });
});

describe("markup rendering", () => {
  it("escapes HTML from flow text", () => {
    expect(renderMarkup("<img src=x onerror=alert(1)>")).not.toContain("<img");
  });
  it("renders code, bold and glossary terms", () => {
    const html = renderMarkup("use `state` and **always** [[PKCE]]");
    expect(html).toContain("<code>state</code>");
    expect(html).toContain("<strong>always</strong>");
    expect(html).toContain('data-term="PKCE"');
  });
  it("renders single-asterisk emphasis", () => {
    expect(renderMarkup("for *this* login")).toBe("for <em>this</em> login");
  });
  it("does not render markup inside code spans", () => {
    expect(renderMarkup("`**x**`")).toBe("<code>**x**</code>");
  });
});

describe("scenarios", () => {
  it("the normal flow has no attack or weakened steps", () => {
    for (const f of flows) {
      const eff = applyScenario(f);
      expect(eff.steps.some((s) => s.attack || s.weakened)).toBe(false);
    }
  });
  it("applying a scenario does not mutate the original flow", () => {
    const f = flows.find((x) => x.id === "oidc-code-pkce")!;
    const before = JSON.stringify(f);
    applyScenario(f, "no-state");
    expect(JSON.stringify(f)).toBe(before);
  });
  it("@start inserts attack steps before the first step", () => {
    const eff = applyScenario(flows.find((x) => x.id === "oidc-code-pkce")!, "no-state");
    expect(eff.steps[0].attack).toBe(true);
  });
});
