"""WebSocket tests for the direct-messaging feature.

These tests use a live uvicorn server thread so the WebSocket endpoint can
be tested with the real `websockets` library.

Usage: env/Scripts/python.exe -m pytest tests/ -v
"""

from __future__ import annotations

import asyncio
import json
import os
import threading
import time

import httpx
import pytest
import pytest_asyncio
import uvicorn
from websockets.asyncio.client import connect as ws_connect
from websockets.exceptions import ConnectionClosed

from tests.conftest import auth_header, create_two_users, create_user_and_token

BASE_URL = "http://127.0.0.1:18765"
WS_URL = "ws://127.0.0.1:18765"

_server_started = False
_server_lock = threading.Lock()


def _start_server() -> None:
    global _server_started
    with _server_lock:
        if _server_started:
            return
        os.environ.setdefault("POSTGRES_HOST", "localhost")
        os.environ.setdefault("POSTGRES_PORT", "55433")
        os.environ.setdefault("POSTGRES_DB", "fd_crossfit_test")
        os.environ.setdefault("POSTGRES_USER", "fd_crossfit")
        os.environ.setdefault("POSTGRES_PASSWORD", "changeme")
        os.environ.setdefault("ENVIRONMENT", "test")

        from app.core.config import get_settings
        get_settings.cache_clear()
        from app.main import app

        config = uvicorn.Config(app, host="127.0.0.1", port=18765, log_level="error")
        server = uvicorn.Server(config)
        _server_started = True
        server.run()


@pytest.fixture(scope="session", autouse=True)
def _live_server() -> None:
    t = threading.Thread(target=_start_server, daemon=True)
    t.start()
    for _ in range(50):
        try:
            httpx.get(f"{BASE_URL}/api/health", timeout=1)
            return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError("Live server did not start in time")


async def _ws_auth(token: str):
    ws = await ws_connect(f"{WS_URL}/api/messages/ws")
    await ws.send(json.dumps({"type": "auth", "token": token}))
    resp = await ws.recv()
    frame = json.loads(resp)
    assert frame["type"] == "ready"
    assert frame["user_id"] > 0
    return ws
# ─── WebSocket Tests ─────────────────────────────────────────────────

class TestWebSocketAuth:
    async def test_invalid_token_rejected(self) -> None:
        ws = await ws_connect(f"{WS_URL}/api/messages/ws")
        await ws.send(json.dumps({"type": "auth", "token": "invalid_jwt"}))
        try:
            resp = await asyncio.wait_for(ws.recv(), timeout=3)
            frame = json.loads(resp)
            assert frame["type"] == "error"
            await asyncio.wait_for(ws.recv(), timeout=2)
            pytest.fail("Expected connection to close")
        except (ConnectionClosed, asyncio.TimeoutError):
            pass

    async def test_no_auth_frame_rejected(self) -> None:
        ws = await ws_connect(f"{WS_URL}/api/messages/ws")
        await ws.send(json.dumps({"type": "ping"}))
        try:
            resp = await asyncio.wait_for(ws.recv(), timeout=3)
            frame = json.loads(resp)
            assert frame["type"] == "error"
            await asyncio.wait_for(ws.recv(), timeout=2)
            pytest.fail("Expected connection to close")
        except (ConnectionClosed, asyncio.TimeoutError):
            pass

    async def test_valid_auth_succeeds(self) -> None:
        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            _, token = await create_user_and_token(client)
        ws = await _ws_auth(token)
        await ws.close()
