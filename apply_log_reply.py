"""Adds "coach replies to a workout log" to FD CrossFit.

Run from the repository root:   python apply_log_reply.py

All edits are checked first. If any anchor doesn't match, nothing is written.
"""

from pathlib import Path

NEW: dict[str, str] = {}
EDITS: dict[str, list[tuple[str, str]]] = {}

COMP = "frontend/src/app/[locale]/components/"

# ─────────────────────────── New files ───────────────────────────

NEW["backend/alembic/versions/b2c4e6a8d013_add_log_reply_to_messages.py"] = r'''"""add log_reply context to messages

Revision ID: b2c4e6a8d013
Revises: 9d8e7f6c5b4a
Create Date: 2026-12-23 12:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "b2c4e6a8d013"
down_revision: Union[str, None] = "9d8e7f6c5b4a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("messages", sa.Column("log_reply", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("messages", "log_reply")
'''

NEW["backend/app/routers/log_replies.py"] = r'''"""Coach replies to an athlete's workout log, delivered as a direct message."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_user, require_coach
from app.core.ws_manager import manager
from app.db.session import get_db
from app.models.training_cycle import TrainingCycle
from app.models.user import User
from app.schemas.message import MessageCreate, MessageRead
from app.services.cycle_assignment import user_can_view_cycle
from app.services.message import (
    check_message_rate,
    count_unread_conversations,
    create_message,
    get_or_create_conversation,
    record_message,
    validate_message_content,
)
from app.services.user import get_user_by_id
from app.services.workout import get_workout_by_id
from app.services.workout_log import get_workout_log

router = APIRouter(prefix="/log-replies", tags=["log-replies"])


@router.get("/workout/{workout_id}")
async def locate_workout(
    workout_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, int]:
    """Where a replied-to workout lives NOW (days can be moved after a reply)."""
    workout = await get_workout_by_id(db, workout_id)
    if (
        workout is None
        or workout.cycle_id is None
        or workout.day_number is None
        or not await user_can_view_cycle(db, current_user, workout.cycle_id)
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workout not found")
    return {"cycle_id": workout.cycle_id, "day_number": workout.day_number}


@router.post(
    "/{workout_id}/athletes/{athlete_id}",
    response_model=MessageRead,
    status_code=status.HTTP_201_CREATED,
)
async def reply_to_log(
    workout_id: int,
    athlete_id: int,
    data: MessageCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_coach),
) -> MessageRead:
    if athlete_id == current_user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't reply to your own log")

    athlete = await get_user_by_id(db, athlete_id)
    if athlete is None or not athlete.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Athlete not found")

    workout = await get_workout_by_id(db, workout_id)
    if workout is None or workout.cycle_id is None or workout.day_number is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This workout no longer exists")
    if await get_workout_log(db, workout_id, athlete_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This athlete has no log for that day")
    cycle = await db.get(TrainingCycle, workout.cycle_id)
    if cycle is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cycle not found")

    err = validate_message_content(data.content)
    if err:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, err)
    err = check_message_rate(current_user.id)
    if err:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, err)

    # Reuses the existing thread between these two people, or creates one.
    conv, _ = await get_or_create_conversation(db, current_user.id, athlete_id)

    # A snapshot, so later renames or moved days never rewrite old messages.
    context = {
        "workout_id": workout.id,
        "cycle_id": cycle.id,
        "cycle_name": cycle.name,
        "day_number": workout.day_number,
        "coach_name": (current_user.full_name or "").strip() or current_user.username,
    }
    msg = await create_message(db, conv, current_user.id, data.content, log_reply=context)
    record_message(current_user.id)
    await db.commit()  # commit before broadcasting

    read = MessageRead.model_validate(msg)
    await manager.send_to_users(
        [current_user.id, athlete_id],
        {"type": "message_new", "message": read.model_dump(mode="json"), "conversation_id": conv.id},
    )
    unread = await count_unread_conversations(db, athlete_id)
    await manager.send_to_user(athlete_id, {"type": "unread_count", "unread_count": unread})
    return read
'''

