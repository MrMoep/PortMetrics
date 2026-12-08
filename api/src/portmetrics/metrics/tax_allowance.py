"""Tax allowance (Freibetrag) tracker from FIFO realized gains + income."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import false, or_, select
from sqlalchemy.orm import Session

from portmetrics.db.models import Activity, LotConsumption
from portmetrics.fifo.engine import split_account_ids
from portmetrics.settings.portfolio import get_portfolio_settings

ZERO = Decimal("0")


def _account_filter(account_ids: list[str] | None):
    if account_ids is None:
        return None
    concrete, unassigned = split_account_ids(account_ids)
    clauses = []
    if concrete:
        clauses.append(Activity.account_id.in_(concrete))
    if unassigned:
        clauses.append(Activity.account_id.is_(None))
    if not clauses:
        return false()
    return or_(*clauses)


def _d(value: Decimal | int | str | None) -> Decimal:
    if value is None:
        return ZERO
    return Decimal(str(value))


def realized_gains_for_year(
    session: Session,
    year: int,
    *,
    account_ids: list[str] | None = None,
) -> Decimal:
    """Sum LotConsumption.realized_gain for sells in the given calendar year."""
    stmt = (
        select(LotConsumption.realized_gain)
        .join(Activity, Activity.id == LotConsumption.sell_activity_id)
        .where(Activity.type == "SELL")
        .where(Activity.trade_date >= date(year, 1, 1))
        .where(Activity.trade_date <= date(year, 12, 31))
    )
    account_clause = _account_filter(account_ids)
    if account_clause is not None:
        stmt = stmt.where(account_clause)
    rows = session.execute(stmt).all()
    total = ZERO
    for (gain,) in rows:
        total += Decimal(str(gain))
    return total


def income_for_year(
    session: Session,
    year: int,
    *,
    activity_type: str,
    account_ids: list[str] | None = None,
) -> Decimal:
    """Gross DIVIDEND or INTEREST for the calendar year (qty × unit_price)."""
    stmt = (
        select(Activity)
        .where(Activity.type == activity_type)
        .where(Activity.trade_date >= date(year, 1, 1))
        .where(Activity.trade_date <= date(year, 12, 31))
    )
    account_clause = _account_filter(account_ids)
    if account_clause is not None:
        stmt = stmt.where(account_clause)
    rows = session.scalars(stmt).all()
    total = ZERO
    for activity in rows:
        total += _d(activity.quantity) * _d(activity.unit_price)
    return total


def tax_allowance_payload(
    session: Session,
    *,
    as_of: date | None = None,
    account_ids: list[str] | None = None,
) -> dict:
    """
    Compare YTD taxable Kapitalerträge to configured Freibetrag.

    Taxable ≈ max(0, net realized gains) + gross dividends + gross interest.
    Note: Schätzung — keine Steuerberatung. No Teilfreistellung / Quellensteuer.
    """
    end = as_of or date.today()
    year = end.year
    settings = get_portfolio_settings(session)
    allowance = Decimal(settings["tax_allowance_eur"])
    warn_pct = Decimal(settings["tax_warn_pct"])
    realized = realized_gains_for_year(session, year, account_ids=account_ids)
    dividends_ytd = income_for_year(
        session, year, activity_type="DIVIDEND", account_ids=account_ids
    )
    interest_ytd = income_for_year(
        session, year, activity_type="INTEREST", account_ids=account_ids
    )
    # Only positive net gains consume the allowance (DE-style simplification).
    gains_taxable = max(ZERO, realized)
    taxable = gains_taxable + dividends_ytd + interest_ytd
    remaining = allowance - taxable
    used_pct = (taxable / allowance) if allowance > 0 else ZERO
    warn = bool(allowance > 0 and used_pct >= warn_pct)
    return {
        "year": year,
        "allowance": str(allowance),
        "realized_ytd": str(realized),
        "dividends_ytd": str(dividends_ytd),
        "interest_ytd": str(interest_ytd),
        "taxable_ytd": str(taxable),
        "remaining": str(remaining),
        "used_pct": str(used_pct.quantize(Decimal("0.0001"))),
        "warn": warn,
        "warn_pct": str(warn_pct),
        "scope": "accounts" if account_ids is not None else "person",
    }
