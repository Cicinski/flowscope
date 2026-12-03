import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { flows } from "../src/flows";
import { comparisons } from "../src/compare";
import { parseFlow, serializeFlow, TEMPLATE } from "../src/lib/dsl";
import { decodeJwt, queryParams, unbase64url } from "../src/lib/encode";
import { decodeShare, encodeShare } from "../src/lib/share";
import { validateFlow } from "../src/lib/validate";
import { applyScenario } from "../src/lib/scenario";
import type { Flow } from "../src/model";
import { importText, previewable } from "../src/ui/builder";
import { findComparison } from "../src/ui/compare";
import { LOGOUT_REQUEST_DEFLATED, LOGOUT_REQUEST_XML, LOGOUT_RESPONSE_XML } from "../src/flows/saml-slo";
import { UNSOLICITED_RESPONSE_XML } from "../src/flows/saml-idp-initiated";
import { ATH, DPOP_ACCESS_TOKEN, DPOP_API_PROOF, DPOP_JKT, DPOP_JWK, DPOP_TOKEN_PROOF, REQUEST_URI } from "../src/flows/fapi2-par-dpop";
import { CREATION_OPTIONS, LOGIN_CLIENT_DATA, REG_CLIENT_DATA, REQUEST_OPTIONS, RP_ID, RP_ID_HASH } from "../src/flows/passkeys";
import { EXCHANGED_TOKEN, USER_TOKEN } from "../src/flows/token-exchange";
import { AUTH_REQ_ID, CIBA_ID_TOKEN } from "../src/flows/ciba";
import { HIGH_TOKEN, LOW_TOKEN } from "../src/flows/step-up";
import { LOGOUT_TOKEN } from "../src/flows/oidc-logout";

const sha256url = (s: string) => createHash("sha256").update(s).digest("base64url");
const byId = (id: string) => flows.find((f) => f.id === id)!;
const step = (f: string, s: string) => byId(f).steps.find((x) => x.id === s)!;

/** JSON comparison without `attack` flags (applyScenario adds them; the text format does not store them). */
function normal(f: Flow): unknown {
  return JSON.parse(JSON.stringify(f, (k, v) => (k === "attack" ? undefined : v)));
}

