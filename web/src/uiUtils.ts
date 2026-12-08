/** Pure display / nav / sort helpers used by the SPA (unit-tested). */

export type SettingsSection = "ops" | "portfolio" | "paperless" | "ghostfolio" | "assets";
export type SortDir = "asc" | "desc";
export type SortState = { key: string; dir: SortDir };

export type IdName = { id: number; name: string };

export const SETTINGS_SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: "ops", label: "Wartung" },
  { id: "portfolio", label: "Portfolio" },
  { id: "assets", label: "Assets" },
  { id: "paperless", label: "Paperless" },
  { id: "ghostfolio", label: "Ghostfolio" },
];

const SETTINGS_SECTION_IDS = new Set<string>(SETTINGS_SECTIONS.map((s) => s.id));

export function parseSettingsHash(hash: string): SettingsSection | null {
  const match = hash.match(/^#settings\/([a-z]+)$/i);
  if (!match) return null;
  const id = match[1].toLowerCase();
  return SETTINGS_SECTION_IDS.has(id) ? (id as SettingsSection) : null;
}

export function settingsHash(section: SettingsSection): string {
  return `#settings/${section}`;
}

/** Depot / position deep-link: #/, #/all, #/depot/:id, #/depot/:id/position/:isin, #/position/:isin */
export type PortfolioRoute =
  | { kind: "overview"; accountId: null; positionIsin: null }
  | { kind: "all"; accountId: null; positionIsin: null }
  | { kind: "depot"; accountId: string; positionIsin: null }
  | { kind: "position"; accountId: string | null; positionIsin: string };

export function parsePortfolioHash(hash: string): PortfolioRoute | null {
  const raw = hash.replace(/^#/, "").replace(/^\//, "");
  if (!raw || raw === "overview") {
    return { kind: "overview", accountId: null, positionIsin: null };
  }
  if (raw === "all") {
    return { kind: "all", accountId: null, positionIsin: null };
  }
  if (raw.startsWith("settings/")) return null;

  const depotPos = raw.match(/^depot\/([^/]+)\/position\/([^/]+)$/i);
  if (depotPos) {
    return {
      kind: "position",
      accountId: decodeURIComponent(depotPos[1]),
      positionIsin: decodeURIComponent(depotPos[2]),
    };
  }
  const depot = raw.match(/^depot\/([^/]+)$/i);
  if (depot) {
    return {
      kind: "depot",
      accountId: decodeURIComponent(depot[1]),
      positionIsin: null,
    };
  }
  const pos = raw.match(/^position\/([^/]+)$/i);
  if (pos) {
    return {
      kind: "position",
      accountId: null,
      positionIsin: decodeURIComponent(pos[1]),
    };
  }
  return null;
}

export function portfolioHash(route: PortfolioRoute): string {
  if (route.kind === "overview") return "#/";
  if (route.kind === "all") return "#/all";
  if (route.kind === "depot" && route.accountId) {
    return `#/depot/${encodeURIComponent(route.accountId)}`;
  }
  if (route.kind === "position" && route.positionIsin) {
    if (route.accountId) {
      return `#/depot/${encodeURIComponent(route.accountId)}/position/${encodeURIComponent(route.positionIsin)}`;
    }
    return `#/position/${encodeURIComponent(route.positionIsin)}`;
  }
  return "#/";
}

/** Home-depot allowlist. null means every known depot. */
export function sameAccountSelection(
  draft: string[] | null,
  saved: string[] | null,
  knownIds: string[],
): boolean {
  const known = [...new Set(knownIds)].sort();
  const normalize = (ids: string[] | null) => {
    if (ids == null) return known;
    const picked = [...new Set(ids)].filter((id) => known.includes(id)).sort();
    if (known.length > 0 && picked.length === known.length) return known;
    return picked;
  };
  const left = normalize(draft);
  const right = normalize(saved);
  if (left.length !== right.length) return false;
  return left.every((id, index) => id === right[index]);
}

export function sameIdNameList(a: IdName[], b: IdName[]): boolean {
  if (a.length !== b.length) return false;
  const ids = new Set(a.map((row) => row.id));
  return b.every((row) => ids.has(row.id));
}

export function pct(value: string | null | undefined, hide = false): string {
  if (value == null) return "—";
  if (hide) return "0,00 %";
  const n = Number(value);
  if (Number.isNaN(n)) return value;
  return `${(n * 100).toFixed(2)} %`;
}

export function money(value: string | null | undefined, hide = false): string {
  if (value == null) return "—";
  if (hide) return "0,00";
  const n = Number(value);
  if (Number.isNaN(n)) return value;
  return n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Percent points already scaled (e.g. API `12.34` → `12.34 %`). */
export function pctPoints(value: string | number | null | undefined, hide = false): string {
  if (value == null || value === "") return "—";
  if (hide) return "0,00 %";
  return `${value} %`;
}

export function qty(value: string | number | null | undefined, hide = false): string {
  if (value == null || value === "") return "—";
  if (hide) return "0";
  return String(value);
}

export function ratio(value: string | number | null | undefined, hide = false): string {
  if (value == null || value === "") return "—";
  if (hide) return "0.00";
  const n = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(n)) return String(value);
  return n.toFixed(2);
}

export function signedClass(value: string | number | null | undefined, hide = false): string {
  if (hide) return "";
  if (value == null || value === "") return "";
  const n = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(n) || n === 0) return "";
  return n > 0 ? "val-pos" : "val-neg";
}

export function toggleSort(prev: SortState, key: string, defaultDir: SortDir = "desc"): SortState {
  if (prev.key === key) {
    return { key, dir: prev.dir === "asc" ? "desc" : "asc" };
  }
  return { key, dir: defaultDir };
}

export function cmpScalar(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null || a === "") return 1;
  if (b == null || b === "") return -1;
  const sa = String(a);
  const sb = String(b);
  const na = Number(sa);
  const nb = Number(sb);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && sa.trim() !== "" && sb.trim() !== "") {
    return na - nb;
  }
  return sa.localeCompare(sb, "de", { numeric: true });
}

export function sortRows<T>(rows: T[], sort: SortState): T[] {
  return [...rows].sort((ra, rb) => {
    const recA = ra as Record<string, unknown>;
    const recB = rb as Record<string, unknown>;
    const c = cmpScalar(recA[sort.key], recB[sort.key]);
    return sort.dir === "asc" ? c : -c;
  });
}