NEW[COMP + "LogReply.tsx"] = r'''"use client";

import { useState } from "react";
import { api, getErrorMessage } from "@/lib/api-client";

export type LogReply = {
  workout_id: number;
  cycle_id: number;
  cycle_name: string;
  day_number: number;
  coach_name: string;
};

/** The quoted "which result" block shown inside a chat bubble. */
export function LogReplyCard({
  reply,
  mine,
  onOpen,
}: {
  reply: LogReply;
  mine: boolean;
  onOpen: (reply: LogReply) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(reply)}
      className={`mb-2 block w-full rounded-xl border-s-[3px] px-3 py-2 text-start transition focus-visible:outline-none focus-visible:ring-2 ${
        mine
          ? "border-black/40 bg-black/10 hover:bg-black/15 focus-visible:ring-black/40"
          : "border-[#B4E3BD] bg-[#B4E3BD]/10 hover:bg-[#B4E3BD]/15 focus-visible:ring-[#B4E3BD]/60"
      }`}
    >
      <span className={`block text-xs font-semibold leading-5 ${mine ? "text-black/80" : "text-[#B4E3BD]"}`}>
        {mine ? "You replied to their result" : <><bdi>{reply.coach_name}</bdi> replied to your result</>}
        {" "}on Day {reply.day_number} in <bdi>{reply.cycle_name}</bdi>
      </span>
      <span className={`mt-0.5 block text-[10px] ${mine ? "text-black/50" : "text-gray-500"}`}>
        View workout ›
      </span>
    </button>
  );
}

export type ReplyDrafts = Map<string, string>;

/** Coach's message box pinned under an athlete's log. */
export function LogReplyBox({
  workoutId,
  athleteId,
  athleteName,
  drafts,
}: {
  workoutId: number;
  athleteId: number;
  athleteName: string;
  /** Keeps unsent text when the coach switches day or athlete */
  drafts: ReplyDrafts;
}) {
  const key = `${athleteId}:${workoutId}`;
  const [text, setText] = useState(() => drafts.get(key) ?? "");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  function change(value: string) {
    setText(value);
    drafts.set(key, value);
    setError(null);
    if (state === "sent") setState("idle");
  }

  async function send() {
    const content = text.trim();
    if (!content || state === "sending") return;
    setState("sending");
    setError(null);
    drafts.delete(key);
    try {
      await api.post(`/log-replies/${workoutId}/athletes/${athleteId}`, { content });
      setText("");
      setState("sent");
    } catch (err) {
      drafts.set(key, text);
      setError(getErrorMessage(err, "Your message was not sent. Try again."));
      setState("idle");
    }
  }

  return (
    <div className="border-t border-gray-800 bg-gray-900 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            // Don't let Escape close the whole log while typing.
            if (e.key === "Escape") {
              e.nativeEvent.stopImmediatePropagation();
              e.currentTarget.blur();
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          readOnly={state === "sending"}
          dir="auto"
          rows={2}
          maxLength={2000}
          aria-label={`Reply to ${athleteName}`}
          placeholder={`Reply to ${athleteName}…`}
          className="min-w-0 flex-1 resize-none rounded-xl border border-gray-800 bg-gray-950 px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-gray-600 focus:border-[#B4E3BD]"
        />
        <button
          type="button"
          onClick={send}
          disabled={!text.trim() || state === "sending"}
          className="h-10 shrink-0 rounded-full bg-[#B4E3BD] px-5 text-sm font-semibold text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          {state === "sending" ? "Sending…" : "Send"}
        </button>
      </div>
      <p aria-live="polite" className={`mt-1 min-h-4 text-xs ${error ? "text-red-400" : "text-[#B4E3BD]"}`}>
        {error ?? (state === "sent" ? "Sent to their direct messages ✓" : "")}
      </p>
    </div>
  );
}
'''

NEW["backend/tests/test_log_replies.py"] = r'''import psycopg2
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
'''

# ─────────────────────── Edits to existing files ───────────────────────

EDITS["backend/app/models/message.py"] = [
    ("from sqlalchemy import ForeignKey, Index, String\n",
     "from sqlalchemy import ForeignKey, Index, String\nfrom sqlalchemy.dialects.postgresql import JSONB\n"),
    ("    content: Mapped[str] = mapped_column(String(MESSAGE_MAX_LENGTH), nullable=False)",
     "    content: Mapped[str] = mapped_column(String(MESSAGE_MAX_LENGTH), nullable=False)\n"
     "    # Set only for a coach's reply to a workout log; NULL for normal messages.\n"
     "    log_reply: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True), nullable=True)"),
]