describe("new flows: artefacts are real, not just plausible", () => {
  it("SAML LogoutRequest in the redirect inflates to the XML shown", () => {
    expect(inflateRawSync(Buffer.from(LOGOUT_REQUEST_DEFLATED, "base64")).toString("utf8")).toBe(LOGOUT_REQUEST_XML);
    const url = step("saml-slo", "to-idp").artefacts![0].value;
    expect(Object.fromEntries(queryParams(url)).SAMLRequest).toBe(LOGOUT_REQUEST_DEFLATED);
  });

  it("SAML LogoutResponse answers the LogoutRequest", () => {
    const id = LOGOUT_REQUEST_XML.match(/ID="([^"]+)"/)![1];
    expect(LOGOUT_RESPONSE_XML).toContain(`InResponseTo="${id}"`);
    expect(step("saml-slo", "hr-done").checks).toContain(`InResponseTo is ${id}`);
  });

  it("IdP-initiated response really is unsolicited and signs its own assertion", () => {
    expect(UNSOLICITED_RESPONSE_XML).not.toContain("InResponseTo");
    const assertionId = UNSOLICITED_RESPONSE_XML.match(/<saml:Assertion ID="([^"]+)"/)![1];
    expect(UNSOLICITED_RESPONSE_XML).toContain(`<ds:Reference URI="#${assertionId}">`);
  });

  it("DPoP: dpop_jkt and cnf.jkt are the RFC 7638 thumbprint of the proof key", () => {
    const canonical = JSON.stringify({ crv: DPOP_JWK.crv, kty: DPOP_JWK.kty, x: DPOP_JWK.x, y: DPOP_JWK.y });
    expect(sha256url(canonical)).toBe(DPOP_JKT);
    expect((decodeJwt(DPOP_ACCESS_TOKEN).payload.cnf as { jkt: string }).jkt).toBe(DPOP_JKT);
    for (const proof of [DPOP_TOKEN_PROOF, DPOP_API_PROOF]) expect(decodeJwt(proof).header.jwk).toEqual(DPOP_JWK);
    expect(step("fapi2-par-dpop", "par").artefacts![0].value).toContain(`dpop_jkt=${DPOP_JKT}`);
  });

  it("DPoP: ath is the SHA-256 of the access token, and htu/htm match the requests", () => {
    expect(sha256url(DPOP_ACCESS_TOKEN)).toBe(ATH);
    expect(decodeJwt(DPOP_API_PROOF).payload).toMatchObject({ ath: ATH, htm: "GET", htu: "https://api.bank.example/accounts" });
    expect(decodeJwt(DPOP_TOKEN_PROOF).payload).toMatchObject({ htm: "POST", htu: "https://as.bank.example/token" });
  });

  it("PAR: the redirect carries only client_id and the request_uri from the PAR response", () => {
    const url = step("fapi2-par-dpop", "redirect-authorize").artefacts![0].value;
    expect(Object.fromEntries(queryParams(url))).toEqual({ client_id: "budget-app", request_uri: REQUEST_URI });
    expect(JSON.parse(step("fapi2-par-dpop", "par-response").artefacts![0].value).request_uri).toBe(REQUEST_URI);
  });

  it("passkeys: rpIdHash is SHA-256 of the RP ID", () => {
    expect(createHash("sha256").update(RP_ID).digest("hex")).toBe(RP_ID_HASH);
  });

  it("passkeys: clientDataJSON answers the server's challenge for each ceremony", () => {
    expect(JSON.parse(REG_CLIENT_DATA)).toMatchObject({ type: "webauthn.create", challenge: JSON.parse(CREATION_OPTIONS).challenge, origin: `https://${RP_ID}` });
    expect(JSON.parse(LOGIN_CLIENT_DATA)).toMatchObject({ type: "webauthn.get", challenge: JSON.parse(REQUEST_OPTIONS).challenge, origin: `https://${RP_ID}` });
    const body = step("passkeys", "reg-submit").artefacts![1].value;
    expect(unbase64url(body.match(/"clientDataJSON": "([^"]+)"/)![1])).toBe(REG_CLIENT_DATA);
  });

  it("token exchange: same subject, narrower audience and scope, actor recorded", () => {
    const before = decodeJwt(USER_TOKEN).payload;
    const after = decodeJwt(EXCHANGED_TOKEN).payload;
    expect(after.sub).toBe(before.sub);
    expect(after.aud).not.toBe(before.aud);
    expect(String(before.scope).split(" ")).toEqual(expect.arrayContaining(String(after.scope).split(" ")));
    expect(after.act).toEqual({ sub: after.client_id });
  });

  it("CIBA: the ID token carries the auth_req_id from the backchannel response", () => {
    expect(decodeJwt(CIBA_ID_TOKEN).payload["urn:openid:params:jwt:claim:auth_req_id"]).toBe(AUTH_REQ_ID);
    expect(JSON.parse(step("ciba", "bc-response").artefacts![0].value).auth_req_id).toBe(AUTH_REQ_ID);
  });

  it("step-up: the new token is stronger and fresher, and the redirect asks for what the API demanded", () => {
    const lo = decodeJwt(LOW_TOKEN).payload;
    const hi = decodeJwt(HIGH_TOKEN).payload;
    expect([lo.acr, hi.acr]).toEqual(["urn:bank:loa:1", "urn:bank:loa:2"]);
    expect(Number(hi.auth_time)).toBeGreaterThan(Number(lo.auth_time));
    const challenge = step("step-up", "challenge").artefacts![0].value;
    const params = Object.fromEntries(queryParams(step("step-up", "redirect").artefacts![0].value));
    expect(challenge).toContain(`acr_values="${params.acr_values}"`);
    expect(challenge).toContain(`max_age=${params.max_age}`);
  });

  it("OIDC logout: the logout token is explicitly typed and carries the back-channel event", () => {
    const d = decodeJwt(LOGOUT_TOKEN);
    expect(d.header.typ).toBe("logout+jwt");
    expect(d.payload.events).toHaveProperty(["http://schemas.openid.net/event/backchannel-logout"]);
    expect(d.payload).not.toHaveProperty("nonce");
  });
});

describe("structural validation", () => {
  it.each(flows.map((f) => [f.id, f] as const))("built-in flow %s has no problems", (_id, f) => {
    expect(validateFlow(f)).toEqual([]);
  });

  it("reports the problems an author is likely to make", () => {
    const { flow } = parseFlow(`title: Bad
actor a: A [app]
actor b: B [robot]
actor c: Way too long a name for the header [app]
step s1: a -> x: hello
step s1: a -> a: self
break br: Nothing
  remove s1: not a check
  ref: Evil | javascript:alert(1)
`);
    const errors = validateFlow(flow).join("\n");
    expect(errors).toContain('unknown kind "robot"');
    expect(errors).toContain("longer than 18");
    expect(errors).toContain('no actor "x"');
    expect(errors).toContain('step id "s1" is used twice');
    expect(errors).toContain('has no check "not a check"');
    expect(errors).toContain("must start with https://");
    expect(errors).toContain("needs an outcome");
  });
});

