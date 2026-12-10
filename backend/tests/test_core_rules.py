from datetime import UTC, datetime, timedelta
import asyncio

import httpx
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

from app.core.database import Base
from app.core.permissions import OWNER_ONLY_PERMISSIONS, STAFF_PERMISSIONS
from app.core.security import create_qr_token, decode_token, hash_password, verify_password
from app.main import app as fastapi_app
import app.models  # noqa: F401
from app.services.billing import _split_tax_from_gross
from app.services.membership import compute_membership_expiry


def test_health_endpoint():
    async def _call():
        transport = httpx.ASGITransport(app=fastapi_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get("/api/health")

    res = asyncio.run(_call())
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_password_hash_and_verify():
    hashed = hash_password("StrongPass!123")
    assert hashed != "StrongPass!123"
    assert verify_password("StrongPass!123", hashed)
    assert not verify_password("wrong", hashed)


def test_qr_token_is_opaque_and_validates():
    token = create_qr_token(customer_id="cust-uuid-123", cart_id="cart-uuid-456", ttl_minutes=15)
    decoded = decode_token(token)
    assert decoded["purpose"] == "pos_cart_qr"
    assert decoded["cid"] == "cust-uuid-123"
    assert "mobile" not in decoded


def test_membership_expiry_durations():
    start = datetime(2026, 1, 15, 10, 0, tzinfo=UTC)
    assert compute_membership_expiry(start, 90, "DAYS") == start + timedelta(days=90)
    assert compute_membership_expiry(start, 1, "MONTHS") == datetime(2026, 2, 15, 10, 0, tzinfo=UTC)
    assert compute_membership_expiry(start, 1, "YEARS") == datetime(2027, 1, 15, 10, 0, tzinfo=UTC)


def test_tax_inclusive_and_exclusive_calculation():
    taxable, tax, total = _split_tax_from_gross(11800, 1800, True)
    assert total == 11800
    assert taxable == 10000
    assert tax == 1800

    taxable2, tax2, total2 = _split_tax_from_gross(10000, 1800, False)
    assert taxable2 == 10000
    assert tax2 == 1800
    assert total2 == 11800


def test_owner_only_permissions_defined():
    all_keys = {k for k, _, _ in STAFF_PERMISSIONS}
    assert OWNER_ONLY_PERMISSIONS.issubset(all_keys)
    assert "cash.shift.close" in OWNER_ONLY_PERMISSIONS
    assert "cash.movement.create" in OWNER_ONLY_PERMISSIONS


def test_all_postgresql_tables_compile():
    assert len(Base.metadata.tables) >= 80
    for table in Base.metadata.sorted_tables:
        ddl = str(CreateTable(table).compile(dialect=postgresql.dialect()))
        assert "CREATE TABLE" in ddl