EDITS["backend/app/schemas/message.py"] = [
    ("class MessageRead(BaseModel):",
     "class LogReplyContext(BaseModel):\n    workout_id: int\n    cycle_id: int\n    cycle_name: str\n"
     "    day_number: int\n    coach_name: str\n\n\nclass MessageRead(BaseModel):"),
    ("    content: str\n    created_at: datetime",
     "    content: str\n    created_at: datetime\n    log_reply: LogReplyContext | None = None"),
]

EDITS["backend/app/services/message.py"] = [
    ("    db: AsyncSession, conv: Conversation, sender_id: int, raw_content: str\n) -> Message:",
     "    db: AsyncSession, conv: Conversation, sender_id: int, raw_content: str,\n"
     "    log_reply: dict | None = None,\n) -> Message:"),
    ("        content=sanitize_message(raw_content),\n",
     "        content=sanitize_message(raw_content),\n        log_reply=log_reply,\n"),
]

EDITS["backend/app/main.py"] = [
    ("    health,\n    messages,\n", "    health,\n    log_replies,\n    messages,\n"),
    ('app.include_router(messages.router, prefix="/api")',
     'app.include_router(messages.router, prefix="/api")\napp.include_router(log_replies.router, prefix="/api")'),
]

EDITS["frontend/src/lib/use-direct-messages.ts"] = [
    ("  content: string;\n  created_at: string;\n};",
     "  content: string;\n  created_at: string;\n  log_reply?: {\n    workout_id: number;\n    cycle_id: number;\n"
     "    cycle_name: string;\n    day_number: number;\n    coach_name: string;\n  } | null;\n};"),
    # A brand-new conversation must appear at once, not after the 30s poll.
    ("c.id !== conversation_id)];\n        }\n        return prev;",
     "c.id !== conversation_id)];\n        }\n        setTimeout(refresh, 0);\n        return prev;"),
    # A slow response must not fill a different chat.
    ("        if (v !== version.current) return;\n        setMessages(res.items);",
     "        if (v !== version.current || activeRef.current !== activeConversationId) return;\n"
     "        setMessages(res.items);"),
]

EDITS[COMP + "DirectMessagesPanel.tsx"] = [
    ('import type { useDirectMessages } from "@/lib/use-direct-messages";',
     'import type { useDirectMessages } from "@/lib/use-direct-messages";\n'
     'import { LogReplyCard, type LogReply } from "./LogReply";'),
    ("  currentUserId,\n}: {\n  state: DmState;\n  currentUserId: number;\n}) {",
     "  currentUserId,\n  onOpenLogReply,\n}: {\n  state: DmState;\n  currentUserId: number;\n"
     "  onOpenLogReply: (reply: LogReply) => void;\n}) {"),
    # A closed chat must not silently mark new messages as read.
    ('  const handleBack = useCallback(() => {\n    setMobileView("list");\n  }, []);',
     '  const handleBack = useCallback(() => {\n    setMobileView("list");\n    setActiveConversation(null);\n'
     '  }, []);\n\n  // eslint-disable-next-line react-hooks/exhaustive-deps\n'
     '  useEffect(() => () => setActiveConversation(null), []);'),
    ("                  onBack={handleBack}\n",
     "                  onBack={handleBack}\n                  onOpenLogReply={onOpenLogReply}\n"),
    ("currentUserId, onBack,\n}: {", "currentUserId, onBack, onOpenLogReply,\n}: {"),
    ("currentUserId: number; onBack: () => void;\n}) {",
     "currentUserId: number; onBack: () => void;\n  onOpenLogReply: (reply: LogReply) => void;\n}) {"),
    ('<p className="text-sm leading-relaxed">{msg.content}</p>',
     '{msg.log_reply && (\n                  <LogReplyCard reply={msg.log_reply} mine={isMine} onOpen={onOpenLogReply} />\n'
     '                )}\n                <p dir="auto" className="text-sm leading-relaxed">{msg.content}</p>'),
    ("              {conv.last_message.content}\n",
     '              {conv.last_message.log_reply ? "↩ Log reply · " : ""}{conv.last_message.content}\n'),
]

