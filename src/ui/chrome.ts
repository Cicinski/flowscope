import { glossary, lookup } from "../glossary";
import { escapeHtml, renderMarkup } from "../lib/markup";
import { store } from "../lib/store";
import { DEPTHS, depth } from "./player";

/* Page furniture shared by the viewer (index.html) and the flow builder (builder/index.html). */

/** Glossary terms in explanations open a small popover on click. Needs a `#popover` element. */
export function setupPopover() {
  const pop = document.querySelector<HTMLElement>("#popover")!;
  document.addEventListener("click", (e) => {
    const term = (e.target as Element).closest<HTMLElement>(".term");
    if (!term) {
      if (!(e.target as Element).closest("#popover")) pop.hidden = true;
      return;
    }
    const entry = lookup(term.dataset.term ?? "");
    if (!entry) return;
    pop.innerHTML = `<strong>${escapeHtml(entry.term)}</strong><p>${renderMarkup(entry.text)}</p>`;
    pop.hidden = false;
    const r = term.getBoundingClientRect();
    const w = Math.min(340, window.innerWidth - 32);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.min(Math.max(16, r.left + window.scrollX), window.scrollX + window.innerWidth - w - 16)}px`;
    pop.style.top = `${r.bottom + window.scrollY + 8}px`;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") pop.hidden = true;
  });
}

export function fillGlossary(list: HTMLElement) {
  list.innerHTML = Object.entries(glossary)
    .sort(([a], [b]) => a.localeCompare(b, "en", { sensitivity: "base" }))
    .map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${renderMarkup(v)}</dd>`)
    .join("");
}

/** A button that opens a modal dialog; the dialog closes on its ✕ button or a click on the backdrop. */
export function wireDialog(btn: Element | null, dlg: HTMLDialogElement) {
  btn?.addEventListener("click", () => dlg.showModal());
  dlg.querySelector(".close")?.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
}

export function wireTheme(btn: Element) {
  btn.addEventListener("click", () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    store.set("theme", root.dataset.theme);
  });
}

/**
 * Global player keys. Ignored while typing in a field or while a dialog is open.
 * `p` and Escape toggle presentation mode; anything else goes to `handle`, which returns true if it used the key.
 */
export function wireKeys(opts: { present: () => boolean; setPresent: (on: boolean) => void; handle: (k: string) => boolean }) {
  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    const tag = t.tagName;
    if (e.altKey || e.ctrlKey || e.metaKey || tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA" || t.isContentEditable) return;
    if (document.querySelector("dialog[open]")) return;
    const k = e.key;
    if (k === " " && (tag === "BUTTON" || tag === "SUMMARY")) return;
    if (k === "1" || k === "2" || k === "3") depth.set(DEPTHS[Number(k) - 1].id);
    else if (k === "p") opts.setPresent(!opts.present());
    else if (k === "Escape" && opts.present()) opts.setPresent(false);
    else if (!opts.handle(k)) return;
    e.preventDefault();
  });
}

/** Simple dropdown menus built on <details class="menu">: close on outside click, Escape, or after choosing an item. */
export function wireMenus(root: ParentNode = document) {
  const menus = () => Array.from(root.querySelectorAll<HTMLDetailsElement>("details.menu"));
  document.addEventListener("click", (e) => {
    for (const m of menus()) {
      const inside = m.contains(e.target as Node);
      if (!inside || (e.target as Element).closest("[role=menuitem]")) m.open = false;
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const m of menus())
      if (m.open) {
        m.open = false;
        m.querySelector("summary")?.focus();
      }
  });
}