describe("flow builder text format", () => {
  it.each(flows.map((f) => [f.id, f] as const))("%s survives serialize → parse unchanged", (_id, f) => {
    const { flow, errors } = parseFlow(serializeFlow(f));
    expect(errors).toEqual([]);
    expect(normal(flow)).toEqual(normal(f));
  });

  it("the starter template parses cleanly and is a complete demo", () => {
    const { flow, errors } = parseFlow(TEMPLATE);
    expect(errors).toEqual([]);
    expect(validateFlow(flow)).toEqual([]);
    expect(flow.breaks).toHaveLength(1);
    expect(applyScenario(flow, flow.breaks![0].id).steps.some((s) => s.attack)).toBe(true);
  });

  it("reads arrows as step kinds and self-arrows as internal", () => {
    const { flow } = parseFlow(`actor a: A [browser]
actor b: B [app]
step: a -> b: req
step: b --> a: res
step: b ~> a: redirect
step: a => b: human
step: b -> b: think`);
    expect(flow.steps.map((s) => s.kind)).toEqual(["request", "response", "redirect", "human", "internal"]);
    expect(flow.steps.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4", "s5"]);
  });

  it("keeps artefact content exactly, including blank lines and indentation", () => {
    const { flow } = parseFlow(`actor a: A
step x: a -> a: x
  artefact json: Body
    | {
    |   "a": 1
    |
    | }
    field a: The a.`);
    expect(flow.steps[0].artefacts![0]).toEqual({ kind: "json", label: "Body", value: '{\n  "a": 1\n\n}', fields: { a: "The a." } });
  });

  it("allows colons in field names (URN claims) and labels", () => {
    const { flow } = parseFlow(`actor a: A
step x: a -> a: POST /token grant_type=urn:x:y
  artefact jwt: T
    | e30.e30.
    field urn:openid:params:jwt:claim:auth_req_id: Ties the token to the request.`);
    expect(flow.steps[0].label).toBe("POST /token grant_type=urn:x:y");
    expect(flow.steps[0].artefacts![0].fields).toEqual({ "urn:openid:params:jwt:claim:auth_req_id": "Ties the token to the request." });
  });

  it("gives line numbers for lines it cannot read", () => {
    const { errors } = parseFlow("title: x\nthis is not valid\nactor a: A");
    expect(errors).toEqual([{ line: 2, message: expect.stringContaining("cannot read") }]);
  });

  it("attack steps require an `after` line", () => {
    const { errors } = parseFlow("actor a: A\nstep x: a -> a: x\nbreak b: B\nstep y: a -> a: y");
    expect(errors[0].message).toContain("after");
  });

  it("preview leaves out breaks that cannot be applied instead of crashing", () => {
    const { flow } = parseFlow("actor a: A\nstep x: a -> a: x\nbreak b: B\n  outcome: o\n  fix: f\n  after nope:\n  step y: a -> a: y");
    expect(() => applyScenario(flow, "b")).toThrow();
    expect(previewable(flow).breaks).toEqual([]);
  });

  it("imports a flow as JSON by converting it to text", () => {
    const f = byId("client-credentials");
    expect(normal(parseFlow(importText(JSON.stringify(f))).flow)).toEqual(normal(f));
    expect(() => importText('{"hello": 1}')).toThrow(/neither a flowscope flow nor a Postman collection/);
  });
});

describe("share links", () => {
  it("round-trip every built-in flow, and stay URL-safe", async () => {
    for (const f of flows) {
      const text = serializeFlow(f);
      const payload = await encodeShare(text);
      expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(await decodeShare(payload)).toBe(text);
    }
  });

  it("refuses damaged links", async () => {
    await expect(decodeShare("not/base64!")).rejects.toThrow(/damaged/);
    await expect(decodeShare("AAAA")).rejects.toThrow(/damaged/);
  });

  it("refuses decompression bombs", async () => {
    const bomb = await encodeShare("a".repeat(2 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(5000);
    await expect(decodeShare(bomb)).rejects.toThrow(/too large/);
  });
});

describe("comparisons", () => {
  it.each(comparisons.map((c) => [c.id, c] as const))("%s refers to flows and steps that exist", (_id, c) => {
    const a = byId(c.a);
    const b = byId(c.b);
    expect(a && b).toBeTruthy();
    for (const [x, y] of c.align) {
      expect(a.steps.map((s) => s.id), `${c.a} step ${x}`).toContain(x);
      expect(b.steps.map((s) => s.id), `${c.b} step ${y}`).toContain(y);
    }
    // Linked stepping assumes matched steps keep their order on both sides.
    const ia = c.align.map(([x]) => a.steps.findIndex((s) => s.id === x));
    const ib = c.align.map(([, y]) => b.steps.findIndex((s) => s.id === y));
    expect(ia).toEqual([...ia].sort((p, q) => p - q));
    expect(ib).toEqual([...ib].sort((p, q) => p - q));
  });

  it("finds a comparison whichever side each flow is on", () => {
    expect(findComparison("oidc-code-pkce", "saml-sp-initiated")).toMatchObject({ swapped: true, cmp: { id: "saml-vs-oidc" } });
    expect(findComparison("saml-sp-initiated", "oidc-code-pkce")).toMatchObject({ swapped: false });
    expect(findComparison("kerberos", "ciba")).toBeUndefined();
  });
});