class TestWebSocketDelivery:
    async def test_message_delivery(self) -> None:
        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            u1, t1, u2, t2 = await create_two_users(client)
            conv = (await client.post(
                "/api/messages/conversations", json={"user_id": u2["id"]},
                headers=auth_header(t1),
            )).json()
            cid = conv["id"]

        ws1 = await _ws_auth(t1)
        ws2 = await _ws_auth(t2)

        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            resp = await client.post(
                f"/api/messages/conversations/{cid}/messages",
                json={"content": "Hello via WS!"},
                headers=auth_header(t2),
            )
            assert resp.status_code == 201
            msg_id = resp.json()["id"]

        try:
            raw = await asyncio.wait_for(ws1.recv(), timeout=5)
            frame = json.loads(raw)
            assert frame["type"] == "message_new"
            assert frame["message"]["id"] == msg_id
            assert frame["message"]["content"] == "Hello via WS!"
            assert frame["conversation_id"] == cid
        except asyncio.TimeoutError:
            pytest.fail("User1 did not receive message via WS")

        await ws1.close()
        await ws2.close()

    async def test_unrelated_user_does_not_receive(self) -> None:
        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            u1, t1, u2, t2 = await create_two_users(client)
            u3, t3 = await create_user_and_token(client)
            conv = (await client.post(
                "/api/messages/conversations", json={"user_id": u2["id"]},
                headers=auth_header(t1),
            )).json()
            cid = conv["id"]

        ws1 = await _ws_auth(t1)
        ws2 = await _ws_auth(t2)
        ws3 = await _ws_auth(t3)

        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            await client.post(
                f"/api/messages/conversations/{cid}/messages",
                json={"content": "Secret message"},
                headers=auth_header(t1),
            )

        try:
            raw = await asyncio.wait_for(ws3.recv(), timeout=3)
            frame = json.loads(raw)
            assert frame["type"] != "message_new", "Unrelated user received a message!"
        except asyncio.TimeoutError:
            pass

        await ws1.close()
        await ws2.close()
        await ws3.close()

    async def test_disconnect_and_reconnect(self) -> None:
        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            u1, t1, u2, t2 = await create_two_users(client)
            conv = (await client.post(
                "/api/messages/conversations", json={"user_id": u2["id"]},
                headers=auth_header(t1),
            )).json()
            cid = conv["id"]

        ws2 = await _ws_auth(t2)

        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            await client.post(
                f"/api/messages/conversations/{cid}/messages",
                json={"content": "First message"},
                headers=auth_header(t1),
            )

        raw = await asyncio.wait_for(ws2.recv(), timeout=5)
        assert json.loads(raw)["type"] == "message_new"

        await ws2.close()

        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            await client.post(
                f"/api/messages/conversations/{cid}/messages",
                json={"content": "Second message (missed)"},
                headers=auth_header(t1),
            )

        ws2_re = await _ws_auth(t2)

        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            msgs = (await client.get(
                f"/api/messages/conversations/{cid}/messages",
                headers=auth_header(t2),
            )).json()

        contents = [m["content"] for m in msgs["items"]]
        assert "First message" in contents
        assert "Second message (missed)" in contents
        await ws2_re.close()

    async def test_duplicate_message_prevention(self) -> None:
        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            u1, t1, u2, t2 = await create_two_users(client)
            conv = (await client.post(
                "/api/messages/conversations", json={"user_id": u2["id"]},
                headers=auth_header(t1),
            )).json()
            cid = conv["id"]

        ws1 = await _ws_auth(t1)
        ws2 = await _ws_auth(t2)

        async with httpx.AsyncClient(base_url=BASE_URL) as client:
            r1 = await client.post(
                f"/api/messages/conversations/{cid}/messages",
                json={"content": "Duplicate content"},
                headers=auth_header(t1),
            )
            r2 = await client.post(
                f"/api/messages/conversations/{cid}/messages",
                json={"content": "Duplicate content"},
                headers=auth_header(t1),
            )
        assert r1.status_code == 201
        assert r2.status_code == 201
        assert r1.json()["id"] != r2.json()["id"]

        ids = set()
        for _ in range(3):
            raw = await asyncio.wait_for(ws2.recv(), timeout=5)
            frame = json.loads(raw)
            if frame["type"] == "message_new":
                ids.add(frame["message"]["id"])
        assert len(ids) == 2, f"Expected 2 unique message IDs, got {ids}"

        await ws1.close()
        await ws2.close()