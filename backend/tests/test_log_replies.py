import psycopg2
from httpx import AsyncClient

from tests.conftest import _DSN, auth_header, create_two_users


async def _setup(client: AsyncClient):
    coach, ct, athlete, at = await create_two_users(client)
    conn = psycopg2.connect(_DSN)
    conn.autocommit = True
    conn.cursor().execute("UPDATE users SET role = 'coach' WHERE id = %s", (coach["id"],))
    conn.close()
    ch, ah = auth_header(ct), auth_header(at)
    cycle = (await client.post("/api/cycles", json={"name": "Strength"}, headers=ch)).json()
    await client.put(f"/api/cycle-assignments/user/{athlete['id']}/{cycle['id']}", headers=ch)
    workout = (await client.put(
        f"/api/cycles/{cycle['id']}/days/5", json={"title": "Squat", "sections": []}, headers=ch
    )).json()
    url = f"/api/log-replies/{workout['id']}/athletes/{athlete['id']}"
    return ch, ah, athlete, workout, url


async def _log(client, workout, headers):
    r = await client.put(f"/api/workout-logs/mine/{workout['id']}", json={"log_data": []}, headers=headers)
    assert r.status_code == 200, r.text


class TestLogReplies:
    async def test_creates_then_reuses_conversation(self, client: AsyncClient) -> None:
        ch, ah, athlete, workout, url = await _setup(client)
        await _log(client, workout, ah)
        first = await client.post(url, json={"content": "Nice work"}, headers=ch)
        second = await client.post(url, json={"content": "Go heavier"}, headers=ch)
        assert first.status_code == 201, first.text
        assert second.status_code == 201, second.text
        assert first.json()["conversation_id"] == second.json()["conversation_id"]
        assert first.json()["log_reply"]["day_number"] == 5
        assert first.json()["log_reply"]["cycle_name"] == "Strength"
        data = (await client.get("/api/messages/conversations", headers=ah)).json()
        assert data["unread_count"] == 1
        assert len(data["items"]) == 1

    async def test_rejections(self, client: AsyncClient) -> None:
        ch, ah, athlete, workout, url = await _setup(client)
        assert (await client.post(url, json={"content": "x"}, headers=ch)).status_code == 404
        await _log(client, workout, ah)
        assert (await client.post(url, json={"content": "x"}, headers=ah)).status_code == 403
        assert (await client.post(url, json={"content": "  "}, headers=ch)).status_code == 422
        data = (await client.get("/api/messages/conversations", headers=ah)).json()
        assert data["items"] == []

    async def test_locate_follows_moved_and_deleted_days(self, client: AsyncClient) -> None:
        ch, ah, athlete, workout, url = await _setup(client)
        where = f"/api/log-replies/workout/{workout['id']}"
        cid = workout["cycle_id"]
        await client.post(f"/api/cycles/{cid}/days/1/insert-after", headers=ch)
        assert (await client.get(where, headers=ah)).json()["day_number"] == 6
        await client.post(f"/api/cycles/{cid}/days/6/remove-day", headers=ch)
        assert (await client.get(where, headers=ah)).status_code == 404

    async def test_normal_message_has_no_context(self, client: AsyncClient) -> None:
        ch, ah, athlete, _, _ = await _setup(client)
        conv = (await client.post(
            "/api/messages/conversations", json={"user_id": athlete["id"]}, headers=ch
        )).json()
        msg = await client.post(
            f"/api/messages/conversations/{conv['id']}/messages", json={"content": "hi"}, headers=ch
        )
        assert msg.json()["log_reply"] is None
