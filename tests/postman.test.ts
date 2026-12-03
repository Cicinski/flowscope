import { describe, expect, it } from "vitest";
import { flows } from "../src/flows";
import { parseFlow, TEMPLATE } from "../src/lib/dsl";
import { baseVar, POSTMAN_SCHEMA, toPostman, type PmFolder, type PmItem } from "../src/lib/postman";

const byId = (id: string) => flows.find((f) => f.id === id)!;
const items = (c: ReturnType<typeof toPostman>["collection"]): PmItem[] => c.item.flatMap((x) => ("request" in x ? [x] : (x as PmFolder).item));

describe("Postman export", () => {
  it.each(flows.map((f) => [f.id, f] as const))("%s: a valid v2.1 collection", (_id, flow) => {
    const { collection, requests } = toPostman(flow);
    expect(collection.info.schema).toBe(POSTMAN_SCHEMA);
    expect(collection.info._postman_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(items(collection)).toHaveLength(requests);
    const vars = new Set(collection.variable.map((v) => v.key));
    expect(vars.size).toBe(collection.variable.length); // no duplicates
    for (const it of items(collection)) {
      expect(it.request.url.raw.startsWith(it.request.url.host[0])).toBe(true);
      expect(vars.has(it.request.url.host[0].slice(2, -2))).toBe(true); // every host variable is defined
      for (const h of it.request.header) {
        expect(h.key).toMatch(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/); // a valid header name
        expect(h.value).toMatch(/^[\x20-\x7e\xa0-\xff\t]*$/); // sendable (no "…")
      }
      for (const ex of it.response) expect(ex.code).toBeGreaterThanOrEqual(100);
    }
    for (const v of collection.variable) expect(v.value).toMatch(/^https:\/\/[^/]+$/);
    expect(vars.has("flowscope_source")).toBe(false); // only when the builder passes the source
  });

  it("OIDC: the token request is form-encoded and redirects are not followed", () => {
    const { collection } = toPostman(byId("oidc-code-pkce"));
    const all = items(collection);
    const token = all.find((i) => i.request.method === "POST" && i.request.url.path.join("/") === "token")!;
    expect(token.request.body?.mode).toBe("urlencoded");
    expect(token.request.body?.urlencoded?.find((p) => p.key === "grant_type")?.value).toBe("authorization_code");
    expect(token.request.body?.urlencoded?.find((p) => p.key === "redirect_uri")?.value).toBe("https://shop.example.com/callback");
    expect(token.request.header.some((h) => h.key === "Host")).toBe(false);
    const callback = all.find((i) => i.request.url.path[0] === "callback")!;
    // the arrow label only says "?code&state": the real values come from the redirect's Location
    expect(callback.request.url.query?.find((q) => q.key === "code")?.value).toBeTruthy();
    expect(callback.protocolProfileBehavior).toEqual({ followRedirects: false });
    expect(callback.event?.[0].script.exec.join("\n")).toContain("pm.response.to.have.status(302)");
    expect(collection.variable.find((v) => v.key === baseVar("idp"))?.value).toBe("https://idp.example.com");
  });

  it("break scenarios with HTTP attack steps become their own folders", () => {
    const { collection } = toPostman(byId("oidc-code-pkce"));
    const folders = collection.item.filter((x): x is PmFolder => !("request" in x));
    expect(folders[0].name).toBe("Flow");
    expect(folders.slice(1).every((f) => f.name.startsWith("Break it: ") && f.item.length > 0)).toBe(true);
    expect(folders[1].description).toContain("test environment you own");
  });

  it("non-HTTP flows are reported, not guessed", () => {
    const r = toPostman(byId("kerberos"));
    expect(r.requests).toBe(0);
    expect(r.skipped.map((s) => s.label)).toContain("AS-REQ (PA-ENC-TIMESTAMP) port 88");
  });

  it("tolerates a JSON body pasted straight after the headers, and folded headers", () => {
    const passkeys = items(toPostman(byId("passkeys")).collection).find((i) => i.request.url.path.join("/") === "passkeys/register")!;
    expect(passkeys.request.header.map((h) => h.key)).toEqual(expect.not.arrayContaining(['"id"']));
    expect(passkeys.request.body?.mode).toBe("raw");
    const stepUp = items(toPostman(byId("step-up")).collection).find((i) => i.response[0]?.code === 401)!;
    expect(stepUp.response[0].header.every((h) => /^[\w-]+$/.test(h.key))).toBe(true);
  });

  it("shortened header values are made sendable and flagged in the description", () => {
    const fapi = items(toPostman(byId("fapi2-par-dpop")).collection);
    const flagged = fapi.find((i) => i.request.description?.includes("shortened"));
    expect(flagged).toBeTruthy();
  });

  it("the builder's starter flow exports", () => {
    const { flow } = parseFlow(TEMPLATE);
    const r = toPostman(flow);
    expect(r.requests).toBeGreaterThan(2);
    expect(r.collection.info.name).toBe(flow.title);
  });
});
