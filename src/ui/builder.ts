import type { Flow } from "../model";
import { parseFlow, serializeFlow, TEMPLATE } from "../lib/dsl";
import { escapeHtml } from "../lib/markup";
import { applyScenario } from "../lib/scenario";
import { encodeShare } from "../lib/share";
import { drafts } from "../lib/store";
import { validateFlow } from "../lib/validate";
import { Player } from "./player";

export interface BuilderView {
  handleKey(k: string): boolean;
  destroy(): void;
}

export interface BuilderHooks {
  navigate(hash: string, replace?: boolean): void;
  /** Sidebar shows drafts: refresh it after saving, renaming or deleting. */
  draftsChanged(): void;
  present(on: boolean): void;
}

/** Long share links get cut off by some chat tools and email clients. */
const LONG_LINK = 8000;

/** Breaks that cannot be applied (e.g. insert after a missing step) are left out of the preview. */
export function previewable(flow: Flow): Flow {
  const breaks = (flow.breaks ?? []).filter((b) => {
    try {
      applyScenario(flow, b.id);
      return true;
    } catch {
      return false;
    }
  });
  return { ...flow, breaks };
}

export function draftTitle(text: string): string {
  return parseFlow(text).flow.title || "Untitled flow";
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Accepts the text format, or a flow as JSON (converted to the text format). */
export function importText(raw: string): string {
  const t = raw.trim();
  if (!t.startsWith("{")) return raw;
  const f = JSON.parse(t) as Flow;
  if (!f || !Array.isArray(f.actors) || !Array.isArray(f.steps)) throw new Error("this JSON is not a flowscope flow (no actors or steps)");
  return serializeFlow(f);
}

export function renderBuilder(main: HTMLElement, flows: Flow[], draftId: string | undefined, hooks: BuilderHooks): BuilderView {
  let draft = draftId ? drafts.get(draftId) : drafts.all()[0];
  if (!draft) {
    draft = { id: drafts.newId(), text: TEMPLATE, updated: Date.now() };
    drafts.save(draft);
    hooks.draftsChanged();
  }
  if (draft.id !== draftId) hooks.navigate(`#/builder/${draft.id}`, true);
  const id = draft.id;

  const draftOptions = () =>
    drafts
      .all()
      .map((d) => `<option value="${escapeHtml(d.id)}" ${d.id === id ? "selected" : ""}>${escapeHtml(draftTitle(d.text))}</option>`)
      .join("");

  main.innerHTML = `
    <section class="intro">
      <p class="eyebrow">Flow builder · for architects</p>
      <h1>Build your own flow for a demo</h1>
      <p class="summary">Describe your own architecture in a few lines of text and get the same step-by-step player: explanation levels, checks, real artefacts and <em>break it</em> scenarios. Drafts stay in this browser; nothing is uploaded.</p>
    </section>
    <div class="bld-bar" role="toolbar" aria-label="Flow builder">
      <label class="bld-drafts"><span>Draft</span><select id="bld-drafts">${draftOptions()}</select></label>
      <button type="button" data-b="new">New</button>
      <label class="bld-from"><span class="sr">Start from a built-in flow</span><select id="bld-from"><option value="">Copy a built-in flow…</option>${flows
        .map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.title)}</option>`)
        .join("")}</select></label>
      <span class="bld-sep" aria-hidden="true"></span>
      <button type="button" data-b="present" class="primary">▶ Present</button>
      <button type="button" data-b="open">Open full view</button>
      <button type="button" data-b="share">Copy share link</button>
      <button type="button" data-b="export">Export</button>
      <label class="btn-like"><input type="file" id="bld-import" accept=".flow,.txt,.json,text/plain,application/json" class="sr">Import</label>
      <button type="button" data-b="delete" class="danger">Delete</button>
    </div>
    <p class="bld-share" id="bld-share" hidden></p>
    <div class="bld-grid">
      <div class="bld-edit">
        <label for="bld-text" class="sr">Flow definition</label>
        <textarea id="bld-text" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off">${escapeHtml(draft.text)}</textarea>
        <div id="bld-errors" class="bld-errors" role="status" aria-live="polite"></div>
        <details class="bld-help">
          <summary>Syntax reference</summary>
          <pre class="raw">title: …            flow: id      category: …     level: basics | intermediate | advanced
summary: …          where: …      ref: Label | https://…

actor &lt;id&gt;: &lt;name&gt; [&lt;kind&gt;] &lt;role&gt;
  kinds: user browser app idp api service store policy device attacker

step &lt;id&gt;: &lt;from&gt; &lt;arrow&gt; &lt;to&gt;: &lt;arrow label&gt;
  arrows: -&gt; request   --&gt; response   ~&gt; redirect   =&gt; human action
  same actor on both sides = internal check
  title: …   new: …   engineer: …   security: …
  check: …   (one per line)        ref: Label | https://…
  artefact &lt;http|jwt|url|json|xml|text&gt;: &lt;label&gt;
    | content line (repeat)
    field &lt;name&gt;: explanation

