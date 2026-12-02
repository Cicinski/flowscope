/** localStorage with a prefix, that never throws (private mode, blocked storage). */
export const store = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(`flowscope.${k}`);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(`flowscope.${k}`, v);
    } catch {
      /* private mode: fine, the app just forgets */
    }
  },
};

export interface Draft {
  id: string;
  text: string;
  updated: number;
}

/** The flow builder's drafts. They live only in this browser. */
export const drafts = {
  all(): Draft[] {
    try {
      const v = JSON.parse(store.get("drafts") ?? "[]");
      return Array.isArray(v) ? v.filter((d) => d && typeof d.id === "string" && typeof d.text === "string") : [];
    } catch {
      return [];
    }
  },
  get(id: string): Draft | undefined {
    return drafts.all().find((d) => d.id === id);
  },
  save(d: Draft) {
    const list = drafts.all().filter((x) => x.id !== d.id);
    list.unshift({ ...d, updated: Date.now() });
    store.set("drafts", JSON.stringify(list));
  },
  remove(id: string) {
    store.set("drafts", JSON.stringify(drafts.all().filter((d) => d.id !== id)));
  },
  newId(): string {
    const b = crypto.getRandomValues(new Uint8Array(6));
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  },
};
