import "./styles.css";
import "./builder.css";
import { categoryOrder, flows } from "./flows";
import { parseFlow, serializeFlow, TEMPLATE } from "./lib/dsl";
import { escapeHtml } from "./lib/markup";
import { SOURCE_VAR, toPostman } from "./lib/postman";
import { encodeShare } from "./lib/share";
import { drafts, store } from "./lib/store";
import { validateFlow } from "./lib/validate";
import { download, draftTitle, importFull, LONG_LINK, previewable, type ImportResult } from "./ui/builder";
import { fillGlossary, setupPopover, wireDialog, wireKeys, wireMenus, wireTheme } from "./ui/chrome";
import { Player } from "./ui/player";

/*
 * The flow builder page: an editor on the left, the live player on the right.
 * Address: builder/#/<draft id>. Drafts live in this browser's localStorage only.
 */

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const ta = $<HTMLTextAreaElement>("#bld-text");
const gutter = $("#st-gutter");
const statusEl = $("#bld-status");
const problemsEl = $("#bld-errors");
const previewEl = $("#bld-preview");
const draftSelect = $<HTMLSelectElement>("#bld-drafts");

let id = "";
let player: Player | undefined;
let saveTimer: number | undefined;
let saved = true;
let deleted = false;
let problemLines = new Set<number>();
let problemCount = 0;
let problemsOpen = store.get("builder.problems") !== "closed";

// ---------- drafts

function idFromHash(): string | undefined {
  return location.hash.match(/^#\/([\w-]+)/)?.[1];
}

function load(want: string | undefined) {
  let d = want ? drafts.get(want) : drafts.all()[0];
  if (!d) {
    d = { id: drafts.newId(), text: TEMPLATE, updated: Date.now() };
    drafts.save(d);
  }
  id = d.id;
  deleted = false;
  saved = true;
  if (idFromHash() !== id) history.replaceState(null, "", `#/${id}`);
  ta.value = d.text;
  ta.setSelectionRange(0, 0);
  ta.scrollTop = 0;
  player?.destroy();
  player = undefined;
  renderDrafts();
  refresh();
}

function flush() {
  window.clearTimeout(saveTimer);
  if (deleted || drafts.get(id)?.text === ta.value) return;
  drafts.save({ id, text: ta.value, updated: Date.now() });
  saved = true;
}

function open(next: string) {
  flush();
  if (next === id) return;
  location.hash = `#/${next}`; // hashchange loads it, and Back returns to the previous draft
}

function newDraft(text: string) {
  flush();
  const d = { id: drafts.newId(), text, updated: Date.now() };
  drafts.save(d);
  open(d.id);
}

function renderDrafts() {
  draftSelect.innerHTML = drafts
    .all()
    .map((d) => `<option value="${escapeHtml(d.id)}" ${d.id === id ? "selected" : ""}>${escapeHtml(draftTitle(d.text))}</option>`)
    .join("");
  document.title = `${draftTitle(ta.value)} · Flow builder · flowscope`;
  $<HTMLAnchorElement>("#open-full").href = `../#/my/${id}`;
}

// ---------- editor: gutter, problems, status

function renderGutter() {
  const n = ta.value.split("\n").length;
  let out = "";
  for (let i = 1; i <= n; i++) out += problemLines.has(i) ? `<span class="bad">${i}</span>\n` : `${i}\n`;
  gutter.innerHTML = out;
  gutter.scrollTop = ta.scrollTop;
}

function cursorPos(): string {
  const before = ta.value.slice(0, ta.selectionStart);
  const line = before.split("\n").length;
  return `Ln ${line}, Col ${before.length - before.lastIndexOf("\n")}`;
}

function renderStatus() {
  const state = saved ? "Saved in this browser" : "Editing…";
  const probs = problemCount
    ? `<button type="button" class="st-probs bad" aria-expanded="${problemsOpen}" aria-controls="bld-errors">✕ ${problemCount} problem${problemCount === 1 ? "" : "s"}</button>`
    : `<span class="st-probs ok">✓ No problems</span>`;
  statusEl.innerHTML = `${probs}<span class="st-pos">${cursorPos()}</span><span class="st-saved">${state}</span>`;
  problemsEl.hidden = !problemCount || !problemsOpen;
}

function goToLine(line: number) {
  const lines = ta.value.split("\n");
  const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
  ta.focus();
  ta.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
  ta.scrollTop = Math.max(0, (line - 4) * lh);
}

function refresh() {
  const { flow, errors } = parseFlow(ta.value);
  const problems = validateFlow(flow);
  problemLines = new Set(errors.map((e) => e.line));
  problemCount = errors.length + problems.length;
  problemsEl.innerHTML = `<ul>${errors
    .map((e) => `<li><button type="button" class="st-line" data-line="${e.line}">Line ${e.line}</button>${escapeHtml(e.message)}</li>`)
    .join("")}${problems.map((p) => `<li><span class="st-line">Flow</span>${escapeHtml(p)}</li>`).join("")}</ul>`;
  renderGutter();
  renderStatus();

  if (!flow.actors.length || !flow.steps.length) {
    player?.destroy();
    player = undefined;
    previewEl.innerHTML = `<div class="st-empty"><p><strong>Nothing to preview yet.</strong></p><p>Add at least one <code>actor</code> and one <code>step</code>, or start from a built-in flow with <em>New</em>.</p></div>`;
    return;
  }
  const f = previewable(flow);
  if (!player) {
    previewEl.innerHTML = "";
    player = new Player(previewEl, f, { idPrefix: "bp" });
    player.render();
  } else player.show(f, player.scenario, player.step);
}

ta.addEventListener("input", () => {
  saved = false;
  renderGutter();
  renderStatus();
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const before = draftTitle(drafts.get(id)?.text ?? "");
    flush();
    refresh();
    if (draftTitle(ta.value) !== before) renderDrafts();
  }, 250);
});
ta.addEventListener("scroll", () => {
  gutter.scrollTop = ta.scrollTop;
});
for (const ev of ["keyup", "click", "select"]) ta.addEventListener(ev, () => (statusEl.querySelector(".st-pos")!.textContent = cursorPos()));

