"""Overview KPI layout prefs (app_settings key `overview`)."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from portmetrics.db.models import AppSetting

OVERVIEW_SETTINGS_KEY = "overview"

# Stable catalog IDs — must stay in sync with web/src/overviewKpis.ts
KNOWN_KPI_IDS: tuple[str, ...] = (
    "nav",
    "invested",
    "unrealized_gain",
    "cagr",
    "irr_mwr",
    "simple_return",
    "max_drawdown",
    "volatility",
    "sharpe",
    "tax_allowance_remaining",
    "dividends_ytd",
    "interest_ytd",
    "dividends_total",
)

KNOWN_KPI_ID_SET = frozenset(KNOWN_KPI_IDS)
DEFAULT_KPI_IDS: list[str] = list(KNOWN_KPI_IDS)
DEFAULT_HERO_ID = "nav"


def empty_overview_settings() -> dict[str, Any]:
    return {
        "kpi_ids": list(DEFAULT_KPI_IDS),
        "hero_id": DEFAULT_HERO_ID,
        # None = every depot in the default home aggregate.
        "included_account_ids": None,
    }


def normalize_included_account_ids(
    raw: Any,
    *,
    known_ids: set[str] | None = None,
) -> list[str] | None:
    """Allowlist for the home aggregate.

    None means every depot (including ones synced later). A non-empty list is
    that explicit subset. An empty list is rejected so it cannot be read as
    "all". When ``known_ids`` is provided, unknown ids are dropped; a list that
    then covers every known depot collapses back to None.
    """
    if raw is None:
        return None
    if not isinstance(raw, list):
        raise ValueError("included_account_ids must be a list or null")

    seen: set[str] = set()
    cleaned: list[str] = []
    for item in raw:
        aid = str(item or "").strip()
        if not aid or aid in seen:
            continue
        seen.add(aid)
        cleaned.append(aid)
    if not cleaned:
        raise ValueError("Mindestens ein Depot muss in der Startübersicht bleiben")

    if known_ids:
        cleaned = [aid for aid in cleaned if aid in known_ids]
        if not cleaned or set(cleaned) == known_ids:
            return None
    return cleaned


def _included_from_raw(raw: Any) -> list[str] | None:
    """Lenient read path: bad or empty stored values mean every depot."""
    if raw is None or not isinstance(raw, list):
        return None
    try:
        return normalize_included_account_ids(raw)
    except ValueError:
        return None


def normalize_overview_settings(raw: Any) -> dict[str, Any]:
    """Filter unknown IDs, enforce ≥1 visible KPI, resolve hero."""
    base = empty_overview_settings()
    if not isinstance(raw, dict):
        return base

    raw_ids = raw.get("kpi_ids")
    if not isinstance(raw_ids, list):
        raw_ids = base["kpi_ids"]

    seen: set[str] = set()
    kpi_ids: list[str] = []
    for item in raw_ids:
        kid = str(item or "").strip()
        if kid in KNOWN_KPI_ID_SET and kid not in seen:
            seen.add(kid)
            kpi_ids.append(kid)

    if not kpi_ids:
        kpi_ids = list(DEFAULT_KPI_IDS)

    hero = str(raw.get("hero_id") or "").strip()
    if hero not in kpi_ids:
        hero = kpi_ids[0]

    included = _included_from_raw(raw.get("included_account_ids"))
    return {"kpi_ids": kpi_ids, "hero_id": hero, "included_account_ids": included}


def get_overview_settings(session: Session) -> dict[str, Any]:
    row = session.get(AppSetting, OVERVIEW_SETTINGS_KEY)
    if row is None:
        return empty_overview_settings()
    return normalize_overview_settings(row.value)


def save_overview_settings(session: Session, payload: dict[str, Any]) -> dict[str, Any]:
    """Merge partial payloads so a KPI save does not clear the depot allowlist."""
    current = get_overview_settings(session)
    body = payload if isinstance(payload, dict) else {}
    merged: dict[str, Any] = {
        "kpi_ids": body["kpi_ids"] if "kpi_ids" in body else current["kpi_ids"],
        "hero_id": body["hero_id"] if "hero_id" in body else current["hero_id"],
        "included_account_ids": current.get("included_account_ids"),
    }
    if "included_account_ids" in body:
        from portmetrics.sync.accounts import list_accounts

        known = {row["id"] for row in list_accounts(session)}
        merged["included_account_ids"] = normalize_included_account_ids(
            body.get("included_account_ids"),
            known_ids=known or None,
        )
    value = normalize_overview_settings(merged)
    row = session.get(AppSetting, OVERVIEW_SETTINGS_KEY)
    if row is None:
        session.add(AppSetting(key=OVERVIEW_SETTINGS_KEY, value=value))
    else:
        row.value = value
    session.flush()
    return get_overview_settings(session)
