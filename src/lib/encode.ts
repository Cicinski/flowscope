// Small encoding helpers that work the same in the browser and in Node (tests).

const enc = new TextEncoder();
const dec = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function base64(text: string): string {
  return bytesToBase64(enc.encode(text));
}

export function unbase64(b64: string): string {
  return dec.decode(base64ToBytes(b64.replace(/\s+/g, "")));
}

export function base64url(text: string): string {
  return base64(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unbase64url(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  return unbase64(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
}

/**
 * Builds a compact JWS for teaching. The signature segment is a fixed placeholder:
 * the UI says so, because sample tokens must never be mistaken for valid ones.
 */
export function sampleJwt(header: object, payload: object): string {
  const sig = base64url("example-signature-not-valid").slice(0, 43);
  return `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}.${sig}`;
}

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signature: string;
}

export function decodeJwt(token: string): DecodedJwt {
  const parts = token.trim().split(".");
  if (parts.length !== 3) throw new Error(`a JWS has 3 parts separated by dots, this has ${parts.length}`);
  return {
    header: JSON.parse(unbase64url(parts[0])),
    payload: JSON.parse(unbase64url(parts[1])),
    signature: parts[2],
  };
}

/** Splits a URL's query string into ordered [name, value] pairs (values URL-decoded). */
export function queryParams(url: string): [string, string][] {
  const q = url.includes("?") ? url.slice(url.indexOf("?") + 1) : url;
  return q
    .split("&")
    .filter(Boolean)
    .map((kv) => {
      const i = kv.indexOf("=");
      const k = i < 0 ? kv : kv.slice(0, i);
      const v = i < 0 ? "" : kv.slice(i + 1);
      return [decodeURIComponent(k), decodeURIComponent(v.replace(/\+/g, " "))];
    });
}

/** Unix time used in all sample tokens: 2026-11-27T09:15:00Z. */
export const T0 = 1795770900;

export function isoAt(unix: number): string {
  return new Date(unix * 1000).toISOString().replace(".000", "");
}