break &lt;id&gt;: &lt;title&gt;      (everything after the first break belongs to breaks)
  change: …   outcome: …   fix: …   ref: …
  remove &lt;step id&gt;: &lt;exact check text&gt;
  actor &lt;id&gt;: &lt;name&gt; [attacker] &lt;role&gt;
  after &lt;step id | @start&gt;:
    step …   (attack steps)</pre>
          <p>Text supports <code>\`code\`</code>, <code>**bold**</code>, <code>*italic*</code> and <code>[[glossary term]]</code>. A <code>jwt</code> artefact is decoded and every claim shown; a <code>url</code> artefact is split into parameters.</p>
        </details>
      </div>
      <div class="bld-preview" id="bld-preview" role="region" aria-label="Preview"></div>
    </div>`;

  const ta = main.querySelector<HTMLTextAreaElement>("#bld-text")!;
  const errBox = main.querySelector<HTMLElement>("#bld-errors")!;
  const previewEl = main.querySelector<HTMLElement>("#bld-preview")!;
  let player: Player | undefined;
  let lastTitle = draftTitle(draft.text);

  function refresh() {
    const { flow, errors } = parseFlow(ta.value);
    const problems = validateFlow(flow);
    errBox.innerHTML =
      errors.length || problems.length
        ? `<p class="bld-err-head">${errors.length + problems.length} problem${errors.length + problems.length === 1 ? "" : "s"}</p><ul>${errors
            .map((e) => `<li><button type="button" class="linkish" data-line="${e.line}">line ${e.line}</button> ${escapeHtml(e.message)}</li>`)
            .join("")}${problems.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>`
        : `<p class="bld-ok">✓ No problems. Press <strong>Present</strong> for full screen.</p>`;
    if (!flow.actors.length || !flow.steps.length) {
      player?.destroy();
      player = undefined;
      previewEl.innerHTML = `<p class="bld-empty">Add at least one <code>actor</code> and one <code>step</code> to see the preview.</p>`;
      return;
    }
    const f = previewable(flow);
    if (!player) {
      previewEl.innerHTML = "";
      player = new Player(previewEl, f, { idPrefix: "bp" });
      player.render();
    } else player.show(f, player.scenario, player.step);
  }

  let saveTimer: number | undefined;
  ta.addEventListener("input", () => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      drafts.save({ id, text: ta.value, updated: Date.now() });
      refresh();
      const t = draftTitle(ta.value);
      if (t !== lastTitle) {
        lastTitle = t;
        main.querySelector("#bld-drafts")!.innerHTML = draftOptions();
        hooks.draftsChanged();
      }
    }, 250);
  });

  let deleted = false;
  function flush() {
    window.clearTimeout(saveTimer);
    if (deleted || drafts.get(id)?.text === ta.value) return;
    drafts.save({ id, text: ta.value, updated: Date.now() });
  }

  function newDraft(text: string) {
    flush();
    const d = { id: drafts.newId(), text, updated: Date.now() };
    drafts.save(d);
    hooks.draftsChanged();
    hooks.navigate(`#/builder/${d.id}`);
  }

  errBox.addEventListener("click", (e) => {
    const line = Number((e.target as HTMLElement).closest<HTMLElement>("[data-line]")?.dataset.line);
    if (!line) return;
    const lines = ta.value.split("\n");
    const start = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
    ta.focus();
    ta.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  });

  main.querySelector("#bld-drafts")!.addEventListener("change", (e) => {
    flush();
    hooks.navigate(`#/builder/${(e.target as HTMLSelectElement).value}`);
  });
  main.querySelector("#bld-from")!.addEventListener("change", (e) => {
    const f = flows.find((x) => x.id === (e.target as HTMLSelectElement).value);
    if (f) newDraft(serializeFlow({ ...f, id: `${f.id}-copy`, title: `${f.title} (copy)`, category: "My flows" }));
  });
  main.querySelector("#bld-import")!.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      if (file.size > 512 * 1024) throw new Error("the file is larger than 512 KB");
      newDraft(importText(await file.text()));
    } catch (err) {
      errBox.innerHTML = `<p class="bld-err-head">Import failed: ${escapeHtml((err as Error).message)}</p>`;
    }
  });

  main.querySelector(".bld-bar")!.addEventListener("click", async (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-b]")?.dataset.b;
    if (!b) return;
    const shareBox = main.querySelector<HTMLElement>("#bld-share")!;
    if (b === "new") newDraft(TEMPLATE);
    else if (b === "open" || b === "present") {
      flush();
      hooks.navigate(`#/my/${id}`);
      if (b === "present") hooks.present(true);
    } else if (b === "export") {
      flush();
      download(`${parseFlow(ta.value).flow.id}.flow`, ta.value);
    } else if (b === "delete") {
      if (!confirm(`Delete the draft "${draftTitle(ta.value)}"? This cannot be undone (export it first if you want to keep it).`)) return;
      window.clearTimeout(saveTimer);
      deleted = true;
      drafts.remove(id);
      hooks.draftsChanged();
      const next = drafts.all()[0];
      hooks.navigate(next ? `#/builder/${next.id}` : "#/builder");
    } else if (b === "share") {
      flush();
      const url = `${location.origin}${location.pathname}#/s/${await encodeShare(ta.value)}`;
      let copied = false;
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        /* clipboard blocked: the link is shown below for manual copying */
      }
      shareBox.hidden = false;
      shareBox.innerHTML = `${copied ? "Link copied." : "Copy this link:"} The whole flow is inside the link itself (after the <code>#</code>, which browsers never send to a server). Anyone with the link can view it.${
        url.length > LONG_LINK ? ` <strong>This link is ${url.length.toLocaleString("en")} characters long:</strong> some chat tools cut long links, so use <em>Export</em> to send the file instead.` : ""
      }<input type="text" readonly aria-label="Share link" value="${escapeHtml(url)}">`;
      shareBox.querySelector("input")!.select();
    }
  });

  refresh();

  return {
    // Arrow keys move the preview only when focus is not in the editor (main ignores keys in textareas).
    handleKey: (k) => (k === "b" ? false : player?.handleKey(k) ?? false),
    destroy() {
      flush();
      player?.destroy();
    },
  };
}