// Tab indents (two spaces). Escape first lets Tab move focus out again, so the editor is never a keyboard trap.
let tabEscapes = false;
ta.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    tabEscapes = true;
    return;
  }
  if (e.key === "Tab" && !tabEscapes && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    document.execCommand("insertText", false, "  "); // keeps the browser's undo history
  }
  tabEscapes = false;
});

statusEl.addEventListener("click", (e) => {
  if (!(e.target as Element).closest(".st-probs.bad")) return;
  problemsOpen = !problemsOpen;
  store.set("builder.problems", problemsOpen ? "open" : "closed");
  renderStatus();
});
problemsEl.addEventListener("click", (e) => {
  const line = Number((e.target as HTMLElement).closest<HTMLElement>("[data-line]")?.dataset.line);
  if (line) goToLine(line);
});

// ---------- toolbar and menus

draftSelect.addEventListener("change", () => open(draftSelect.value));

$("#new-menu").innerHTML =
  `<button type="button" role="menuitem" data-new="">Blank starter flow</button><button type="button" role="menuitem" data-new="@postman">From a Postman collection…</button><hr><p class="menu-head">Copy a built-in flow</p>` +
  categoryOrder
    .map((cat) => {
      const list = flows.filter((f) => f.category === cat);
      return list.length
        ? `<p class="menu-cat">${escapeHtml(cat)}</p>${list.map((f) => `<button type="button" role="menuitem" data-new="${escapeHtml(f.id)}">${escapeHtml(f.title)}</button>`).join("")}`
        : "";
    })
    .join("");
$("#new-menu").addEventListener("click", (e) => {
  const b = (e.target as Element).closest<HTMLElement>("[data-new]");
  if (!b) return;
  if (b.dataset.new === "@postman") {
    importInput.click();
    return;
  }
  const f = flows.find((x) => x.id === b.dataset.new);
  newDraft(f ? serializeFlow({ ...f, id: `${f.id}-copy`, title: `${f.title} (copy)`, category: "My flows" }) : TEMPLATE);
});

const importInput = $<HTMLInputElement>("#bld-import");
importInput.closest("label")!.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    importInput.click();
  }
});
importInput.addEventListener("change", () => {
  const file = importInput.files?.[0];
  importInput.value = "";
  if (file) void importFile(file);
});

/** A .flow text file, a flowscope flow as JSON, or a Postman collection (v2.0 / v2.1). */
async function importFile(file: File) {
  try {
    // Postman collections with saved responses get large; the import keeps at most a few KB per message.
    if (file.size > 8 * 1024 * 1024) throw new Error("the file is larger than 8 MB");
    const result = await importFull(await file.text());
    if (!result.postman && result.text.length > 512 * 1024) throw new Error("the flow is larger than 512 KB");
    newDraft(result.text);
    if (result.postman) showImportReport(file.name, result);
  } catch (err) {
    alert(`Import failed: ${(err as Error).message}`);
  }
}

// Drop a file on the editor to import it.
const code = $(".st-code");
code.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  code.classList.add("drop");
});
code.addEventListener("dragleave", () => code.classList.remove("drop"));
code.addEventListener("drop", (e) => {
  code.classList.remove("drop");
  const file = e.dataTransfer?.files[0];
  if (!file) return;
  e.preventDefault();
  void importFile(file);
});

