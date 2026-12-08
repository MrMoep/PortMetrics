import pytest

from portmetrics.settings.overview import (
    DEFAULT_KPI_IDS,
    empty_overview_settings,
    normalize_included_account_ids,
    normalize_overview_settings,
    save_overview_settings,
)


def test_normalize_defaults_and_filters_unknown() -> None:
    assert normalize_overview_settings(None) == empty_overview_settings()
    assert normalize_overview_settings({"kpi_ids": []})["kpi_ids"] == list(DEFAULT_KPI_IDS)

    saved = normalize_overview_settings(
        {
            "kpi_ids": ["tax_allowance_remaining", "bogus", "nav", "nav"],
            "hero_id": "tax_allowance_remaining",
        }
    )
    assert saved["kpi_ids"] == ["tax_allowance_remaining", "nav"]
    assert saved["hero_id"] == "tax_allowance_remaining"


def test_normalize_hero_fallback() -> None:
    saved = normalize_overview_settings({"kpi_ids": ["invested", "cagr"], "hero_id": "nav"})
    assert saved["hero_id"] == "invested"


def test_included_account_ids_default_and_allowlist() -> None:
    assert empty_overview_settings()["included_account_ids"] is None
    assert normalize_overview_settings({})["included_account_ids"] is None
    saved = normalize_overview_settings(
        {"included_account_ids": [" child ", "mine", "mine", ""]}
    )
    assert saved["included_account_ids"] == ["child", "mine"]
    with pytest.raises(ValueError):
        normalize_included_account_ids([])
    assert normalize_included_account_ids(
        ["mine", "gone"],
        known_ids={"mine", "child"},
    ) == ["mine"]
    assert (
        normalize_included_account_ids(["child", "mine"], known_ids={"mine", "child"})
        is None
    )


def test_save_overview_settings_merges_partial_payloads(db_session) -> None:
    from datetime import UTC, datetime
    from decimal import Decimal

    from portmetrics.db.models import Account

    now = datetime.now(UTC)
    db_session.add(
        Account(
            id="mine",
            name="Eigen",
            currency="EUR",
            balance=Decimal("0"),
            synced_at=now,
        )
    )
    db_session.add(
        Account(
            id="child",
            name="Kind",
            currency="EUR",
            balance=Decimal("0"),
            synced_at=now,
        )
    )
    db_session.flush()

    kpis = save_overview_settings(
        db_session,
        {"kpi_ids": ["nav", "invested"], "hero_id": "invested"},
    )
    assert kpis["included_account_ids"] is None
    assert kpis["hero_id"] == "invested"

    depots = save_overview_settings(db_session, {"included_account_ids": ["mine", "gone"]})
    assert depots["included_account_ids"] == ["mine"]
    assert depots["kpi_ids"] == ["nav", "invested"]
    assert depots["hero_id"] == "invested"

    cleared = save_overview_settings(
        db_session,
        {"included_account_ids": ["mine", "child"]},
    )
    assert cleared["included_account_ids"] is None
    assert cleared["hero_id"] == "invested"

    with pytest.raises(ValueError):
        save_overview_settings(db_session, {"included_account_ids": []})
