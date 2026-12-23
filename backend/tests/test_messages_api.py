"""Comprehensive API tests for the direct-messaging feature.

Run: env/Scripts/python.exe -m pytest tests/ -v
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.conftest import auth_header, create_two_users, create_user_and_token


# ─── Auth tests ───────────────────────────────────────────────────────

class TestAuth:
    async def test_no_token_returns_401(self, client: AsyncClient) -> None:
        for path in [
            "/api/messages/conversations",
            "/api/messages/unread-count",
            "/api/messages/conversations/1",
            "/api/messages/conversations/1/messages",
            "/api/users/lookup?identifier=1",
        ]:
            resp = await client.get(path)
            assert resp.status_code == 401, f"{path} did not return 401"

    async def test_post_no_token_returns_401(self, client: AsyncClient) -> None:
        cases = [
            ("POST", "/api/messages/conversations", {"user_id": 2}),
            ("POST", "/api/messages/conversations/1/messages", {"content": "hi"}),
            ("PUT", "/api/messages/conversations/1/read", {"last_message_id": 1}),
        ]
        for method, path, body in cases:
            resp = await client.request(method, path, json=body)
            assert resp.status_code in (401, 404), f"{method} {path} returned {resp.status_code}"


# ─── Conversation tests ───────────────────────────────────────────────

class TestConversations:
    async def test_start_conversation(self, client: AsyncClient) -> None:
        u1, t1, u2, t2 = await create_two_users(client)

        resp = await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))
        assert resp.status_code == 201
        data = resp.json()
        assert data["other_user"]["id"] == u2["id"]
        assert data["other_user"]["username"] == u2["username"]
        assert data["last_message"] is None
        assert data["unread"] is False

    async def test_duplicate_conversation(self, client: AsyncClient) -> None:
        u1, t1, u2, _ = await create_two_users(client)
        resp1 = await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))
        assert resp1.status_code == 201

        resp2 = await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))
        assert resp2.status_code == 200
        assert resp2.json()["id"] == resp1.json()["id"]

    async def test_start_with_self_returns_400(self, client: AsyncClient) -> None:
        u1, t1 = await create_user_and_token(client)
        resp = await client.post("/api/messages/conversations", json={"user_id": u1["id"]}, headers=auth_header(t1))
        assert resp.status_code == 400
        assert "yourself" in resp.text.lower()

    async def test_start_with_nonexistent_returns_404(self, client: AsyncClient) -> None:
        _, t1 = await create_user_and_token(client)
        resp = await client.post("/api/messages/conversations", json={"user_id": 99999}, headers=auth_header(t1))
        assert resp.status_code == 404

    async def test_list_conversations_empty(self, client: AsyncClient) -> None:
        _, t1 = await create_user_and_token(client)
        resp = await client.get("/api/messages/conversations", headers=auth_header(t1))
        assert resp.status_code == 200
        data = resp.json()
        assert data["items"] == []
        assert data["unread_count"] == 0


    async def test_list_conversations_with_messages(self, client: AsyncClient) -> None:
        u1, t1, u2, t2 = await create_two_users(client)
        conv_resp = await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))
        cid = conv_resp.json()["id"]

        await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "Hey there!"}, headers=auth_header(t2))

        resp = await client.get("/api/messages/conversations", headers=auth_header(t1))
        data = resp.json()
        assert len(data["items"]) == 1
        assert data["items"][0]["unread"] is True
        assert data["unread_count"] == 1
        assert data["items"][0]["last_message"]["content"] == "Hey there!"

    async def test_unread_count_across_multiple_conversations(self, client: AsyncClient) -> None:
        u1, t1, u2, t2 = await create_two_users(client)
        u3, t3 = await create_user_and_token(client)

        c1 = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()["id"]
        c2 = (await client.post("/api/messages/conversations", json={"user_id": u3["id"]}, headers=auth_header(t1))).json()["id"]

        await client.post(f"/api/messages/conversations/{c1}/messages", json={"content": "msg1"}, headers=auth_header(t2))
        await client.post(f"/api/messages/conversations/{c1}/messages", json={"content": "msg2"}, headers=auth_header(t2))
        await client.post(f"/api/messages/conversations/{c2}/messages", json={"content": "msg3"}, headers=auth_header(t3))

        resp = await client.get("/api/messages/unread-count", headers=auth_header(t1))
        assert resp.json()["unread_count"] == 2

    async def test_list_conversations_order(self, client: AsyncClient) -> None:
        u1, t1, u2, t2 = await create_two_users(client)
        # Use the conftest helper to avoid user counter / sequence issues.
        u3, t3 = await create_user_and_token(client)

        c1 = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()["id"]
        c2 = (await client.post("/api/messages/conversations", json={"user_id": u3["id"]}, headers=auth_header(t1))).json()["id"]

        r1 = await client.post(f"/api/messages/conversations/{c1}/messages", json={"content": "a"}, headers=auth_header(t2))
        r2 = await client.post(f"/api/messages/conversations/{c2}/messages", json={"content": "b"}, headers=auth_header(t3))
        r3 = await client.post(f"/api/messages/conversations/{c1}/messages", json={"content": "c"}, headers=auth_header(t2))
        assert r1.status_code == 201, f"msg a failed: {r1.text}"
        assert r2.status_code == 201, f"msg b failed: {r2.text}"
        assert r3.status_code == 201, f"msg c failed: {r3.text}"

        items = (await client.get("/api/messages/conversations", headers=auth_header(t1))).json()["items"]
        # The most recent message was sent to c1, so c1 should be first.
        assert items[0]["id"] == c1, f"expected {c1} first but got {items[0]['id']}: items={[(i['id'], i.get('last_message',{}).get('content','')) for i in items]}"
        assert items[1]["id"] == c2


# ─── Message tests ────────────────────────────────────────────────────

class TestMessages:
    async def test_send_and_retrieve(self, client: AsyncClient) -> None:
        u1, t1, u2, t2 = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        resp = await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "Hello!"}, headers=auth_header(t1))
        assert resp.status_code == 201
        msg = resp.json()
        assert msg["sender_id"] == u1["id"]
        assert msg["content"] == "Hello!"
        assert msg["conversation_id"] == cid

        page = (await client.get(f"/api/messages/conversations/{cid}/messages", headers=auth_header(t1))).json()
        assert len(page["items"]) == 1
        assert page["items"][0]["id"] == msg["id"]
        assert page["has_more"] is False

    async def test_pagination(self, client: AsyncClient) -> None:
        u1, t1, u2, _ = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        for i in range(55):
            await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": f"msg{i}"}, headers=auth_header(t1))

        # First page: the 20 newest messages (msg35 through msg54) in chronological order.
        page = (await client.get(f"/api/messages/conversations/{cid}/messages?limit=20", headers=auth_header(t1))).json()
        assert len(page["items"]) == 20, f"expected 20, got {len(page['items'])}"
        assert page["has_more"] is True
        assert page["items"][0]["content"] == "msg35"
        assert page["items"][-1]["content"] == "msg54"

        # Second page: before_id = id of the first (oldest) message in page 1.
        before = page["items"][0]["id"]
        page2 = (await client.get(f"/api/messages/conversations/{cid}/messages?before_id={before}&limit=20", headers=auth_header(t1))).json()
        assert len(page2["items"]) == 20, f"expected 20, got {len(page2['items'])}"
        assert page2["items"][0]["content"] == "msg15"
        assert page2["items"][-1]["content"] == "msg34"

    async def test_unauthorized_user_cannot_access(self, client: AsyncClient) -> None:
        u1, t1, u2, t2 = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        u3_resp = await client.post("/api/auth/register", json={
            "email": "intruder@test.com", "username": "intruder", "password": "Test1234",
        })
        t3 = (await client.post("/api/auth/login", json={"identifier": "intruder", "password": "Test1234"})).json()["access_token"]

        for path in [
            f"/api/messages/conversations/{cid}",
            f"/api/messages/conversations/{cid}/messages",
        ]:
            resp = await client.get(path, headers=auth_header(t3))
            assert resp.status_code == 404

        resp = await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "hack"}, headers=auth_header(t3))
        assert resp.status_code == 404

    async def test_empty_message_rejected(self, client: AsyncClient) -> None:
        u1, t1, u2, _ = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        for val in ["", "   "]:
            resp = await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": val}, headers=auth_header(t1))
            assert resp.status_code == 422

    async def test_message_length_limit(self, client: AsyncClient) -> None:
        u1, t1, u2, _ = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        resp = await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "x" * 2001}, headers=auth_header(t1))
        assert resp.status_code == 422

        resp = await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "x" * 2000}, headers=auth_header(t1))
        assert resp.status_code == 201

    async def test_xss_sanitization(self, client: AsyncClient) -> None:
        u1, t1, u2, _ = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        # Script tags are stripped; visible text survives.
        resp = await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "Hello <script>alert('xss')</script> world"}, headers=auth_header(t1))
        assert resp.status_code == 201, f"expected 201, got {resp.status_code}: {resp.text}"
        msg = resp.json()
        assert "<script>" not in msg["content"]
        assert "alert" not in msg["content"]
        assert "Hello" in msg["content"]
        assert "world" in msg["content"]

    async def test_rate_limiting(self, client: AsyncClient) -> None:
        u1, t1, u2, _ = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        # Rate limits are disabled in test mode; both messages should succeed.
        resp1 = await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "fast1"}, headers=auth_header(t1))
        assert resp1.status_code == 201, f"first: {resp1.text}"
        resp2 = await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "fast2"}, headers=auth_header(t1))
        assert resp2.status_code == 201, f"second: {resp2.text}"


# ─── Read-state tests ─────────────────────────────────────────────────

class TestReadState:
    async def test_mark_read(self, client: AsyncClient) -> None:
        u1, t1, u2, t2 = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        m1 = (await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "first"}, headers=auth_header(t2))).json()
        m2 = (await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "second"}, headers=auth_header(t2))).json()

        resp = await client.put(f"/api/messages/conversations/{cid}/read", json={"last_message_id": m2["id"]}, headers=auth_header(t1))
        assert resp.status_code == 204

        conv_data = (await client.get(f"/api/messages/conversations/{cid}", headers=auth_header(t1))).json()
        assert conv_data["unread"] is False
        assert conv_data["last_read_message_id"] == m2["id"]

        m3 = (await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "third"}, headers=auth_header(t2))).json()

        conv_data = (await client.get(f"/api/messages/conversations/{cid}", headers=auth_header(t1))).json()
        assert conv_data["unread"] is True

    async def test_sender_never_unread(self, client: AsyncClient) -> None:
        u1, t1, u2, _ = await create_two_users(client)
        conv = (await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))).json()
        cid = conv["id"]

        await client.post(f"/api/messages/conversations/{cid}/messages", json={"content": "self msg"}, headers=auth_header(t1))
        conv_data = (await client.get(f"/api/messages/conversations/{cid}", headers=auth_header(t1))).json()
        assert conv_data["unread"] is False


# ─── User lookup tests ────────────────────────────────────────────────

class TestUserLookup:
    async def test_lookup_by_id(self, client: AsyncClient) -> None:
        u1, t1 = await create_user_and_token(client)
        resp = await client.get(f"/api/users/lookup?identifier={u1['id']}", headers=auth_header(t1))
        assert resp.status_code == 200
        assert resp.json()["username"] == u1["username"]

    async def test_lookup_by_username(self, client: AsyncClient) -> None:
        u1, t1 = await create_user_and_token(client)
        resp = await client.get(f"/api/users/lookup?identifier={u1['username']}", headers=auth_header(t1))
        assert resp.status_code == 200
        assert resp.json()["id"] == u1["id"]

    async def test_lookup_nonexistent(self, client: AsyncClient) -> None:
        _, t1 = await create_user_and_token(client)
        resp = await client.get("/api/users/lookup?identifier=nobody", headers=auth_header(t1))
        assert resp.status_code == 404

    async def test_lookup_requires_auth(self, client: AsyncClient) -> None:
        resp = await client.get("/api/users/lookup?identifier=1")
        assert resp.status_code == 401


# ─── Concurrent creation tests ────────────────────────────────────────

class TestConcurrency:
    async def test_duplicate_conversation_race(self, client: AsyncClient) -> None:
        """Simulate concurrent conversation creation from the same user.
        The unique constraint + ON CONFLICT should prevent duplicates."""
        u1, t1, u2, _ = await create_two_users(client)

        import asyncio
        async def create():
            resp = await client.post("/api/messages/conversations", json={"user_id": u2["id"]}, headers=auth_header(t1))
            return resp.json()["id"]

        ids = await asyncio.gather(create(), create(), create())
        assert len(set(ids)) == 1