document.querySelector(".st-editor .menu-pop:not(#new-menu)")!.addEventListener("click", (e) => {
  const b = (e.target as Element).closest<HTMLElement>("[data-b]")?.dataset.b;
  if (b === "export") {
    flush();
    download(`${parseFlow(ta.value).flow.id || "flow"}.flow`, ta.value);
  } else if (b === "postman") void exportPostman();
  else if (b === "duplicate") newDraft(ta.value);
  else if (b === "delete") {
    if (!confirm(`Delete the draft "${draftTitle(ta.value)}"? This cannot be undone (export it first if you want to keep it).`)) return;
    window.clearTimeout(saveTimer);
    deleted = true;
    drafts.remove(id);
    const next = drafts.all()[0];
    history.replaceState(null, "", next ? `#/${next.id}` : "#/");
    load(next?.id);
  }
});

$("#open-full").addEventListener("click", flush);

// ---------- Postman export

const postmanDlg = $<HTMLDialogElement>("#postman-dlg");
wireDialog(null, postmanDlg);

function showImportReport(name: string, result: ImportResult) {
  const r = result.postman!;
  $("#postman-title").textContent = "Imported from Postman";
  const notes = r.notes.length ? `<h3>Notes</h3><ul>${r.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>` : "";
  if (result.restored === "exact") {
    $("#postman-body").innerHTML = `
      <p class="st-done">✓ <code>${escapeHtml(name)}</code> was exported by flowscope: the original flow was restored exactly, as a new draft.</p>
      <p>Everything a collection cannot hold came back with it: steps that are not HTTP, internal checks, explanations, artefacts and break-it scenarios. Base URLs you changed in Postman do not affect the flow.</p>`;
  } else {
    $("#postman-body").innerHTML = `
      <p class="st-done">✓ <code>${escapeHtml(name)}</code> is now a draft: <strong>${r.requests} request${r.requests === 1 ? "" : "s"}</strong> between ${r.actors} actors (the sender, plus one per host).</p>
      ${
        result.restored === "changed"
          ? `<div class="st-warn"><p><strong>The requests were changed in Postman</strong> after flowscope exported them, so this draft was rebuilt from the requests as they are now. Steps that are not HTTP, explanations and break-it scenarios are not in it.</p><button type="button" class="primary" id="restore-original">Use the original flowscope flow instead</button></div>`
          : ""
      }
      <p>Each request is a step with the full HTTP message; its saved example (or the status its test expects) is the answer. Test names became the checks, tokens in requests and responses can be decoded, and variables that a script saves for later requests are pointed out.</p>
      <p>What a collection cannot say is <em>why</em>: edit each step's <code>new:</code> and <code>engineer:</code> lines to explain it, rename actors (a host name is a poor actor name), and add <code>break</code> scenarios for the demo.</p>
      ${notes}`;
    $("#postman-body").querySelector("#restore-original")?.addEventListener("click", () => {
      ta.value = result.original!;
      ta.dispatchEvent(new Event("input"));
      flush();
      refresh();
      renderDrafts();
      postmanDlg.close();
    });
  }
  postmanDlg.showModal();
}