EDITS[COMP + "CycleAthletesModal.tsx"] = [
    ('import { useBodyScrollLock } from "./useScrollLock";',
     'import { useBodyScrollLock } from "./useScrollLock";\nimport { LogReplyBox, type ReplyDrafts } from "./LogReply";'),
    ("  preferredDay?: number;\n};", "  preferredDay?: number;\n  currentUserId?: number;\n};"),
    ("cycleName, preferredDay }: Props) {", "cycleName, preferredDay, currentUserId }: Props) {"),
    ("  const pickerRef = useRef<HTMLDivElement | null>(null);",
     "  const pickerRef = useRef<HTMLDivElement | null>(null);\n  const draftsRef = useRef<ReplyDrafts>(new Map());"),
    ("              </>\n            )}\n          </div>\n        )}\n",
     "              </>\n            )}\n          </div>\n        )}\n\n"
     "        {selected && activeLog && !logsLoading && selected.id !== currentUserId && (\n"
     "          <LogReplyBox\n"
     "            key={`${selected.id}:${activeLog.workout_id}`}\n"
     "            workoutId={activeLog.workout_id}\n"
     "            athleteId={selected.id}\n"
     "            athleteName={detailName}\n"
     "            drafts={draftsRef.current}\n"
     "          />\n"
     "        )}\n"),
]

OPEN_LOG_REPLY = '''  async function openLogReply(reply: LogReply) {
    if (isEditing) {
      notify("error", "Save or cancel the workout you're editing first.");
      return;
    }
    let target: { cycle_id: number; day_number: number };
    let list: TrainingCycle[];
    try {
      target = await api.get<{ cycle_id: number; day_number: number }>(`/log-replies/workout/${reply.workout_id}`);
      list = await fetchCycles(!!isCoach);
    } catch (err) {
      notify(
        "error",
        err instanceof ApiError && err.status === 404
          ? "That workout was deleted, or you no longer have access to it."
          : getErrorMessage(err, "Could not open that workout.")
      );
      return;
    }
    setCycles(list);
    const cycle = list.find((c) => c.id === target.cycle_id);
    if (!cycle) {
      notify("error", "You no longer have access to that cycle.");
      return;
    }
    goTo("training-cycles");
    if (cycle.id !== selectedCycleId) {
      jumpRef.current = { cycleId: cycle.id, day: target.day_number, athletes: false };
      handleSelectCycle(cycle);
      return;
    }
    setCycleDayCount(cycle.day_count);
    jumpToDay(cycle, target.day_number, false);
  }

'''

EDITS["frontend/src/app/[locale]/dashboard/page.tsx"] = [
    ('import DirectMessagesPanel from "../components/DirectMessagesPanel";',
     'import DirectMessagesPanel from "../components/DirectMessagesPanel";\n'
     'import type { LogReply } from "../components/LogReply";'),
    ("  function renderSidebar() {", OPEN_LOG_REPLY + "  function renderSidebar() {"),
    ("return <DirectMessagesPanel state={dms} currentUserId={currentUser.id} />;",
     "return <DirectMessagesPanel state={dms} currentUserId={currentUser.id} onOpenLogReply={openLogReply} />;"),
    ("          preferredDay={selectedDayNumber}\n",
     "          preferredDay={selectedDayNumber}\n          currentUserId={currentUser?.id}\n"),
]


def main() -> None:
    root = Path.cwd()
    if not (root / "backend").is_dir() or not (root / "frontend").is_dir():
        raise SystemExit("Run this from the repository root (the folder with backend/ and frontend/).")

    problems: list[str] = []
    output: dict[str, bytes] = {}

    for rel, content in NEW.items():
        if (root / rel).exists():
            problems.append(f"{rel}: already exists (was the script run before?)")
        output[rel] = content.encode("utf-8")

    for rel, edits in EDITS.items():
        path = root / rel
        if not path.is_file():
            problems.append(f"{rel}: file not found")
            continue
        raw = path.read_bytes().decode("utf-8")
        crlf = "\r\n" in raw
        text = raw.replace("\r\n", "\n")
        for old, new in edits:
            found = text.count(old)
            if found != 1:
                problems.append(f"{rel}: expected 1 match, found {found}: {old.strip()[:60]!r}")
                continue
            text = text.replace(old, new)
        output[rel] = (text.replace("\n", "\r\n") if crlf else text).encode("utf-8")

    if problems:
        print("Nothing was changed:")
        for p in problems:
            print("  -", p)
        raise SystemExit(1)

    for rel, data in output.items():
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes(data)
        print("wrote", rel)
    print("\nDone. Review with: git diff")


if __name__ == "__main__":
    main()
