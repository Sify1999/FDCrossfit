"""pytest conftest — sets up a disposable PostgreSQL test database and
provides fixtures for authenticated API testing.

Usage:
  1. A Postgres container must be running on localhost:55433.
     You can start one with:
       docker run -d --name fd-test-pg -e POSTGRES_USER=fd_crossfit \\
         -e POSTGRES_PASSWORD=changeme -e POSTGRES_DB=fd_crossfit_test \\
         -p 55433:5432 postgres:16-alpine

  2. Run:  env/Scripts/python.exe -m pytest tests/ -v
"""

from __future__ import annotations

import os
from typing import AsyncGenerator

import psycopg2
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient



# Set test DB env vars BEFORE importing the app.
os.environ.setdefault("POSTGRES_HOST", "localhost")
os.environ.setdefault("POSTGRES_PORT", "55433")
os.environ.setdefault("POSTGRES_DB", "fd_crossfit_test")
os.environ.setdefault("POSTGRES_USER", "fd_crossfit")
os.environ.setdefault("POSTGRES_PASSWORD", "changeme")
os.environ.setdefault("ENVIRONMENT", "test")

from app.core.config import get_settings
get_settings.cache_clear()

from app.db.base import Base
from app.main import app
from app.services.message import reset_rate_store_for_testing

# Sync connection for table truncation (avoids async engine loop conflicts).
_DSN = (
    f"host={os.environ['POSTGRES_HOST']} port={os.environ['POSTGRES_PORT']} "
    f"dbname={os.environ['POSTGRES_DB']} user={os.environ['POSTGRES_USER']} "
    f"password={os.environ['POSTGRES_PASSWORD']}"
)

@pytest.fixture(autouse=True)
def _clean_db() -> None:
    """Before each test, truncate all tables and reset rate limits."""
    reset_rate_store_for_testing()
    # Disable rate limits for tests so rapid messages work.
    import app.services.message as msg_svc
    msg_svc.MESSAGE_COOLDOWN_SECONDS = 0
    msg_svc.MESSAGE_MAX_PER_HOUR = 10000
    msg_svc.CONVERSATION_MAX_PER_HOUR = 10000
    msg_svc.LOOKUP_MAX_PER_MINUTE = 10000
    conn = psycopg2.connect(_DSN)
    conn.autocommit = True
    try:
        cur = conn.cursor()
        for table in reversed(Base.metadata.sorted_tables):
            cur.execute(f'DELETE FROM "{table.name}"')
        cur.close()
    finally:
        conn.close()


@pytest_asyncio.fixture(scope="session")
async def client() -> AsyncGenerator[AsyncClient, None]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.fixture
def _anyio_backend() -> str:
    return "asyncio"


# ─── User + token helpers ─────────────────────────────────────────────

_USER_COUNTER = 0


async def _register(client: AsyncClient, **kw) -> dict:
    global _USER_COUNTER  # noqa: PLW0603
    _USER_COUNTER += 1
    payload = {
        "email": f"user{_USER_COUNTER}@test.com",
        "username": f"user{_USER_COUNTER}",
        "password": "Test1234",
        "full_name": f"User {_USER_COUNTER}",
        **kw,
    }
    resp = await client.post("/api/auth/register", json=payload)
    resp.raise_for_status()
    return resp.json()


async def _login(client: AsyncClient, identifier: str) -> dict:
    resp = await client.post("/api/auth/login", json={"identifier": identifier, "password": "Test1234"})
    resp.raise_for_status()
    return resp.json()


async def create_user_and_token(client: AsyncClient) -> tuple[dict, str]:
    """Register a user and return (user dict, access_token)."""
    user = await _register(client)
    tokens = await _login(client, user["username"])
    return user, tokens["access_token"]


def auth_header(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


async def create_two_users(client: AsyncClient) -> tuple[dict, str, dict, str]:
    """Create two users and return (user1, token1, user2, token2)."""
    u1, t1 = await create_user_and_token(client)
    u2, t2 = await create_user_and_token(client)
    return u1, t1, u2, t2