async function exportPostman() {
  $("#postman-title").textContent = "Postman collection";
  flush();
  const flow = previewable(parseFlow(ta.value).flow);
  // The full flow travels inside the collection, so importing it back restores everything.
  const { collection, requests, skipped } = toPostman(flow, { source: await encodeShare(ta.value) });
  const file = `${flow.id || "flow"}.postman_collection.json`;
  const list = (items: string[]) => `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  const skippedHtml = skipped.length
    ? `<h3>Left out (not HTTP)</h3>${list(skipped.map((s) => `<code>${escapeHtml(s.label)}</code>`))}`
    : "";
  if (!requests) {
    $("#postman-body").innerHTML = `<p><strong>Nothing to export.</strong> A step becomes a Postman request when it is a <code>-&gt;</code> request whose arrow label starts with an HTTP method (<code>GET /orders</code>), or that has an <code>http</code> artefact with a request line.</p>${skippedHtml}`;
    postmanDlg.showModal();
    return;
  }
  download(file, JSON.stringify(collection, null, 2), "application/json");
  const folders = collection.item.filter((x) => !("request" in x)).length;
  $("#postman-body").innerHTML = `
    <p class="st-done">✓ Downloaded <code>${escapeHtml(file)}</code>: <strong>${requests} request${requests === 1 ? "" : "s"}</strong>${folders ? ` in ${folders} folders (the flow, plus one per break-it scenario)` : ""}.</p>
    <p>In Postman: <strong>Import</strong>, then drop the file in. Each request carries the step's explanation and what the receiver must check; the expected status code is a test, and the example response is saved with it.</p>
    <h3>Point it at your environment</h3>
    <p>Change these collection variables (Collection → Variables). The values are the flow's examples:</p>
    <div class="table-scroll"><table class="fields"><tbody>${collection.variable
      .filter((v) => v.key !== SOURCE_VAR)
      .map((v) => `<tr><th><code>${escapeHtml(v.key)}</code></th><td><code>${escapeHtml(v.value)}</code><div class="why">${escapeHtml(v.description ?? "")}</div></td></tr>`)
      .join("")}</tbody></table></div>
    <p class="muted">The collection also carries the whole flow in the <code>${SOURCE_VAR}</code> variable, so importing it back into flowscope restores everything, including the steps that are not HTTP.</p>
    <p class="muted">Codes, tokens and credentials in the requests are the flow's example values: replace them with your own test values. Run break-it folders only against a test environment you own.</p>
    ${skippedHtml}`;
  postmanDlg.showModal();
}

// ---------- share

const shareDlg = $<HTMLDialogElement>("#share-dlg");
const shareUrl = $<HTMLInputElement>("#share-url");
wireDialog(null, shareDlg);
$("#share-btn").addEventListener("click", async () => {
  flush();
  const url = `${new URL("../", location.href).href}#/s/${await encodeShare(ta.value)}`;
  shareUrl.value = url;
  $("#share-note").innerHTML =
    url.length > LONG_LINK
      ? `<strong>This link is ${url.length.toLocaleString("en")} characters long.</strong> Some chat tools cut long links; use <em>File → Export</em> to send the file instead.`
      : `${url.length.toLocaleString("en")} characters.`;
  $("#share-copy").textContent = "Copy";
  shareDlg.showModal();
  shareUrl.select();
});
$("#share-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    $("#share-copy").textContent = "Copied ✓";
  } catch {
    shareUrl.select();
    $("#share-copy").textContent = "Press Ctrl+C";
  }
});

// ---------- resizable split

const work = $("#st-work");
const split = $("#st-split");
function setSplit(pct: number) {
  pct = Math.min(70, Math.max(25, pct));
  work.style.setProperty("--split", `${pct}%`);
  split.setAttribute("aria-valuenow", String(Math.round(pct)));
  store.set("builder.split", String(Math.round(pct)));
}
setSplit(Number(store.get("builder.split")) || 42);
split.setAttribute("aria-valuemin", "25");
split.setAttribute("aria-valuemax", "70");
split.addEventListener("pointerdown", (e) => {
  split.setPointerCapture(e.pointerId);
  document.body.classList.add("dragging");
  const move = (ev: PointerEvent) => {
    const r = work.getBoundingClientRect();
    setSplit(((ev.clientX - r.left) / r.width) * 100);
  };
  const up = () => {
    split.removeEventListener("pointermove", move);
    document.body.classList.remove("dragging");
  };
  split.addEventListener("pointermove", move);
  split.addEventListener("pointerup", up, { once: true });
});
split.addEventListener("keydown", (e) => {
  const cur = Number(split.getAttribute("aria-valuenow"));
  if (e.key === "ArrowLeft") setSplit(cur - 3);
  else if (e.key === "ArrowRight") setSplit(cur + 3);
  else return;
  e.preventDefault();
});

// ---------- presentation mode

const presenting = () => document.body.classList.contains("present");
function setPresent(on: boolean) {
  if (on) flush();
  document.body.classList.toggle("present", on);
  $("#present-btn").setAttribute("aria-pressed", String(on));
  if (on) previewEl.focus({ preventScroll: true });
}
$("#present-btn").addEventListener("click", () => setPresent(!presenting()));
$("#exit-present").addEventListener("click", () => setPresent(false));

// ---------- page furniture

wireMenus();
wireKeys({ present: presenting, setPresent, handle: (k) => player?.handleKey(k) ?? false });
setupPopover();
fillGlossary($("#glossary-list"));
wireDialog($("#glossary-btn"), $<HTMLDialogElement>("#glossary-dlg"));
wireDialog($("#keys-btn"), $<HTMLDialogElement>("#keys-dlg"));
wireDialog($("#syntax-btn"), $<HTMLDialogElement>("#syntax-dlg"));
wireTheme($("#theme-btn"));

window.addEventListener("hashchange", () => {
  const want = idFromHash();
  if (want && want !== id) {
    flush();
    load(want);
  }
});
window.addEventListener("pagehide", flush);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());

load(idFromHash());
