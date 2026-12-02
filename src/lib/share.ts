// Share links carry a whole flow in the URL fragment: DEFLATE (raw) + base64url.
// The fragment never reaches a server, so shared flows stay as private as the link itself.

/** Decompressed flows larger than this are refused (protects against decompression bombs in links). */
export const MAX_SHARED_BYTES = 256 * 1024;

function toB64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("the link is damaged (unexpected characters)");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function pump(readable: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error("the shared flow is too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export async function encodeShare(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return toB64url(await pump(stream, Infinity));
}

export async function decodeShare(payload: string): Promise<string> {
  const stream = new Blob([fromB64url(payload) as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(await pump(stream, MAX_SHARED_BYTES));
  } catch (e) {
    throw new Error(e instanceof Error && e.message.includes("too large") ? e.message : "the link is damaged or incomplete");
  }
}
