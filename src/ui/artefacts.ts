import type { Artefact } from "../model";
import { decodeJwt, isoAt, queryParams } from "../lib/encode";
import { escapeHtml, renderMarkup } from "../lib/markup";

const TIME_CLAIMS = new Set(["exp", "iat", "nbf", "auth_time"]);

function fieldRows(entries: [string, unknown][], fields: Record<string, string> = {}): string {
  return entries
    .map(([k, v]) => {
      let shown = typeof v === "string" ? v : JSON.stringify(v);
      if (TIME_CLAIMS.has(k) && typeof v === "number") shown += `  (${isoAt(v)})`;
      const note = fields[k];
      return `<tr><th scope="row"><code>${escapeHtml(k)}</code></th><td><code class="val">${escapeHtml(shown)}</code>${
        note ? `<div class="why">${renderMarkup(note)}</div>` : ""
      }</td></tr>`;
    })
    .join("");
}

function table(caption: string, rows: string): string {
  return `<table class="fields"><caption>${caption}</caption><tbody>${rows}</tbody></table>`;
}

function jwt(a: Artefact): string {
  try {
    const d = decodeJwt(a.value);
    const [h, p] = a.value.split(".");
    const raw = `<pre class="raw jwt-raw"><span class="jh">${escapeHtml(h)}</span>.<span class="jp">${escapeHtml(
      p,
    )}</span>.<span class="js">${escapeHtml(d.signature || "")}</span></pre>`;
    const sigNote =
      d.header.alg === "none"
        ? `<p class="sig bad">No signature at all (<code>alg: none</code>). A verifier must reject this.</p>`
        : `<p class="sig">Signature: a sample placeholder, not a real signature. In real life the verifier checks it with the issuer's public key.</p>`;
    return (
      raw +
      `<p class="legend"><span class="jh">header</span> . <span class="jp">payload</span> . <span class="js">signature</span>, each base64url-encoded</p>` +
      table("Header", fieldRows(Object.entries(d.header), a.fields)) +
      table("Payload (claims)", fieldRows(Object.entries(d.payload), a.fields)) +
      sigNote
    );
  } catch (e) {
    return `<pre class="raw">${escapeHtml(a.value)}</pre><p class="sig bad">Could not decode: ${escapeHtml(String(e))}</p>`;
  }
}

function url(a: Artefact): string {
  const base = a.value.split("?")[0];
  const params = queryParams(a.value);
  return (
    `<pre class="raw">${escapeHtml(a.value)}</pre>` +
    `<p class="legend">Endpoint: <code>${escapeHtml(base)}</code></p>` +
    table("Query parameters (URL-decoded)", fieldRows(params, a.fields))
  );
}

function prettyXml(xml: string): string {
  if (xml.includes("\n")) return xml;
  let depth = 0;
  return xml
    .replace(/></g, ">\n<")
    .split("\n")
    .map((line) => {
      if (line.startsWith("</")) depth--;
      const out = "  ".repeat(Math.max(0, depth)) + line;
      if (line.startsWith("<") && !line.startsWith("</") && !line.endsWith("/>") && !line.includes("</")) depth++;
      return out;
    })
    .join("\n");
}

function notes(a: Artefact): string {
  if (!a.fields) return "";
  const rows = Object.entries(a.fields)
    .map(([k, note]) => `<tr><th scope="row"><code>${escapeHtml(k)}</code></th><td><div class="why">${renderMarkup(note)}</div></td></tr>`)
    .join("");
  return table("What the fields mean", rows);
}

export function renderArtefact(a: Artefact): string {
  let body: string;
  switch (a.kind) {
    case "jwt":
      body = jwt(a);
      break;
    case "url":
      body = url(a);
      break;
    case "xml":
      body = `<pre class="raw">${escapeHtml(prettyXml(a.value))}</pre>` + notes(a);
      break;
    default:
      body = `<pre class="raw">${escapeHtml(a.value)}</pre>` + notes(a);
  }
  return `<details class="artefact k-${a.kind}" open><summary><span class="kind">${a.kind.toUpperCase()}</span> ${escapeHtml(a.label)}</summary>${body}</details>`;
}
