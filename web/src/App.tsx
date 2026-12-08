import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  api,
  Account,
  AssetIdentifierRow,
  Lot,
  Overview,
  OverviewSettings,
  PaperlessField,
  PaperlessIdName,
  PaperlessSettings,
  PortfolioSettings,
  StagingItem,
  VersionInfo,
} from "./api";
import {
  DEFAULT_KPI_IDS,
  KPI_BY_ID,
  defaultOverviewLayout,
  editorOrder,
  normalizeOverviewLayout,
  type OverviewKpiId,
  type OverviewLayout,
} from "./overviewKpis";
import { ConfirmDialog, type ConfirmOptions, type ConfirmRequest } from "./ConfirmDialog";
import {
  SETTINGS_SECTIONS,
  money,
  parsePortfolioHash,
  parseSettingsHash,
  pct,
  pctPoints,
  portfolioHash,
  qty,
  ratio,
  sameAccountSelection,
  sameIdNameList,
  settingsHash,
  signedClass,
  sortRows,
  toggleSort,
  type PortfolioRoute,
  type SettingsSection,
  type SortState,
} from "./uiUtils";

type Tab = "overview" | "lots" | "positions" | "simulator" | "staging" | "settings";

function SyncFilterPicker({
  label,
  items,
  selected,
  onChange,
  emptyHint,
}: {
  label: string;
  items: PaperlessIdName[];
  selected: PaperlessIdName[];
  onChange: (next: PaperlessIdName[]) => void;
  emptyHint: string;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const selectedIds = new Set(selected.map((row) => row.id));
  const matches = (item: PaperlessIdName) =>
    !q ||
    item.name.toLowerCase().includes(q) ||
    String(item.id).includes(q);

  const selectedVisible = selected.filter(matches);
  const available = items.filter((item) => !selectedIds.has(item.id) && matches(item));

  function add(item: PaperlessIdName) {
    if (selectedIds.has(item.id)) return;
    onChange([...selected, { id: item.id, name: item.name }]);
  }

  function remove(item: PaperlessIdName) {
    onChange(selected.filter((row) => row.id !== item.id));
  }

  return (
    <div className="filter-col">
      <strong className="mono">{label}</strong>
      <label className="filter-search">
        <span className="visually-hidden">Filter {label}</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filtern…"
        />
      </label>
      {items.length === 0 && <p className="muted">{emptyHint}</p>}
      <div className="filter-bucket">
        <div className="filter-bucket-head mono">
          Ausgewählt ({selectedVisible.length}
          {q && selected.length !== selectedVisible.length ? `/${selected.length}` : ""})
        </div>
        <div className="check-list check-list-selected">
          {selectedVisible.length === 0 ? (
            <p className="muted">{q ? "Keine Treffer." : "Keine Auswahl."}</p>
          ) : (
            selectedVisible.map((item) => (
              <label key={item.id} className="check-row">
                <input type="checkbox" checked onChange={() => remove(item)} />
                <span>
                  {item.name} <span className="muted mono">#{item.id}</span>
                </span>
              </label>
            ))
          )}
        </div>
      </div>
      <div className="filter-bucket">
        <div className="filter-bucket-head mono">
          Verfügbar ({available.length}
          {!q ? `/${items.length - selected.length}` : ""})
        </div>
        <div className="check-list check-list-available">
          {items.length > 0 && available.length === 0 ? (
            <p className="muted">{q ? "Keine Treffer." : "Alles ausgewählt."}</p>
          ) : (
            available.map((item) => (
              <label key={item.id} className="check-row">
                <input type="checkbox" checked={false} onChange={() => add(item)} />
                <span>
                  {item.name} <span className="muted mono">#{item.id}</span>
                </span>
              </label>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const FALLBACK_VERSION: VersionInfo = {
  name: "PortMetrics",
  version: "1.0.0",
  repository: "https://github.com/MrMoep/PortMetrics",
};

const FALLBACK_ROLE_META: Array<{
  role: string;
  required: boolean;
  label: string;
  hint?: string;
}> = [
  {
    role: "type",
    required: true,
    label: "Typ (BUY/SELL/DIVIDEND/FEE/INTEREST/OTHER)",
  },
  { role: "isin", required: true, label: "ISIN" },
  { role: "wkn", required: false, label: "WKN (optional)" },
  { role: "quantity", required: true, label: "Stückzahl / Nennwert" },
  { role: "unit_price", required: true, label: "Kurs (Stückkurs)" },
  { role: "fee", required: false, label: "Entgelte / Gebühr (optional)" },
];

const METRIC_HINTS: Record<string, string> = {
  cashflowFilter: "Alle = Kapital + Erträge; Kapital = BUY/SELL; Erträge = DIVIDEND/INTEREST.",
  yearClose:
    "Kalenderjahr-Rendite: Jahresanfang (bzw. erster Trade) bis Jahresschluss — bei YTD bis heute.",
  yearToDate:
    "Gleiches Startdatum wie die Jahreszeile, Ende immer der aktuelle Kurs (as-of).",
};

function SortHeader({
  label,
  column,
  sort,
  onSort,
}: {
  label: string;
  column: string;
  sort: SortState;
  onSort: (column: string) => void;
}) {
  const active = sort.key === column;
  return (
    <th aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className="th-sort" onClick={() => onSort(column)}>
        {label}
        {active ? (
          <span className="th-sort-ind" aria-hidden>
            {sort.dir === "asc" ? " ▲" : " ▼"}
          </span>
        ) : null}
      </button>
    </th>
  );
}

function Panel({
  label,
  meta,
  actions,
  children,
  className = "",
  offset = false,
}: {
  label: string;
  meta?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  offset?: boolean;
}) {
  return (
    <section className={`panel ${offset ? "pane-offset" : ""} ${className}`.trim()}>
      <div className="panel-head">
        <div className="panel-head-start">
          <p className="panel-label">{label}</p>
          {actions}
        </div>
        {meta ? <p className="panel-label">{meta}</p> : null}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}

function formatKpiDisplay(
  id: OverviewKpiId,
  overview: Overview,
  showMode: boolean,
): { label: string; hint: string; text: string; className: string } {
  const def = KPI_BY_ID[id];
  const raw = def.value(overview);
  const label = `${def.label}${def.labelExtra?.(overview) ?? ""}`;
  let text: string;
  if (def.format === "money") text = money(raw, showMode);
  else if (def.format === "pct") text = pct(raw, showMode);
  else text = ratio(raw, showMode);

  let className = "mono";
  if (!showMode && def.warnNeg?.(overview)) {
    className += " val-neg";
  } else if (def.signed) {
    className += ` ${signedClass(raw, showMode)}`;
  }
  return { label, hint: def.hint, text, className };
}

type IconName = "sync" | "fifo" | "metrics" | "paperless" | "refresh" | "eye" | "eye-off";

function Icon({ name }: { name: IconName }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "square" as const,
    strokeLinejoin: "miter" as const,
    "aria-hidden": true as const,
  };
  switch (name) {
    case "sync":
      return (
        <svg {...common}>
          <path d="M2.5 8a5.5 5.5 0 0 1 9.2-4.1" />
          <path d="M13.5 8a5.5 5.5 0 0 1-9.2 4.1" />
          <path d="M11 2.5v3h3" />
          <path d="M5 13.5v-3H2" />
        </svg>
      );
    case "fifo":
      return (
        <svg {...common}>
          <path d="M2 4h12" />
          <path d="M2 8h12" />
          <path d="M2 12h12" />
          <path d="M4 2v4" />
          <path d="M8 6v4" />
          <path d="M12 10v4" />
        </svg>
      );
    case "metrics":
      return (
        <svg {...common}>
          <path d="M2 13h12" />
          <path d="M4 13V7" />
          <path d="M8 13V4" />
          <path d="M12 13V9" />
        </svg>
      );
    case "paperless":
      // Paperless-ngx mark (Simple Icons path), solid silhouette for 16px clarity.
      return (
        <svg
          width={16}
          height={16}
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden
        >
          <path d="M6.338 23.028c-.117-.56-.353-1.678-.382-1.678-4.977-2.975-4.388-8.128-2.739-11.073.353 3.71 6.92 6.273 3.092 10.808-.03.059.177.765.353 1.413.766-1.296 1.915-2.856 1.856-3.004C3.806 8.01 18.53 7.126 21.592 0c1.385 6.89-.706 17.55-12.544 20.26-.06.03-2.15 3.71-2.238 3.74 0-.059-.884-.03-.766-.324.059-.177.177-.412.294-.648zm-.147-2.768c1.502-1.737-.265-4.712-1.325-5.683 1.796 3.092 1.679 4.888 1.325 5.683z" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...common}>
          <path d="M3 8a5 5 0 0 1 8.5-3.5" />
          <path d="M13 8a5 5 0 0 1-8.5 3.5" />
          <path d="M11.5 2v3.5H15" />
        </svg>
      );
    case "eye":
      return (
        <svg {...common}>
          <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z" />
          <circle cx="8" cy="8" r="2" />
        </svg>
      );
    case "eye-off":
      return (
        <svg {...common}>
          <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z" />
          <circle cx="8" cy="8" r="2" />
          <path d="M3 13.5 13 2.5" />
        </svg>
      );
  }
}

const OPS_ACTIONS: {
  id: string;
  label: string;
  hint: string;
  icon: IconName;
  /** Return a string to customize the status bar; otherwise `${label} OK`. */
  run: () => Promise<unknown>;
}[] = [
  {
    id: "sync",
    label: "Sync Ghostfolio",
    hint: "Activities & Kurse aus Ghostfolio nach PostgreSQL ziehen. Lokal fehlende GF-Einträge werden entfernt.",
    icon: "sync",
    run: async () => {
      const result = await api.sync();
      const deleted = result.deleted ?? 0;
      if (deleted > 0) {
        return (
          `Sync Ghostfolio OK · ${deleted} ${deleted === 1 ? "Activity" : "Activities"} entfernt ` +
          `(in Ghostfolio nicht mehr vorhanden)`
        );
      }
      if (result.prune_skipped) {
        return (
          `Sync Ghostfolio OK · fetched ${result.fetched}, upserted ${result.upserted} ` +
          `(Prune übersprungen: leere GF-Antwort)`
        );
      }
      return `Sync Ghostfolio OK · fetched ${result.fetched}, upserted ${result.upserted}`;
    },
  },
  {
    id: "fifo",
    label: "Rebuild FIFO",
    hint: "Lots neu berechnen (nach Sync oder Korrekturen).",
    icon: "fifo",
    run: () => api.rebuildFifo(),
  },
  {
    id: "metrics",
    label: "Rebuild Metrics",
    hint: "Perioden-Kennzahlen aus Lots/Positionen neu ableiten.",
    icon: "metrics",
    run: () => api.rebuildMetrics(),
  },
  {
    id: "paperless",
    label: "Teilsync Paperless",
    hint: "Neueste ≤100 Belege pullen (Catch-up; Filter optional).",
    icon: "paperless",
    run: async () => {
      const done = await api.stagingSync("partial");
      const reasons = done.skip_reasons
        ? Object.entries(done.skip_reasons)
            .map(([reason, count]) => `${reason}×${count}`)
            .join(", ")
        : "";
      return (
        `Teilsync OK · scanned ${done.scanned ?? 0}, upserted ${done.upserted ?? 0}, skipped ${done.skipped ?? 0}` +
        (reasons ? ` · ${reasons}` : "")
      );
    },
  },
];

export default function App() {
  const initialHash = typeof window !== "undefined" ? window.location.hash : "";
  const initialSettingsSection = parseSettingsHash(initialHash);
  const initialPortfolio = parsePortfolioHash(initialHash);
  const [tab, setTab] = useState<Tab>(initialSettingsSection ? "settings" : "overview");
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(
    initialSettingsSection ?? "ops",
  );
  const [scopeAccountId, setScopeAccountId] = useState<string | null>(
    initialPortfolio?.accountId ?? null,
  );
  const [aggregateAll, setAggregateAll] = useState(initialPortfolio?.kind === "all");
  const [positionIsin, setPositionIsin] = useState<string | null>(
    initialPortfolio?.positionIsin ?? null,
  );
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [lots, setLots] = useState<Lot[]>([]);
  const [positionLots, setPositionLots] = useState<Lot[]>([]);
  const [staging, setStaging] = useState<StagingItem[]>([]);
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [simResult, setSimResult] = useState<Record<string, unknown> | null>(null);
  const [simAccountId, setSimAccountId] = useState("");
  const [version, setVersion] = useState<VersionInfo>(FALLBACK_VERSION);
  const [paperlessSettings, setPaperlessSettings] = useState<PaperlessSettings | null>(null);
  const [portfolioSettings, setPortfolioSettings] = useState<PortfolioSettings | null>(null);
  const [assetRows, setAssetRows] = useState<AssetIdentifierRow[]>([]);
  const [assetDraft, setAssetDraft] = useState<AssetIdentifierRow[]>([]);
  const [customFields, setCustomFields] = useState<PaperlessField[]>([]);
  const [paperlessTags, setPaperlessTags] = useState<PaperlessIdName[]>([]);
  const [paperlessDocTypes, setPaperlessDocTypes] = useState<PaperlessIdName[]>([]);
  const [fieldMapDraft, setFieldMapDraft] = useState<Record<string, string>>({});
  const [syncTagsDraft, setSyncTagsDraft] = useState<PaperlessIdName[]>([]);
  const [syncDocTypesDraft, setSyncDocTypesDraft] = useState<PaperlessIdName[]>([]);
  const [accountDraft, setAccountDraft] = useState("");
  const [hiddenAccountIdsDraft, setHiddenAccountIdsDraft] = useState<string[]>([]);
  const [includedAccountIds, setIncludedAccountIds] = useState<string[] | null>(null);
  const [includedAccountIdsDraft, setIncludedAccountIdsDraft] = useState<string[] | null>(null);
  const [dataSourceDraft, setDataSourceDraft] = useState("YAHOO");
  const [publicUrlDraft, setPublicUrlDraft] = useState("");
  const [allowanceDraft, setAllowanceDraft] = useState("1000");
  const [warnPctDraft, setWarnPctDraft] = useState("0.85");
  const [riskFreeDraft, setRiskFreeDraft] = useState("0");
  const [assetIdPrefDraft, setAssetIdPrefDraft] = useState<"symbol" | "wkn" | "isin" | "name">(
    "symbol",
  );
  const [cashflowSort, setCashflowSort] = useState<SortState>({ key: "date", dir: "desc" });
  const [cashflowFilter, setCashflowFilter] = useState<"all" | "capital" | "income">("all");
  const [lotsSort, setLotsSort] = useState<SortState>({ key: "open_date", dir: "desc" });
  const [positionsSort, setPositionsSort] = useState<SortState>({ key: "invested", dir: "desc" });
  const [linkLotId, setLinkLotId] = useState<number | null>(null);
  const [linkDocRef, setLinkDocRef] = useState("");
  /** Presentation mode: zero displayed money/pct/qty (display-only, data still loaded). */
  const [showMode, setShowMode] = useState(false);
  const [overviewLayout, setOverviewLayout] = useState<OverviewLayout>(() => defaultOverviewLayout());
  const [kpiEditOpen, setKpiEditOpen] = useState(false);
  const [kpiEditOrder, setKpiEditOrder] = useState<OverviewKpiId[]>(() => [...DEFAULT_KPI_IDS]);
  const [kpiEditVisible, setKpiEditVisible] = useState<Set<OverviewKpiId>>(
    () => new Set(DEFAULT_KPI_IDS),
  );
  const [kpiEditHero, setKpiEditHero] = useState<OverviewKpiId>("nav");
  const [kpiEditSaving, setKpiEditSaving] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const askConfirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmRequest({ ...options, resolve });
    });
  }, []);

  const settleConfirm = useCallback((ok: boolean) => {
    setConfirmRequest((current) => {
      current?.resolve(ok);
      return null;
    });
  }, []);

  const refresh = useCallback(async () => {
    setError("");
    try {
      const [ov, lotData, stagingData, versionInfo, portfolio, paperless, assets, overviewPrefs, accountData] =
        await Promise.all([
          api.overview(
            scopeAccountId
              ? { accountId: scopeAccountId }
              : aggregateAll
                ? { scope: "all" }
                : undefined,
          ),
          api.lots(scopeAccountId ? { account_id: scopeAccountId } : undefined),
          api.staging(),
          api.version().catch(() => FALLBACK_VERSION),
          api.portfolioSettings().catch(() => null),
          api.paperlessSettings().catch(() => null),
          api.assetIdentifiers().catch(() => ({ items: [] as AssetIdentifierRow[] })),
          api.overviewSettings().catch(() => null as OverviewSettings | null),
          api.accounts().catch(() => ({ count: 0, accounts: [] as Account[] })),
        ]);
      setOverview(ov);
      setLots(lotData.lots);
      setAccounts(accountData.accounts);
      setStaging(stagingData.items);
      setVersion(versionInfo);
      setAssetRows(assets.items);
      setAssetDraft(assets.items.map((row) => ({ ...row })));
      setOverviewLayout(normalizeOverviewLayout(overviewPrefs));
      if (overviewPrefs) {
        setIncludedAccountIds(overviewPrefs.included_account_ids ?? null);
      }
      if (portfolio) {
        setPortfolioSettings(portfolio);
        setAssetIdPrefDraft(portfolio.asset_id_preference || "symbol");
      }
      if (paperless) {
        setPaperlessSettings(paperless);
      }
      const scopeLabel = ov.scope?.account_name ? ` · ${ov.scope.account_name}` : "";
      setStatus(`Stand ${ov.as_of}${scopeLabel}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [scopeAccountId, aggregateAll]);

  const loadSettings = useCallback(async () => {
    setError("");
    try {
      const [cfg, portfolio, overviewPrefs] = await Promise.all([
        api.paperlessSettings(),
        api.portfolioSettings(),
        api.overviewSettings(),
      ]);
      setPaperlessSettings(cfg);
      setPortfolioSettings(portfolio);
      setIncludedAccountIds(overviewPrefs.included_account_ids ?? null);
      setIncludedAccountIdsDraft(overviewPrefs.included_account_ids ?? null);
      const draft: Record<string, string> = {};
      for (const role of cfg.roles) {
        draft[role] = cfg.field_map[role] != null ? String(cfg.field_map[role]) : "";
      }
      setFieldMapDraft(draft);
      setSyncTagsDraft(cfg.sync_tags ?? []);
      setSyncDocTypesDraft(cfg.sync_document_types ?? []);
      setAccountDraft(cfg.ghostfolio_default_account_id ?? "");
      setHiddenAccountIdsDraft(cfg.hidden_account_ids ?? []);
      setDataSourceDraft(cfg.ghostfolio_data_source || "YAHOO");
      setPublicUrlDraft(cfg.public_url ?? "");
      setAllowanceDraft(portfolio.tax_allowance_eur);
      setWarnPctDraft(portfolio.tax_warn_pct);
      setRiskFreeDraft(portfolio.risk_free_rate);
      setAssetIdPrefDraft(portfolio.asset_id_preference || "symbol");
      if (cfg.paperless_configured) {
        try {
          const [fields, tags, types] = await Promise.all([
            api.paperlessCustomFields(),
            api.paperlessTags(),
            api.paperlessDocumentTypes(),
          ]);
          setCustomFields(fields.fields);
          setPaperlessTags(tags.tags);
          setPaperlessDocTypes(types.document_types);
        } catch {
          setCustomFields([]);
          setPaperlessTags([]);
          setPaperlessDocTypes([]);
        }
      } else {
        setCustomFields([]);
        setPaperlessTags([]);
        setPaperlessDocTypes([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (tab === "settings") {
      void loadSettings();
    }
  }, [tab, loadSettings]);

  const navigatePortfolio = useCallback((route: PortfolioRoute) => {
    const nextHash = portfolioHash(route);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setAggregateAll(route.kind === "all");
    setScopeAccountId(route.accountId);
    setPositionIsin(route.positionIsin);
    setTab("overview");
  }, []);

  useEffect(() => {
    function onHash() {
      const settings = parseSettingsHash(window.location.hash);
      if (settings) {
        setTab("settings");
        setSettingsSection(settings);
        return;
      }
      const route = parsePortfolioHash(window.location.hash);
      if (!route) return;
      setAggregateAll(route.kind === "all");
      setScopeAccountId(route.accountId);
      setPositionIsin(route.positionIsin);
      setTab("overview");
    }
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!positionIsin) {
      setPositionLots([]);
      return;
    }
    void api
      .lots({
        isin: positionIsin,
        account_id: scopeAccountId ?? undefined,
      })
      .then((data) => setPositionLots(data.lots))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [positionIsin, scopeAccountId]);

  function applyPortfolioDrafts(portfolio: PortfolioSettings) {
    setAllowanceDraft(portfolio.tax_allowance_eur);
    setWarnPctDraft(portfolio.tax_warn_pct);
    setRiskFreeDraft(portfolio.risk_free_rate);
    setAssetIdPrefDraft(portfolio.asset_id_preference || "symbol");
  }

  function applyPaperlessDrafts(cfg: PaperlessSettings) {
    const draft: Record<string, string> = {};
    for (const role of cfg.roles) {
      draft[role] = cfg.field_map[role] != null ? String(cfg.field_map[role]) : "";
    }
    setFieldMapDraft(draft);
    setSyncTagsDraft(cfg.sync_tags ?? []);
    setSyncDocTypesDraft(cfg.sync_document_types ?? []);
    setAccountDraft(cfg.ghostfolio_default_account_id ?? "");
    setHiddenAccountIdsDraft(cfg.hidden_account_ids ?? []);
    setDataSourceDraft(cfg.ghostfolio_data_source || "YAHOO");
    setPublicUrlDraft(cfg.public_url ?? "");
  }

  function isPortfolioDirty(): boolean {
    if (!portfolioSettings) return false;
    return (
      allowanceDraft.trim() !== portfolioSettings.tax_allowance_eur ||
      warnPctDraft.trim() !== portfolioSettings.tax_warn_pct ||
      riskFreeDraft.trim() !== portfolioSettings.risk_free_rate ||
      assetIdPrefDraft !== (portfolioSettings.asset_id_preference || "symbol")
    );
  }

  function isPaperlessDirty(): boolean {
    if (!paperlessSettings) return false;
    for (const role of paperlessSettings.roles) {
      const saved =
        paperlessSettings.field_map[role] != null
          ? String(paperlessSettings.field_map[role])
          : "";
      if ((fieldMapDraft[role] ?? "") !== saved) return true;
    }
    if (!sameIdNameList(syncTagsDraft, paperlessSettings.sync_tags ?? [])) return true;
    if (!sameIdNameList(syncDocTypesDraft, paperlessSettings.sync_document_types ?? [])) {
      return true;
    }
    return (publicUrlDraft.trim() || "") !== (paperlessSettings.public_url ?? "");
  }

  function isGhostfolioDirty(): boolean {
    if (!paperlessSettings) return false;
    const savedAccount = paperlessSettings.ghostfolio_default_account_id ?? "";
    const savedSource = paperlessSettings.ghostfolio_data_source || "YAHOO";
    const savedHidden = [...(paperlessSettings.hidden_account_ids ?? [])].sort();
    const draftHidden = [...hiddenAccountIdsDraft].sort();
    const accountIds = accounts.map((acc) => acc.id);
    return (
      accountDraft.trim() !== savedAccount ||
      (dataSourceDraft.trim() || "YAHOO") !== savedSource ||
      JSON.stringify(draftHidden) !== JSON.stringify(savedHidden) ||
      !sameAccountSelection(includedAccountIdsDraft, includedAccountIds, accountIds)
    );
  }

  function isSectionDirty(section: SettingsSection): boolean {
    if (section === "portfolio") return isPortfolioDirty();
    if (section === "paperless") return isPaperlessDirty();
    if (section === "ghostfolio") return isGhostfolioDirty();
    if (section === "assets") return isAssetsDirty();
    return false;
  }

  function isAssetsDirty(): boolean {
    return JSON.stringify(assetDraft) !== JSON.stringify(assetRows);
  }

  function discardSectionDrafts(section: SettingsSection) {
    if (section === "portfolio" && portfolioSettings) {
      applyPortfolioDrafts(portfolioSettings);
    }
    if ((section === "paperless" || section === "ghostfolio") && paperlessSettings) {
      applyPaperlessDrafts(paperlessSettings);
    }
    if (section === "ghostfolio") {
      setIncludedAccountIdsDraft(includedAccountIds);
    }
    if (section === "assets") {
      setAssetDraft(assetRows.map((row) => ({ ...row })));
    }
  }

  async function confirmDiscard(section: SettingsSection): Promise<boolean> {
    if (!isSectionDirty(section)) return true;
    const ok = await askConfirm({
      title: "Ungespeicherte Änderungen",
      message: "Ungespeicherte Änderungen verwerfen und fortfahren?",
      confirmLabel: "Verwerfen",
      cancelLabel: "Abbrechen",
      danger: true,
    });
    if (ok) discardSectionDrafts(section);
    return ok;
  }

  function writeSettingsHash(section: SettingsSection) {
    const next = settingsHash(section);
    if (window.location.hash !== next) {
      history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}${next}`,
      );
    }
  }

  function clearSettingsHash() {
    if (window.location.hash.startsWith("#settings")) {
      history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
  }

  async function requestTabChange(next: Tab) {
    if (next === tab) return;
    if (tab === "settings" && next !== "settings") {
      if (!(await confirmDiscard(settingsSection))) return;
      clearSettingsHash();
    }
    if (next === "settings") {
      setSettingsSection("ops");
      writeSettingsHash("ops");
    }
    setTab(next);
  }

  async function requestSettingsSection(next: SettingsSection) {
    if (next === settingsSection) return;
    if (!(await confirmDiscard(settingsSection))) return;
    setSettingsSection(next);
    writeSettingsHash(next);
  }

  const settingsNavRef = useRef({
    tab,
    settingsSection,
    confirmDiscard,
    writeSettingsHash,
  });
  settingsNavRef.current = {
    tab,
    settingsSection,
    confirmDiscard,
    writeSettingsHash,
  };

  useEffect(() => {
    const onHashChange = () => {
      void (async () => {
        const section = parseSettingsHash(window.location.hash);
        if (!section) return;
        const nav = settingsNavRef.current;
        if (nav.tab !== "settings") {
          setTab("settings");
          setSettingsSection(section);
          return;
        }
        if (section === nav.settingsSection) return;
        if (!(await nav.confirmDiscard(nav.settingsSection))) {
          nav.writeSettingsHash(nav.settingsSection);
          return;
        }
        setSettingsSection(section);
      })();
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  async function runAction(label: string, fn: () => Promise<unknown>) {
    setError("");
    setStatus(`${label}…`);
    try {
      const result = await fn();
      await refresh();
      setStatus(typeof result === "string" ? result : `${label} OK`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  async function onSimulate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    try {
      const result = await api.simulateSell({
        isin: String(form.get("isin") ?? ""),
        quantity: String(form.get("quantity") ?? ""),
        unit_price: String(form.get("unit_price") || "") || undefined,
        fee: String(form.get("fee") || "0"),
        account_id: simAccountId || undefined,
      });
      setSimResult(result);
      setStatus("Simulation OK");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onSavePortfolio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("Portfolio speichern…");
    try {
      const portfolio = await api.savePortfolioSettings({
        tax_allowance_eur: allowanceDraft.trim() || "1000",
        tax_warn_pct: warnPctDraft.trim() || "0.85",
        risk_free_rate: riskFreeDraft.trim() || "0",
        asset_id_preference: assetIdPrefDraft,
      });
      setPortfolioSettings(portfolio);
      applyPortfolioDrafts(portfolio);
      setStatus("Portfolio gespeichert");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  async function onSavePaperless(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("Paperless speichern…");
    try {
      const field_map: Record<string, number | null> = {};
      for (const [role, raw] of Object.entries(fieldMapDraft)) {
        field_map[role] = raw.trim() === "" ? null : Number(raw);
      }
      const saved = await api.savePaperlessSettings({
        field_map,
        sync_tags: syncTagsDraft,
        sync_document_types: syncDocTypesDraft,
        public_url: publicUrlDraft.trim() || null,
      });
      setPaperlessSettings(saved);
      applyPaperlessDrafts(saved);
      setStatus("Paperless gespeichert");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  function toggleHomeDepot(accountId: string) {
    setIncludedAccountIdsDraft((prev) => {
      const allIds = accounts.map((acc) => acc.id);
      const current = prev == null ? [...allIds] : prev.filter((id) => allIds.includes(id));
      const next = current.includes(accountId)
        ? current.filter((id) => id !== accountId)
        : [...current, accountId];
      if (next.length === 0) return prev;
      if (allIds.length > 0 && next.length === allIds.length) return null;
      return next;
    });
  }

  async function onSaveGhostfolio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("Ghostfolio-Defaults speichern…");
    try {
      const allIds = accounts.map((acc) => acc.id);
      const selected = (includedAccountIdsDraft ?? allIds).filter((id) => allIds.includes(id));
      if (allIds.length > 0 && selected.length === 0) {
        setError("Mindestens ein Depot muss in der Startübersicht bleiben.");
        setStatus("");
        return;
      }
      if (allIds.length > 0) {
        const included = selected.length === allIds.length ? null : selected;
        const overviewSaved = await api.saveOverviewSettings({
          included_account_ids: included,
        });
        setIncludedAccountIds(overviewSaved.included_account_ids ?? null);
        setIncludedAccountIdsDraft(overviewSaved.included_account_ids ?? null);
        setOverviewLayout(normalizeOverviewLayout(overviewSaved));
      }
      const saved = await api.savePaperlessSettings({
        ghostfolio_default_account_id: accountDraft.trim() || null,
        ghostfolio_data_source: dataSourceDraft.trim() || "YAHOO",
        hidden_account_ids: hiddenAccountIdsDraft,
      });
      setPaperlessSettings(saved);
      applyPaperlessDrafts(saved);
      setStatus("Ghostfolio-Defaults gespeichert");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  async function onSaveAssets(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("Kennungen speichern…");
    try {
      const cleaned = assetDraft
        .map((row) => ({
          isin: row.isin.trim().toUpperCase(),
          wkn: row.wkn?.trim() ? row.wkn.trim().toUpperCase() : null,
          preferred_symbol: row.preferred_symbol?.trim() ? row.preferred_symbol.trim() : null,
          display_name: row.display_name?.trim() ? row.display_name.trim() : null,
          paperless_doc_id: row.paperless_doc_id ?? null,
        }))
        .filter((row) => row.isin);
      const saved = await api.saveAssetIdentifiers(cleaned);
      setAssetRows(saved.items);
      setAssetDraft(saved.items.map((row) => ({ ...row })));
      setStatus(`Kennungen gespeichert (${saved.items.length})`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  async function onApplySuggestion(item: StagingItem) {
    const isin = item.payload.isin || item.mapping?.isin;
    const symbol = item.mapping?.suggested_symbol;
    if (!isin || !symbol) return;
    setError("");
    setStatus("Vorschlag übernehmen…");
    try {
      await api.applyAssetSuggestion({
        isin,
        symbol,
        wkn: item.payload.wkn ?? null,
        paperless_doc_id: item.paperless_doc_id,
      });
      await refresh();
      setStatus(`Symbol ${symbol} für ${isin} übernommen`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  async function openAssetsFromStaging(item: StagingItem) {
    if (!(await confirmDiscard(settingsSection))) return;
    const isin = (item.payload.isin || item.mapping?.isin || "").trim().toUpperCase();
    const wkn = (item.payload.wkn || "").trim().toUpperCase() || null;
    const suggested = item.mapping?.suggested_symbol?.trim() || null;
    if (isin) {
      setAssetDraft((prev) => {
        const idx = prev.findIndex((row) => row.isin.trim().toUpperCase() === isin);
        if (idx >= 0) {
          const next = [...prev];
          const row = { ...next[idx] };
          if (!row.wkn && wkn) row.wkn = wkn;
          if (!row.preferred_symbol && suggested) row.preferred_symbol = suggested;
          if (row.paperless_doc_id == null) row.paperless_doc_id = item.paperless_doc_id;
          next[idx] = row;
          return next;
        }
        return [
          ...prev,
          {
            isin,
            wkn,
            preferred_symbol: suggested,
            display_name: null,
            paperless_doc_id: item.paperless_doc_id,
          },
        ];
      });
    }
    setTab("settings");
    setSettingsSection("assets");
    writeSettingsHash("assets");
  }

  async function onTestPaperless() {
    setError("");
    setStatus("Paperless testen…");
    try {
      const result = await api.testPaperless();
      const [fields, tags, types] = await Promise.all([
        api.paperlessCustomFields(),
        api.paperlessTags(),
        api.paperlessDocumentTypes(),
      ]);
      setCustomFields(fields.fields);
      setPaperlessTags(tags.tags);
      setPaperlessDocTypes(types.document_types);
      setStatus(
        `Paperless OK (${result.custom_field_count} Fields, ${result.tag_count ?? tags.tags.length} Tags, ${result.document_type_count ?? types.document_types.length} Typen)`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  function openKpiEditor() {
    const layout = overviewLayout;
    setKpiEditOrder(editorOrder(layout));
    setKpiEditVisible(new Set(layout.kpi_ids));
    setKpiEditHero(layout.hero_id);
    setKpiEditOpen(true);
  }

  function moveKpiEdit(id: OverviewKpiId, dir: -1 | 1) {
    setKpiEditOrder((prev) => {
      const idx = prev.indexOf(id);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[nextIdx];
      copy[nextIdx] = tmp;
      return copy;
    });
  }

  function toggleKpiVisible(id: OverviewKpiId) {
    setKpiEditVisible((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size <= 1) return prev;
        next.delete(id);
        setKpiEditHero((hero) => (hero === id ? ([...next][0] as OverviewKpiId) : hero));
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function saveKpiLayout(layout: OverviewLayout) {
    setKpiEditSaving(true);
    setError("");
    try {
      const saved = await api.saveOverviewSettings(layout);
      const normalized = normalizeOverviewLayout(saved);
      setOverviewLayout(normalized);
      setKpiEditOpen(false);
      setStatus("Kennzahlen-Layout gespeichert");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setKpiEditSaving(false);
    }
  }

  async function onSaveKpiEdit() {
    const kpi_ids = kpiEditOrder.filter((id) => kpiEditVisible.has(id));
    if (kpi_ids.length === 0) return;
    const hero_id = kpi_ids.includes(kpiEditHero) ? kpiEditHero : kpi_ids[0];
    await saveKpiLayout({ kpi_ids, hero_id });
  }

  async function onResetKpiEdit() {
    await saveKpiLayout(defaultOverviewLayout());
  }

  async function confirmPaperlessScope(actionLabel: string): Promise<boolean> {
    setStatus(`${actionLabel}: Scope prüfen…`);
    const preview = await api.paperlessLinkPreview();
    if (preview.warn_no_filter) {
      const ok = await askConfirm({
        title: actionLabel,
        message:
          preview.warning ||
          `${actionLabel} ohne Tag-/Dokumententyp-Filter (${preview.document_count} Docs). Fortfahren?`,
        confirmLabel: "OK",
        cancelLabel: "Abbrechen",
      });
      if (!ok) return false;
    } else if (preview.warn_large) {
      const ok = await askConfirm({
        title: actionLabel,
        message:
          preview.warning ||
          `${actionLabel}: ${preview.document_count} Docs im Filter, ${preview.unlinked_lots} unverknüpfte Lots. Fortfahren?`,
        confirmLabel: "OK",
        cancelLabel: "Abbrechen",
      });
      if (!ok) return false;
    }
    return true;
  }

  async function onMatchActivities() {
    setError("");
    try {
      const ok = await confirmPaperlessScope("Belege verknüpfen");
      if (!ok) {
        setStatus("");
        return;
      }
      setStatus("Belege verknüpfen…");
      const result = await api.stagingMatchActivities();
      await refresh();
      setStatus(
        `Verknüpft ${result.matched}/${result.scanned} · mehrdeutig ${result.ambiguous}, ohne Treffer ${result.unmatched}, übersprungen ${result.skipped}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  async function onSubmitLotDocumentLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (linkLotId == null) return;
    const lotId = linkLotId;
    const ref = linkDocRef.trim();
    if (!ref) {
      setError("Paperless-Doc-ID oder URL angeben");
      return;
    }
    setError("");
    setStatus(`Beleg für Lot #${lotId} verknüpfen…`);
    try {
      const asId = Number(ref);
      await api.linkLotDocument(
        lotId,
        Number.isFinite(asId) && String(asId) === ref
          ? { paperless_doc_id: asId }
          : { paperless_ref: ref },
      );
      setLinkLotId(null);
      setLinkDocRef("");
      await refresh();
      setStatus(`Beleg verknüpft · Lot #${lotId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  async function runPaperlessSync(mode: "partial" | "full") {
    if (mode === "full") {
      try {
        const ok = await confirmPaperlessScope("Full Sync");
        if (!ok) {
          setStatus("");
          return;
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setStatus("");
        return;
      }
    }
    setError("");
    setStatus(mode === "full" ? "Full Sync Paperless…" : "Teilsync Paperless…");
    try {
      const done = await api.stagingSync(mode, (event) => {
        if (event.event === "start" && event.warning) {
          setStatus(event.warning);
        } else if (event.event === "page") {
          setStatus(
            `Full Sync… Seite ${event.pages_scanned ?? "?"} · ${event.docs_seen ?? 0} Docs`,
          );
        } else if (event.event === "ingest") {
          setStatus(
            `Importiere Staging… ${event.processed ?? 0}/${event.total ?? "?"} (neu ${event.upserted ?? 0}, skip ${event.skipped ?? 0})`,
          );
        }
      });
      await refresh();
      const reasons = done.skip_reasons
        ? Object.entries(done.skip_reasons)
            .map(([reason, count]) => `${reason}×${count}`)
            .join(", ")
        : "";
      setStatus(
        `${mode === "full" ? "Full Sync" : "Teilsync"} OK · scanned ${done.scanned ?? 0}, upserted ${done.upserted ?? 0}, skipped ${done.skipped ?? 0}` +
          (reasons ? ` · ${reasons}` : ""),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus("");
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-row">
            <picture>
              <source srcSet="/logo-dark.svg" media="(prefers-color-scheme: dark)" />
              <img
                className="brand-mark"
                src="/logo-light.svg"
                width={36}
                height={36}
                alt=""
              />
            </picture>
            <h1>PortMetrics</h1>
          </div>
          <p className="brand-meta">
            FIFO · PERIODEN · SIMULATOR
            {" · "}
            <a
              className="version-link"
              href={version.repository}
              target="_blank"
              rel="noreferrer"
              title={
                version.built_at || version.git_sha
                  ? [
                      version.built_at ? `Build ${version.built_at}` : null,
                      version.git_sha ? `git ${version.git_sha}` : null,
                      "GitHub Repository",
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "GitHub Repository"
              }
            >
              v{version.version}
            </a>
          </p>
        </div>
        <div className="topbar-end">
          <div className="topbar-status" role="status">
            {status && <p className={`status ${error ? "" : "ok"}`}>{status}</p>}
            {error && <p className="status error">{error}</p>}
            {!status && !error && <p className="status">Bereit</p>}
          </div>
          <div className="ops-icons" role="toolbar" aria-label="Wartungsaktionen">
            <button
              type="button"
              className="icon-btn"
              title="Ansicht aktualisieren"
              aria-label="Ansicht aktualisieren"
              onClick={() => void refresh()}
            >
              <Icon name="refresh" />
            </button>
            <button
              type="button"
              className={`icon-btn${showMode ? " active" : ""}`}
              title={showMode ? "Show-Modus aus (Beträge sichtbar)" : "Show-Modus an (Beträge auf 0)"}
              aria-label={showMode ? "Show-Modus deaktivieren" : "Show-Modus aktivieren"}
              aria-pressed={showMode}
              onClick={() => setShowMode((v) => !v)}
            >
              <Icon name={showMode ? "eye-off" : "eye"} />
            </button>
            {OPS_ACTIONS.map((action) => (
              <button
                key={action.id}
                type="button"
                className="icon-btn"
                title={action.label}
                aria-label={action.label}
                onClick={() => void runAction(action.label, action.run)}
              >
                <Icon name={action.icon} />
              </button>
            ))}
          </div>
        </div>
      </header>

      <nav className="nav" aria-label="Hauptnavigation">
        {(
          [
            ["overview", "Overview"],
            ["lots", "FIFO Lots"],
            ["positions", "Positionen"],
            ["staging", "Staging"],
            ["simulator", "Simulator"],
            ["settings", "Einstellungen"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? "active" : ""}
            onClick={() => void requestTabChange(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "overview" && overview && (
        <div className="workspace">
          <nav className="crumbs" aria-label="Depot-Navigation">
            <button
              type="button"
              className={
                !scopeAccountId && !positionIsin && (!overview.scope?.filter_active || !aggregateAll)
                  ? "active"
                  : ""
              }
              onClick={() =>
                navigatePortfolio({ kind: "overview", accountId: null, positionIsin: null })
              }
            >
              {overview.scope?.filter_active ? "Meine Depots" : "Gesamt"}
            </button>
            {overview.scope?.filter_active ? (
              <>
                <span className="crumbs-sep">·</span>
                <button
                  type="button"
                  className={
                    !scopeAccountId && !positionIsin && aggregateAll ? "active" : ""
                  }
                  onClick={() =>
                    navigatePortfolio({ kind: "all", accountId: null, positionIsin: null })
                  }
                >
                  Alle Depots
                </button>
              </>
            ) : null}
            {scopeAccountId && (
              <>
                <span className="crumbs-sep">/</span>
                <button
                  type="button"
                  className={scopeAccountId && !positionIsin ? "active" : ""}
                  onClick={() =>
                    navigatePortfolio({
                      kind: "depot",
                      accountId: scopeAccountId,
                      positionIsin: null,
                    })
                  }
                >
                  {overview.scope?.account_name ||
                    accounts.find((a) => a.id === scopeAccountId)?.name ||
                    scopeAccountId}
                </button>
              </>
            )}
            {positionIsin && (
              <>
                <span className="crumbs-sep">/</span>
                <span className="crumbs-current mono">
                  {overview.positions.find((p) => p.isin === positionIsin)?.display_id ||
                    positionIsin}
                </span>
              </>
            )}
          </nav>

          {positionIsin ? (
            <Panel
              label="Position"
              meta={positionIsin}
              actions={
                <button
                  type="button"
                  className="panel-action"
                  onClick={() =>
                    navigatePortfolio(
                      scopeAccountId
                        ? { kind: "depot", accountId: scopeAccountId, positionIsin: null }
                        : aggregateAll
                          ? { kind: "all", accountId: null, positionIsin: null }
                          : { kind: "overview", accountId: null, positionIsin: null },
                    )
                  }
                >
                  Zurück
                </button>
              }
            >
              {(() => {
                const pos = overview.positions.find((p) => p.isin === positionIsin);
                if (!pos) return <p className="muted">Position nicht gefunden.</p>;
                return (
                  <>
                    <div className="grid">
                      <div className="stat">
                        <span>Investiert</span>
                        <strong className="mono">{money(pos.invested, showMode)}</strong>
                      </div>
                      <div className="stat">
                        <span>Marktwert</span>
                        <strong className="mono">{money(pos.market_value, showMode)}</strong>
                      </div>
                      <div className="stat">
                        <span>Einfache Rendite</span>
                        <strong className={`mono ${signedClass(pos.simple_return, showMode)}`}>
                          {pct(pos.simple_return, showMode)}
                        </strong>
                      </div>
                      <div className="stat">
                        <span>IRR</span>
                        <strong className={`mono ${signedClass(pos.irr, showMode)}`}>
                          {pct(pos.irr, showMode)}
                        </strong>
                      </div>
                      <div className="stat">
                        <span>Max DD</span>
                        <strong className={`mono ${signedClass(pos.max_drawdown, showMode)}`}>
                          {pct(pos.max_drawdown, showMode)}
                        </strong>
                      </div>
                    </div>
                    <div className="table-wrap" style={{ marginTop: "1rem" }}>
                      <table>
                        <thead>
                          <tr>
                            <th>Depot</th>
                            <th>Datum</th>
                            <th>Menge</th>
                            <th>Einstand</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {positionLots.map((lot) => (
                            <tr key={lot.id}>
                              <td>{lot.account_name || lot.account_id || "—"}</td>
                              <td className="mono">{lot.open_date}</td>
                              <td className="mono">{qty(lot.open_qty, showMode)}</td>
                              <td className="mono">{money(lot.unit_cost, showMode)}</td>
                              <td className="mono">{lot.status}</td>
                            </tr>
                          ))}
                          {positionLots.length === 0 && (
                            <tr>
                              <td colSpan={5} className="muted">
                                Keine offenen Lots.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}
            </Panel>
          ) : (
            <>
          <div className="workspace-col">
          <Panel
            label="Kennzahlen"
            meta={
              overview.scope?.mode === "included"
                ? `AS OF ${overview.as_of} · ${overview.scope.included_count ?? 0} von ${overview.scope.depot_count ?? 0} Depots`
                : `AS OF ${overview.as_of}`
            }
            actions={
              <button type="button" className="panel-action" onClick={openKpiEditor}>
                Anpassen
              </button>
            }
          >
            <div className="grid">
              {overviewLayout.kpi_ids.map((id) => {
                if (id === "tax_allowance_remaining" && overview.tax_allowance == null) return null;
                const display = formatKpiDisplay(id, overview, showMode);
                const isHero = id === overviewLayout.hero_id;
                return (
                  <div
                    key={id}
                    className={`stat${isHero ? " stat-hero" : ""}`}
                    title={display.hint}
                  >
                    <span>{display.label}</span>
                    <strong className={display.className}>{display.text}</strong>
                  </div>
                );
              })}
            </div>
            {overview.scope?.fallback ? (
              <p className="muted" style={{ marginTop: "0.75rem" }}>
                Die gespeicherte Depot-Auswahl passt auf kein Konto mehr — es gelten alle sichtbaren
                Depots.
              </p>
            ) : null}
            {overview.scope?.mode === "all" && overview.scope.filter_active ? (
              <p className="muted" style={{ marginTop: "0.75rem" }}>
                Freibetrag ist in dieser Ansicht ausgeblendet, weil hier Depots verschiedener
                Personen zusammengezählt werden.
              </p>
            ) : null}
            {overview.tax_allowance?.warn ? (
              <p className="status error" style={{ marginTop: "0.75rem" }}>
                Freibetrag zu {pct(overview.tax_allowance.used_pct, showMode)} ausgeschöpft (Warnschwelle{" "}
                {pct(overview.tax_allowance.warn_pct, showMode)}) — steuerpflichtig YTD{" "}
                {money(overview.tax_allowance.taxable_ytd, showMode)} /{" "}
                {money(overview.tax_allowance.allowance, showMode)} (realisiert{" "}
                {money(overview.tax_allowance.realized_ytd, showMode)}, Div{" "}
                {money(overview.tax_allowance.dividends_ytd ?? "0", showMode)}, Zinsen{" "}
                {money(overview.tax_allowance.interest_ytd ?? "0", showMode)}).
              </p>
            ) : null}
          </Panel>
          {scopeAccountId ? (
            <Panel label="Positionen" meta={`${overview.positions.length} ZEILEN`}>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Asset</th>
                      <th>Marktwert</th>
                      <th>Rendite</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.positions.map((p) => (
                      <tr
                        key={p.isin}
                        className="row-link"
                        onClick={() =>
                          navigatePortfolio({
                            kind: "position",
                            accountId: scopeAccountId,
                            positionIsin: p.isin,
                          })
                        }
                      >
                        <td className="mono">{p.display_id ?? p.isin}</td>
                        <td className="mono">{money(p.market_value, showMode)}</td>
                        <td className={`mono ${signedClass(p.simple_return, showMode)}`}>
                          {pct(p.simple_return, showMode)}
                        </td>
                      </tr>
                    ))}
                    {overview.positions.length === 0 && (
                      <tr>
                        <td colSpan={3} className="muted">
                          Keine Positionen in diesem Depot.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
          {overview.cashflows && overview.cashflows.length > 0 ? (
            <Panel
              label="Cashflow-Timeline"
              meta={`${
                overview.cashflows.filter((cf) => {
                  if (cashflowFilter === "capital") return cf.type === "BUY" || cf.type === "SELL";
                  if (cashflowFilter === "income")
                    return cf.type === "DIVIDEND" || cf.type === "INTEREST";
                  return true;
                }).length
              } FLOWS`}
            >
              <div className="cf-filters" title={METRIC_HINTS.cashflowFilter}>
                {(
                  [
                    ["all", "Alle"],
                    ["capital", "Kapital"],
                    ["income", "Erträge"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`cf-filter${cashflowFilter === key ? " active" : ""}`}
                    onClick={() => setCashflowFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <SortHeader
                        label="Datum"
                        column="date"
                        sort={cashflowSort}
                        onSort={(column) => setCashflowSort((s) => toggleSort(s, column))}
                      />
                      <SortHeader
                        label="Typ"
                        column="type"
                        sort={cashflowSort}
                        onSort={(column) => setCashflowSort((s) => toggleSort(s, column))}
                      />
                      <SortHeader
                        label="Asset"
                        column="asset"
                        sort={cashflowSort}
                        onSort={(column) => setCashflowSort((s) => toggleSort(s, column))}
                      />
                      <SortHeader
                        label="Betrag"
                        column="amount"
                        sort={cashflowSort}
                        onSort={(column) => setCashflowSort((s) => toggleSort(s, column))}
                      />
                    </tr>
                  </thead>
                  <tbody>
                    {sortRows(
                      overview.cashflows.filter((cf) => {
                        if (cashflowFilter === "capital")
                          return cf.type === "BUY" || cf.type === "SELL";
                        if (cashflowFilter === "income")
                          return cf.type === "DIVIDEND" || cf.type === "INTEREST";
                        return true;
                      }),
                      cashflowSort,
                    ).map((cf, idx) => (
                      <tr key={`${cf.date}-${cf.type}-${cf.asset}-${idx}`}>
                        <td className="mono">{cf.date}</td>
                        <td className="mono">{cf.type}</td>
                        <td className="mono">{cf.asset}</td>
                        <td className={`mono ${signedClass(cf.amount, showMode)}`}>
                          {money(cf.amount, showMode)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
          </div>
          <div className="workspace-col">
          <Panel label="Perioden-Rendite">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Periode</th>
                    <th>Von</th>
                    <th>Bis</th>
                    <th>Rendite</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.periods.map((p) => (
                    <tr key={p.label}>
                      <td>{p.label}</td>
                      <td className="mono">{p.start_date}</td>
                      <td className="mono">{p.end_date}</td>
                      <td className={`mono ${signedClass(p.period_return, showMode)}`}>
                        {pct(p.period_return, showMode)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          {overview.annual_returns && overview.annual_returns.length > 0 ? (
            <Panel
              label="Jahres-Rendite"
              meta={`${overview.annual_returns.length} JAHRE`}
            >
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Jahr</th>
                      <th title={METRIC_HINTS.yearClose}>Abschluss</th>
                      <th title={METRIC_HINTS.yearToDate}>Bis heute</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.annual_returns.map((row) => (
                      <tr key={row.label}>
                        <td className="mono">{row.label}</td>
                        <td className={`mono ${signedClass(row.year_return, showMode)}`}>
                          {pct(row.year_return, showMode)}
                        </td>
                        <td className={`mono ${signedClass(row.return_to_date, showMode)}`}>
                          {row.return_to_date == null ? "—" : pct(row.return_to_date, showMode)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
          {!scopeAccountId && !positionIsin && (overview.accounts_summary?.length ?? 0) > 0 ? (
            <Panel
              label="Depots"
              meta={`${overview.accounts_summary?.length ?? 0} KONTEN`}
              className="depot-panel"
            >
              <div className="depot-grid">
                {(overview.accounts_summary ?? []).map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    className="depot-card"
                    onClick={() =>
                      navigatePortfolio({
                        kind: "depot",
                        accountId: acc.id,
                        positionIsin: null,
                      })
                    }
                  >
                    <strong>{acc.name}</strong>
                    <span className="mono">
                      NAV {money(acc.nav, showMode)}
                      <span className="muted depot-returns">
                        {" "}
                        (IRR {pct(acc.irr, showMode)} · einfach{" "}
                        {pct(acc.simple_return, showMode)})
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </Panel>
          ) : null}
          </div>
            </>
          )}
        </div>
      )}

      {tab === "lots" && (
        <Panel label="FIFO Lots" meta={`${lots.length} ZEILEN`}>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <SortHeader
                    label="Asset"
                    column="display_id"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Depot"
                    column="account_name"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Datum"
                    column="open_date"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Status"
                    column="status"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Menge"
                    column="open_qty"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Einstand"
                    column="unit_cost"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Marktkurs"
                    column="mark_price"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="u. Gewinn"
                    column="unrealized_gain"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="u. %"
                    column="unrealized_gain_pct"
                    sort={lotsSort}
                    onSort={(column) => setLotsSort((s) => toggleSort(s, column))}
                  />
                  <th>Beleg</th>
                </tr>
              </thead>
              <tbody>
                {sortRows(lots, lotsSort).map((lot) => (
                  <tr key={lot.id}>
                    <td className="mono">{lot.display_id ?? lot.isin}</td>
                    <td>{lot.account_name || lot.account_id || "—"}</td>
                    <td className="mono">{lot.open_date}</td>
                    <td>{lot.status}</td>
                    <td className="mono">{qty(lot.open_qty, showMode)}</td>
                    <td className="mono">{money(lot.unit_cost, showMode)}</td>
                    <td className="mono">{money(lot.mark_price, showMode)}</td>
                    <td className={`mono ${signedClass(lot.unrealized_gain, showMode)}`}>
                      {money(lot.unrealized_gain, showMode)}
                    </td>
                    <td className={`mono ${signedClass(lot.unrealized_gain_pct, showMode)}`}>
                      {pctPoints(lot.unrealized_gain_pct, showMode)}
                    </td>
                    <td>
                      {lot.paperless_doc_id != null ? (
                        <div className="doc-cell">
                          <span className="mono">{lot.paperless_doc_id}</span>
                          {paperlessSettings?.document_base_url ? (
                            <a
                              className="doc-link"
                              href={`${paperlessSettings.document_base_url}/documents/${lot.paperless_doc_id}`}
                              target="_blank"
                              rel="noreferrer"
                              title={`Paperless Dokument #${lot.paperless_doc_id}`}
                              aria-label={`Paperless Dokument ${lot.paperless_doc_id} öffnen`}
                            >
                              <Icon name="paperless" />
                            </a>
                          ) : null}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="doc-link-empty"
                          title="Beleg manuell verknüpfen"
                          aria-label={`Beleg für Lot ${lot.id} verknüpfen`}
                          onClick={() => {
                            setLinkLotId(lot.id);
                            setLinkDocRef("");
                            setError("");
                          }}
                        >
                          —
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {tab === "positions" && overview && (
        <Panel label="Positionen" meta={`${overview.positions.length} ZEILEN`}>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <SortHeader
                    label="Asset"
                    column="display_id"
                    sort={positionsSort}
                    onSort={(column) => setPositionsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Menge"
                    column="open_qty"
                    sort={positionsSort}
                    onSort={(column) => setPositionsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Investiert"
                    column="invested"
                    sort={positionsSort}
                    onSort={(column) => setPositionsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Marktwert"
                    column="market_value"
                    sort={positionsSort}
                    onSort={(column) => setPositionsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Einfache Rendite"
                    column="simple_return"
                    sort={positionsSort}
                    onSort={(column) => setPositionsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="IRR"
                    column="irr"
                    sort={positionsSort}
                    onSort={(column) => setPositionsSort((s) => toggleSort(s, column))}
                  />
                  <SortHeader
                    label="Max DD"
                    column="max_drawdown"
                    sort={positionsSort}
                    onSort={(column) => setPositionsSort((s) => toggleSort(s, column))}
                  />
                </tr>
              </thead>
              <tbody>
                {sortRows(overview.positions, positionsSort).map((p) => (
                  <tr
                    key={p.isin}
                    className="row-link"
                    onClick={() =>
                      navigatePortfolio({
                        kind: "position",
                        accountId: scopeAccountId,
                        positionIsin: p.isin,
                      })
                    }
                  >
                    <td className="mono">
                      <button type="button" className="linkish">
                        {p.display_id ?? p.isin}
                      </button>
                    </td>
                    <td className="mono">{qty(p.open_qty, showMode)}</td>
                    <td className="mono">{money(p.invested, showMode)}</td>
                    <td className="mono">{money(p.market_value, showMode)}</td>
                    <td className={`mono ${signedClass(p.simple_return, showMode)}`}>
                      {pct(p.simple_return, showMode)}
                    </td>
                    <td className={`mono ${signedClass(p.irr, showMode)}`}>
                      {pct(p.irr, showMode)}
                    </td>
                    <td className={`mono ${signedClass(p.max_drawdown, showMode)}`}>
                      {pct(p.max_drawdown, showMode)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {tab === "staging" && (
        <Panel label="Staging Queue" meta={`${staging.length} OFFEN`}>
            <p className="muted">
              Offene Review-Queue aus Paperless. Confirm braucht ein preferred Symbol in der
              Kennungs-Tabelle (Einstellungen → Assets). Historien-Vorschläge nur anzeigen —
              „Übernehmen“ schreibt in die Tabelle.
            </p>
            <div className="settings-actions" style={{ marginBottom: "0.75rem" }}>
              <button type="button" onClick={() => void runPaperlessSync("partial")}>
                Teilsync (≤100)
              </button>
              <button type="button" onClick={() => void runPaperlessSync("full")}>
                Full Sync
              </button>
            </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Doc</th>
                  <th>Status</th>
                  <th>Typ</th>
                  <th>ISIN</th>
                  <th>Symbol</th>
                  <th>Menge</th>
                  <th>Kurs</th>
                  <th>Datum</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {staging.map((item) => {
                  const importable =
                    item.payload.importable !== false && item.payload.wp_typ !== "OTHER";
                  const mapping = item.mapping;
                  const canConfirm = item.can_confirm === true;
                  const mappingHint = mapping?.wkn_conflict
                    ? mapping.wkn_conflict.message
                    : mapping?.needs_mapping
                      ? mapping.suggested_symbol
                        ? `Kein Mapping — Vorschlag: ${mapping.suggested_symbol}`
                        : "Kein preferred Symbol in der Kennungs-Tabelle"
                      : mapping?.preferred_symbol
                        ? `Import: ${mapping.preferred_symbol}`
                        : null;
                  const currencyHint = item.currency_warning?.message ?? null;
                  const currencyCode = item.payload.currency?.trim().toUpperCase();
                  const priceLabel = `${money(item.payload.unit_price, showMode)}${
                    currencyCode ? ` ${currencyCode}` : ""
                  }`;
                  return (
                  <tr key={item.id}>
                    <td className="mono">{item.id}</td>
                    <td>
                      <div className="doc-cell">
                        <span className="mono">{item.paperless_doc_id}</span>
                        {paperlessSettings?.document_base_url ? (
                          <a
                            className="doc-link"
                            href={`${paperlessSettings.document_base_url}/documents/${item.paperless_doc_id}`}
                            target="_blank"
                            rel="noreferrer"
                            title={`Paperless Dokument #${item.paperless_doc_id}`}
                            aria-label={`Paperless Dokument ${item.paperless_doc_id} öffnen`}
                          >
                            <Icon name="paperless" />
                          </a>
                        ) : null}
                      </div>
                    </td>
                    <td>{item.status}</td>
                    <td>{item.payload.wp_typ ?? "—"}</td>
                    <td className="mono">{item.payload.isin ?? item.payload.symbol ?? "—"}</td>
                    <td>
                      <div className="doc-cell">
                        <span className="mono">
                          {mapping?.preferred_symbol ??
                            mapping?.suggested_symbol ??
                            "—"}
                        </span>
                        {(mapping?.needs_mapping || mapping?.wkn_conflict) && (
                          <button
                            type="button"
                            className="linkish"
                            onClick={() => void openAssetsFromStaging(item)}
                          >
                            Tabelle
                          </button>
                        )}
                      </div>
                      {mappingHint ? <p className="muted">{mappingHint}</p> : null}
                      {currencyHint ? <p className="muted">{currencyHint}</p> : null}
                    </td>
                    <td className="mono">{qty(item.payload.quantity, showMode)}</td>
                    <td className="mono">{priceLabel}</td>
                    <td className="mono">{item.payload.trade_date ?? "—"}</td>
                    <td className="row-actions">
                      {mapping?.needs_mapping && mapping.suggested_symbol ? (
                        <button
                          type="button"
                          onClick={() => void onApplySuggestion(item)}
                          title="Historien-Vorschlag in Kennungs-Tabelle schreiben"
                        >
                          Übernehmen
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="primary"
                        disabled={!canConfirm || !importable}
                        title={
                          !importable
                            ? "Typ OTHER / nicht importierbar — in Paperless korrigieren"
                            : mapping?.wkn_conflict
                              ? mapping.wkn_conflict.message
                              : mapping?.needs_mapping
                                ? "Preferred Symbol fehlt — Kennungs-Tabelle pflegen"
                                : currencyHint
                                  ? currencyHint
                                  : undefined
                        }
                        onClick={() =>
                          void runAction(`Confirm #${item.id}`, () => api.stagingConfirm(item.id))
                        }
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        disabled={item.status === "imported" || item.status === "rejected"}
                        onClick={() =>
                          void runAction(`Reject #${item.id}`, () => api.stagingReject(item.id))
                        }
                      >
                        Reject
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {staging.length === 0 && <p className="muted">Keine offenen Staging-Einträge.</p>}
        </Panel>
      )}

      {tab === "simulator" && (
        <div className="workspace workspace-sim">
          <Panel label="What-If Verkauf">
            <form className="form" onSubmit={onSimulate}>
              <label>
                ISIN / Asset-Key
                <input name="isin" required placeholder="IE00BK5BQT80" />
              </label>
              <label>
                Depot
                <select
                  value={simAccountId}
                  onChange={(e) => setSimAccountId(e.target.value)}
                >
                  <option value="">Automatisch (ein Depot)</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Stückzahl
                <input name="quantity" required placeholder="10" />
              </label>
              <label>
                Kurs (optional)
                <input name="unit_price" placeholder="aktueller Marktkurs" />
              </label>
              <label>
                Gebühr
                <input name="fee" defaultValue="0" />
              </label>
              <button className="primary" type="submit">
                Simulieren
              </button>
            </form>
          </Panel>
          <Panel label="Ergebnis" offset>
            {simResult ? (
              <div className="sim-result">
                <p>
                  Realisierter Gewinn:{" "}
                  <strong className={`mono ${signedClass(String(simResult.realized_gain), showMode)}`}>
                    {money(String(simResult.realized_gain), showMode)}
                  </strong>
                </p>
                <p>
                  Geschätzte Steuer:{" "}
                  <strong className="mono">
                    {money(String(simResult.estimated_tax), showMode)}
                  </strong>
                </p>
                <p>
                  Nach Steuer:{" "}
                  <strong className={`mono ${signedClass(String(simResult.net_after_tax), showMode)}`}>
                    {money(String(simResult.net_after_tax), showMode)}
                  </strong>
                </p>
                <pre className="mono">
                  {showMode
                    ? "[Show-Modus aktiv — Lot-Details ausgeblendet]"
                    : JSON.stringify(simResult.lots, null, 2)}
                </pre>
              </div>
            ) : (
              <p className="muted">Noch keine Simulation — Parameter links ausfüllen.</p>
            )}
          </Panel>
        </div>
      )}

      {tab === "settings" && (
        <div className="settings-workspace">
          <nav className="nav subnav" aria-label="Einstellungen">
            {SETTINGS_SECTIONS.map((section) => (
              <button
                key={section.id}
                type="button"
                className={settingsSection === section.id ? "active" : ""}
                onClick={() => void requestSettingsSection(section.id)}
              >
                {section.label}
              </button>
            ))}
          </nav>

          {settingsSection === "ops" && (
            <Panel label="Wartung / Ops">
              <p className="muted">
                Server-Jobs zum Nachziehen und Neuaufbauen. Dieselben Aktionen liegen als kleine Icons
                rechts in der Topbar — hier mit Labels und Kurzhinweisen. Full Sync Paperless bleibt
                unter Staging (alle Seiten); hier nur Teilsync.
              </p>
              <div className="ops-list">
                {OPS_ACTIONS.map((action) => (
                  <div key={action.id} className="ops-row">
                    <div className="ops-copy">
                      <strong>{action.label}</strong>
                      <span className="muted">{action.hint}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void runAction(action.label, action.run)}
                    >
                      Ausführen
                    </button>
                  </div>
                ))}
              </div>
              <p className="muted" style={{ marginTop: "0.75rem" }}>
                Full Sync inkl. Fortschritt:{" "}
                <button
                  type="button"
                  className="linkish"
                  onClick={() => void requestTabChange("staging")}
                >
                  Staging öffnen
                </button>
                .
              </p>
            </Panel>
          )}

          {settingsSection === "portfolio" && (
            <Panel label="Portfolio / Steuer & Risiko">
              <p className="muted">
                Freibetrag, risikofreier Zins für Sharpe und Anzeige-Kennung für die Spalte
                „Asset“ in Lots und Positionen (Symbol/Name/WKN/ISIN). Werte sind Schätzungen —
                keine Steuerberatung
                {portfolioSettings
                  ? ` (aktuell Freibetrag ${showMode ? "0,00" : portfolioSettings.tax_allowance_eur} EUR).`
                  : "."}
              </p>
              <form className="form form-wide" onSubmit={(e) => void onSavePortfolio(e)}>
                <label>
                  Steuer-Freibetrag (EUR / Jahr)
                  <input
                    value={allowanceDraft}
                    onChange={(e) => setAllowanceDraft(e.target.value)}
                    placeholder="1000"
                  />
                </label>
                <label>
                  Warnschwelle (0–1, z.B. 0.85 = 85%)
                  <input
                    value={warnPctDraft}
                    onChange={(e) => setWarnPctDraft(e.target.value)}
                    placeholder="0.85"
                  />
                </label>
                <label>
                  Risikofreier Zins (annualisiert, z.B. 0.02)
                  <input
                    value={riskFreeDraft}
                    onChange={(e) => setRiskFreeDraft(e.target.value)}
                    placeholder="0"
                  />
                </label>
                <label>
                  Kennung in Lots / Positionen
                  <select
                    value={assetIdPrefDraft}
                    onChange={(e) =>
                      setAssetIdPrefDraft(
                        e.target.value as "symbol" | "wkn" | "isin" | "name",
                      )
                    }
                  >
                    <option value="symbol">Symbol (Ghostfolio-Standard)</option>
                    <option value="name">Name (display_name)</option>
                    <option value="wkn">WKN (aus Kennungs-Tabelle)</option>
                    <option value="isin">ISIN</option>
                  </select>
                  <span className="muted">
                    Auflösung über Preferred Symbol (Ghostfolio) und ISIN. Bei „Name“ ohne
                    display_name: Fallback Symbol. Einstellung speicherbar.
                  </span>
                </label>
                <button className="primary" type="submit">
                  Speichern
                </button>
              </form>
            </Panel>
          )}

          {settingsSection === "assets" && (
            <Panel label="Assets / Kennungen">
              <p className="muted">
                Übersetzungstabelle ISIN → WKN / preferred Symbol / display_name. Die Tabelle ist
                Source of Truth: Paperless lernt WKN nur, wenn die Zelle leer ist; Abweichungen
                blockieren den Import. Confirm ohne preferred Symbol ist gesperrt. display_name ist
                optional und nur manuell — für lesbare Labels in Lots/Positionen.
              </p>
              <form className="form form-assets" onSubmit={(e) => void onSaveAssets(e)}>
                <div className="table-wrap">
                  <table className="assets-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>ISIN</th>
                        <th>WKN</th>
                        <th>Preferred Symbol</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {assetDraft.map((row, idx) => (
                        <tr key={`${row.isin}-${idx}`}>
                          <td>
                            <input
                              value={row.display_name ?? ""}
                              onChange={(e) => {
                                const next = [...assetDraft];
                                next[idx] = {
                                  ...row,
                                  display_name: e.target.value || null,
                                };
                                setAssetDraft(next);
                              }}
                              placeholder="Vanguard FTSE All-World"
                            />
                          </td>
                          <td>
                            <input
                              className="mono"
                              value={row.isin}
                              onChange={(e) => {
                                const next = [...assetDraft];
                                next[idx] = { ...row, isin: e.target.value };
                                setAssetDraft(next);
                              }}
                              placeholder="IE00BK5BQT80"
                              required
                            />
                          </td>
                          <td>
                            <input
                              className="mono"
                              value={row.wkn ?? ""}
                              onChange={(e) => {
                                const next = [...assetDraft];
                                next[idx] = { ...row, wkn: e.target.value || null };
                                setAssetDraft(next);
                              }}
                              placeholder="A1JX52"
                            />
                          </td>
                          <td>
                            <input
                              className="mono"
                              value={row.preferred_symbol ?? ""}
                              onChange={(e) => {
                                const next = [...assetDraft];
                                next[idx] = {
                                  ...row,
                                  preferred_symbol: e.target.value || null,
                                };
                                setAssetDraft(next);
                              }}
                              placeholder="VWCE.DE"
                            />
                          </td>
                          <td>
                            <button
                              type="button"
                              onClick={() =>
                                setAssetDraft(assetDraft.filter((_, i) => i !== idx))
                              }
                            >
                              Entfernen
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="settings-actions">
                  <button
                    type="button"
                    onClick={() =>
                      setAssetDraft([
                        ...assetDraft,
                        {
                          isin: "",
                          wkn: null,
                          preferred_symbol: null,
                          display_name: null,
                        },
                      ])
                    }
                  >
                    Zeile hinzufügen
                  </button>
                  <button className="primary" type="submit">
                    Speichern
                  </button>
                </div>
              </form>
            </Panel>
          )}

          {settingsSection === "paperless" && (
            <Panel label="Paperless">
              <p className="muted">
                Custom-Fields den PortMetrics-Rollen zuordnen. API-URL/Token/Webhook-Secret bleiben in
                der Env; Mapping, Sync-Filter und öffentliche Web-URL speichern in der Datenbank.
                Handelsdatum = Dokumentdatum in Paperless; Währung kommt aus den Monetary-Feldern.
              </p>
              {paperlessSettings && (
                <p className="muted">
                  Webhook: <span className="mono">{paperlessSettings.webhook_path}</span>
                  {" · "}
                  Secret:{" "}
                  {paperlessSettings.webhook_secret_configured ? "konfiguriert" : "fehlt (Env)"}
                  {" · "}
                  Scheduler-Pull:{" "}
                  {paperlessSettings.paperless_sync_interval_minutes > 0
                    ? `alle ${paperlessSettings.paperless_sync_interval_minutes} Min`
                    : "aus"}
                </p>
              )}
              {paperlessSettings && !paperlessSettings.paperless_configured && (
                <p className="status error">
                  PAPERLESS_URL / PAPERLESS_TOKEN sind nicht konfiguriert — Custom Fields können nicht
                  geladen werden.
                </p>
              )}
              <form className="form form-filters" onSubmit={(e) => void onSavePaperless(e)}>
                <div className="settings-actions">
                  <button type="button" onClick={() => void onTestPaperless()}>
                    Verbindung testen
                  </button>
                  <button type="button" onClick={() => void loadSettings()}>
                    Neu laden
                  </button>
                  <button type="button" onClick={() => void onMatchActivities()}>
                    Belege mit Ghostfolio verknüpfen
                  </button>
                </div>
                <p className="muted">
                  Verknüpfen läuft über unverknüpfte FIFO-Lots → gefilterte Paperless-Docs (Typ +
                  ISIN + Datum + Stück; Kurs als Tie-Breaker). Vor dem Lauf: Scope-Preview inkl.
                  Warnung ohne Filter / bei vielen Docs. Getroffene Staging-Zeilen werden auf
                  imported gesetzt (nicht mehr in der offenen Queue). Kein Ghostfolio-Import.
                </p>
                {(paperlessSettings?.role_meta ?? FALLBACK_ROLE_META).map((meta) => (
                  <label key={meta.role}>
                    {meta.label}
                    <span className="muted">
                      {" "}
                      — {meta.required ? "Pflicht" : "Optional"}
                      {meta.hint ? ` · ${meta.hint}` : ""}
                    </span>
                    <select
                      value={fieldMapDraft[meta.role] ?? ""}
                      onChange={(e) =>
                        setFieldMapDraft((prev) => ({ ...prev, [meta.role]: e.target.value }))
                      }
                    >
                      <option value="">— nicht zugeordnet —</option>
                      {customFields.map((field) => (
                        <option key={field.id} value={String(field.id)}>
                          {field.name ?? `Field #${field.id}`} (#{field.id})
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                {paperlessSettings?.notes && (
                  <p className="muted">{Object.values(paperlessSettings.notes).join(" · ")}</p>
                )}
                <label>
                  Paperless Web-URL (Browser)
                  <input
                    value={publicUrlDraft}
                    onChange={(e) => setPublicUrlDraft(e.target.value)}
                    placeholder="https://paperless.example.com"
                  />
                  <span className="muted">
                    Für Doc-Links in Staging und FIFO-Lots. Fallback: PAPERLESS_URL aus Env
                    {paperlessSettings?.document_base_url
                      ? ` (aktuell ${paperlessSettings.document_base_url})`
                      : ""}
                    .
                  </span>
                </label>
                <fieldset className="filter-fieldset">
                  <legend>Sync-Filter (Tags / Dokumententypen)</legend>
                  <p className="muted">
                    Mehrere Tags = ODER, mehrere Dokumententypen = ODER; Tags und Typen zusammen =
                    UND. Speicherung als ID (+ Name zur Anzeige). Teilsync: neueste ≤100 (auch ohne
                    Filter). Full Sync: alle Seiten — ohne Filter erscheint eine Warnung. Webhook
                    nutzt diesen Filter nicht, prüft aber weiterhin Pflichtfelder.
                  </p>
                  {paperlessSettings?.tag ? (
                    <p className="muted">
                      Legacy-Tag aus Env/Altbestand:{" "}
                      <span className="mono">{paperlessSettings.tag}</span> (wird beim Speichern der
                      ID-Filter abgelöst).
                    </p>
                  ) : null}
                  <div className="filter-grid">
                    <SyncFilterPicker
                      label="Tags"
                      items={paperlessTags}
                      selected={syncTagsDraft}
                      onChange={setSyncTagsDraft}
                      emptyHint="Keine Tags geladen — Verbindung testen."
                    />
                    <SyncFilterPicker
                      label="Dokumententypen"
                      items={paperlessDocTypes}
                      selected={syncDocTypesDraft}
                      onChange={setSyncDocTypesDraft}
                      emptyHint="Keine Typen geladen — Verbindung testen."
                    />
                  </div>
                </fieldset>
                <button className="primary" type="submit">
                  Speichern
                </button>
              </form>
            </Panel>
          )}

          {settingsSection === "ghostfolio" && (
            <Panel label="Ghostfolio">
              <p className="muted">
                Defaults für den Paperless→Ghostfolio-Import, Depot-Karten und welche Depots die
                Startseite zusammenzählt. Die Karten-Auswahl liegt bei den Paperless-Settings, die
                Startübersicht bei den Overview-Einstellungen.
              </p>
              <form className="form form-wide" onSubmit={(e) => void onSaveGhostfolio(e)}>
                <label>
                  Default-Depot (Import)
                  <select
                    value={accountDraft}
                    onChange={(e) => setAccountDraft(e.target.value)}
                  >
                    <option value="">(kein Default)</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                  {accountDraft &&
                    !accounts.some((acc) => acc.id === accountDraft) && (
                      <span className="muted">
                        Gespeicherte ID ist unbekannt — bitte neu wählen oder Sync ausführen.
                      </span>
                    )}
                </label>
                <label>
                  Ghostfolio Data Source
                  <input
                    value={dataSourceDraft}
                    onChange={(e) => setDataSourceDraft(e.target.value)}
                    placeholder="YAHOO"
                  />
                </label>
                <fieldset className="filter-col">
                  <legend className="mono">Depots</legend>
                  <p className="muted">
                    Karte: Depot als Kachel anzeigen. Ausgeblendete Konten (z. B. leeres „My
                    Account“) bleiben in Lots, Simulator und Deep-Links nutzbar. Startübersicht:
                    dieses Depot in die Standard-Summe auf der Startseite nehmen. Solange alle
                    Depots angehakt sind, gelten auch neu synchronisierte Depots. Eine engere
                    Auswahl lässt neue Depots außen vor, bis du sie anhakt. „Alle Depots“ bleibt
                    in der Navigation.
                  </p>
                  {accounts.length === 0 ? (
                    <p className="muted">Keine Konten — zuerst Ghostfolio-Sync ausführen.</p>
                  ) : (
                    <div className="depot-pref">
                      <div className="depot-pref-row depot-pref-head">
                        <span>Depot</span>
                        <span>Karte</span>
                        <span>Startübersicht</span>
                      </div>
                      {accounts.map((acc) => {
                        const cardVisible = !hiddenAccountIdsDraft.includes(acc.id);
                        const inHome =
                          includedAccountIdsDraft == null ||
                          includedAccountIdsDraft.includes(acc.id);
                        return (
                          <div key={acc.id} className="depot-pref-row">
                            <span>{acc.name}</span>
                            <label className="check-row depot-pref-check">
                              <input
                                type="checkbox"
                                checked={cardVisible}
                                aria-label={`${acc.name} als Karte`}
                                onChange={() => {
                                  setHiddenAccountIdsDraft((prev) =>
                                    cardVisible
                                      ? [...prev, acc.id]
                                      : prev.filter((id) => id !== acc.id),
                                  );
                                }}
                              />
                            </label>
                            <label className="check-row depot-pref-check">
                              <input
                                type="checkbox"
                                checked={inHome}
                                aria-label={`${acc.name} in der Startübersicht`}
                                onChange={() => toggleHomeDepot(acc.id)}
                              />
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </fieldset>
                <button className="primary" type="submit">
                  Speichern
                </button>
              </form>
            </Panel>
          )}
        </div>
      )}

      {linkLotId != null && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => {
            setLinkLotId(null);
            setLinkDocRef("");
          }}
        >
          <div
            className="modal-panel"
            role="dialog"
            aria-labelledby="link-doc-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="link-doc-title">Beleg verknüpfen</h3>
            <p className="muted">Lot #{linkLotId} — Paperless-Doc-ID oder Dokument-URL.</p>
            <form className="form" onSubmit={(e) => void onSubmitLotDocumentLink(e)}>
              <label>
                Dokument
                <input
                  value={linkDocRef}
                  onChange={(e) => setLinkDocRef(e.target.value)}
                  placeholder="42 oder https://…/documents/42/"
                  autoFocus
                />
              </label>
              <div className="row-actions">
                <button className="primary" type="submit">
                  Verknüpfen
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLinkLotId(null);
                    setLinkDocRef("");
                  }}
                >
                  Abbrechen
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {kpiEditOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!kpiEditSaving) setKpiEditOpen(false);
          }}
        >
          <div
            className="modal-panel modal-wide"
            role="dialog"
            aria-labelledby="kpi-edit-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="kpi-edit-title">Kennzahlen anpassen</h3>
            <p className="muted">
              Sichtbarkeit und Reihenfolge. Hero = volle Breite. Mindestens eine Kennzahl sichtbar.
            </p>
            <div className="kpi-edit-list">
              {kpiEditOrder.map((id, index) => {
                const def = KPI_BY_ID[id];
                const visible = kpiEditVisible.has(id);
                return (
                  <div key={id} className="kpi-edit-row">
                    <input
                      type="radio"
                      name="kpi-hero"
                      title="Als Hero"
                      checked={kpiEditHero === id}
                      disabled={!visible}
                      onChange={() => setKpiEditHero(id)}
                      aria-label={`${def.label} als Hero`}
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={() => toggleKpiVisible(id)}
                      />
                      <span>{def.label}</span>
                    </label>
                    <div className="row-actions">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveKpiEdit(id, -1)}
                        aria-label={`${def.label} nach oben`}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        disabled={index === kpiEditOrder.length - 1}
                        onClick={() => moveKpiEdit(id, 1)}
                        aria-label={`${def.label} nach unten`}
                      >
                        ▼
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="row-actions">
              <button
                className="primary"
                type="button"
                disabled={kpiEditSaving || kpiEditVisible.size === 0}
                onClick={() => void onSaveKpiEdit()}
              >
                Speichern
              </button>
              <button type="button" disabled={kpiEditSaving} onClick={() => void onResetKpiEdit()}>
                Standard
              </button>
              <button type="button" disabled={kpiEditSaving} onClick={() => setKpiEditOpen(false)}>
                Abbrechen
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog request={confirmRequest} onSettle={settleConfirm} />
    </div>
  );
}
