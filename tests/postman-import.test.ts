import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { flows } from "../src/flows";
import { parseFlow, serializeFlow } from "../src/lib/dsl";
import { toPostman } from "../src/lib/postman";
import { fromPostman, isPostmanCollection, MAX_IMPORTED_REQUESTS } from "../src/lib/postman-import";
import { validateFlow } from "../src/lib/validate";
import { encodeShare } from "../src/lib/share";
import { TEMPLATE } from "../src/lib/dsl";
import { importAny, importFull, previewable } from "../src/ui/builder";

const generic = JSON.parse(readFileSync(new URL("./fixtures/generic.postman_collection.json", import.meta.url), "utf8"));

/** Import, write as text, parse back: what the builder does. */
function viaText(c: unknown) {
  const { flow, report } = fromPostman(c);
  const parsed = parseFlow(serializeFlow(flow));
  return { flow, report, parsed };
}

describe("Postman import", () => {
  it("a generic collection becomes a valid flow", () => {
    const { flow, report, parsed } = viaText(generic);
    expect(parsed.errors).toEqual([]);
    expect(validateFlow(parsed.flow)).toEqual([]);
    expect(report.requests).toBe(5);
    expect(flow.title).toBe("Orders API: demo"); // glossary markup from a file is not kept
    expect(flow.summary).toBe("Partner orders API.");
    // one sender + one actor per host
    expect(flow.actors.map((a) => a.id)).toEqual(["client", "auth", "orders", "graph", "legacy"]);
    expect(flow.actors.find((a) => a.id === "auth")?.kind).toBe("idp");
    expect(flow.actors.find((a) => a.id === "orders")?.label).toBe("orders.example.com");
    expect(parsed.flow.steps).toHaveLength(10); // request + response per item
  });

  it("auth, bodies, scripts and examples are carried over", () => {
    const { flow } = viaText(generic);
    const s = (id: string) => flow.steps.find((x) => x.id === id)!;
    const token = s("get-token").artefacts![0].value;
    expect(token).toMatch(/^POST \/oauth2\/token HTTP\/1\.1\nHost: login\.example\.com\nAuthorization: Basic base64\(orders-client:\{\{client_secret\}\}\)/);
    expect(token).toContain("Content-Type: application/x-www-form-urlencoded");
    expect(token).toContain("grant_type=client_credentials&scope=orders%3Aread%20orders%3Awrite");
    expect(token).not.toContain("ignored");
    const res = s("get-token-res");
    expect(res.label).toBe("200 OK");
    expect(res.checks).toEqual(["Status is 200", "has access_token"]);
    expect(res.explain.engineer).toContain("`access_token`");
    expect(res.artefacts?.find((a) => a.kind === "jwt")?.value).toMatch(/^eyJ/);
    const list = s("list-orders");
    expect(list.artefacts![0].value).toContain("Authorization: Bearer {{access_token}}"); // collection auth inherited
    expect(list.artefacts![0].value).not.toContain("X-Off");
    expect(list.explain.new).toBe("Lists the **open** orders for the partner.");
    expect(list.explain.engineer).toContain("saved by *Get token*");
    expect(s("list-orders-res").label).toBe("200"); // no example: the status the test expects
    expect(s("upload-invoice").artefacts![0].value).toContain("file=<file invoice.pdf>");
    expect(s("search-graphql").artefacts![0].value).toContain("X-Api-Key: {{api_key}}");
    expect(s("search-graphql").artefacts![0].value).toContain('"query": "{ orders { id } }"');
    expect(s("legacy").label).toBe("GET /ping");
  });

  it.each(flows.map((f) => [f.id, f] as const))("%s: export to Postman and back gives a valid flow", (_id, f) => {
    const { requests } = toPostman(f);
    if (!requests) return expect(() => fromPostman(toPostman(f).collection)).toThrow(/no requests/);
    const { flow, parsed } = viaText(toPostman(f).collection);
    expect(parsed.errors).toEqual([]);
    expect(validateFlow(parsed.flow)).toEqual([]);
    // actor names survive the round trip (the export describes variables as "Name (Role)")
    const names = new Set(f.actors.map((a) => a.label));
    for (const a of flow.actors) expect(names.has(a.label) || a.label === "Client").toBe(true);
    // a party that is called and also calls others is one actor
    expect(new Set(flow.actors.map((a) => a.label)).size).toBe(flow.actors.length);
    expect(flow.steps.every((st) => !/^\d{2} /.test(st.title))).toBe(true);
  });

  it("OIDC round trip: same actors, the backend stays an app, answers keep their titles", () => {
    const f = flows.find((x) => x.id === "oidc-code-pkce")!;
    const { flow } = viaText(toPostman(f).collection);
    expect(flow.actors.map((a) => [a.label, a.kind])).toEqual(f.actors.map((a) => [a.label, a.kind]));
    expect(flow.steps[0].title).toBe(f.steps[0].title);
    expect(flow.steps[1].title).toBe(f.steps.find((st) => st.kind === "redirect")!.title);
  });

  it("long collections are cut at the limit, with a note", () => {
    const item = Array.from({ length: MAX_IMPORTED_REQUESTS + 5 }, (_, i) => ({ name: `r${i}`, request: { method: "GET", url: "https://api.example.com/x" } }));
    const { report } = fromPostman({ info: { name: "big" }, item });
    expect(report.requests).toBe(MAX_IMPORTED_REQUESTS);
    expect(report.notes[0]).toContain(`first ${MAX_IMPORTED_REQUESTS}`);
  });

  it("hostile values stay data", () => {
    const c = {
      info: { name: "x" },
      item: [{ name: "a\nstep evil: x -> y: z", request: { method: "GET", url: "https://api.example.com/p\n|injected", header: [{ key: "X-A", value: "1\nstep x: a -> b: c" }] } }],
      variable: [{ key: "u", value: "y", description: "Name: [evil] (Role]" }],
    };
    const { parsed } = viaText(c);
    expect(parsed.errors).toEqual([]);
    expect(parsed.flow.steps).toHaveLength(2);
  });

  it("detection: Postman vs flowscope JSON vs junk", () => {
    expect(isPostmanCollection(generic)).toBe(true);
    expect(isPostmanCollection({ actors: [], steps: [] })).toBe(false);
    expect(importAny(JSON.stringify(generic)).postman?.requests).toBe(5);
    expect(() => importAny('{"hello":1}')).toThrow(/neither/);
    expect(() => fromPostman({ info: { name: "e" }, item: [] })).toThrow(/no requests/);
  });

  describe("round trip through Postman with the embedded flow", () => {
    async function exported(text: string) {
      return toPostman(previewable(parseFlow(text).flow), { source: await encodeShare(text) }).collection;
    }

    it.each<[string, string]>([["the builder starter flow", TEMPLATE], ...flows.map((f): [string, string] => [f.id, serializeFlow(f)])])("%s comes back exactly", async (_n, text) => {
      const col = await exported(text);
      if (!toPostman(parseFlow(text).flow).requests) return; // nothing HTTP to export
      // as if saved and exported again by Postman: plain JSON, extra fields added
      const resaved = JSON.parse(JSON.stringify(col));
      for (const v of resaved.variable) v.type = "string";
      const r = await importFull(JSON.stringify(resaved));
      expect(r.restored).toBe("exact");
      expect(r.text).toBe(text);
    });

    it("pointing base URLs at a test environment is not an edit", async () => {
      const col = await exported(TEMPLATE);
      for (const v of col.variable) if (v.key.endsWith("_base_url")) v.value = "http://localhost:8080";
      expect((await importFull(JSON.stringify(col))).restored).toBe("exact");
    });

    it("requests edited in Postman: rebuilt from them, original offered", async () => {
      const col = await exported(TEMPLATE);
      const first = col.item.flatMap((x) => ("request" in x ? [x] : x.item))[0];
      first.request.header.push({ key: "X-Tenant", value: "partner-7" });
      const r = await importFull(JSON.stringify(col));
      expect(r.restored).toBe("changed");
      expect(r.original).toBe(TEMPLATE);
      expect(r.text).toContain("X-Tenant: partner-7");
    });

    it("a damaged embedded flow falls back to the requests", async () => {
      const col = await exported(TEMPLATE);
      col.variable.find((v) => v.key === "flowscope_source")!.value = "AAAAAAAAAAAAAAAA";
      const r = await importFull(JSON.stringify(col));
      expect(r.restored).toBeUndefined();
      expect(r.postman?.notes[0]).toContain("could not be read");
    });
  });
});
