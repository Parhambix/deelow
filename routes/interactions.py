import json

from flask import Blueprint, request, jsonify, session

from auth_helpers import login_required
from db import get_db

interactions_bp = Blueprint("interactions", __name__, url_prefix="/api")

EVENT_ID = 1


# ─────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────

def _parse_tags(raw):
    """Tags are stored as a JSON array string; fall back to comma-split
    for legacy / hand-typed values."""
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return parsed
    except (json.JSONDecodeError, TypeError):
        pass
    return [t.strip() for t in raw.split(",") if t.strip()]


def _get_interaction(conn, from_id, to_id):
    return conn.execute(
        """
        SELECT liked, starred
        FROM interactions
        WHERE event_id=? AND from_user_id=? AND to_user_id=?
        """,
        (EVENT_ID, from_id, to_id),
    ).fetchone()


def _upsert_interaction(conn, from_id, to_id, liked, starred):
    conn.execute(
        """
        INSERT INTO interactions(event_id, from_user_id, to_user_id, liked, starred, updated_at)
        VALUES(?,?,?,?,?, CURRENT_TIMESTAMP)
        ON CONFLICT(event_id, from_user_id, to_user_id)
        DO UPDATE SET
            liked=excluded.liked,
            starred=excluded.starred,
            updated_at=CURRENT_TIMESTAMP
        """,
        (EVENT_ID, from_id, to_id, liked, starred),
    )


def _recompute_match(conn, user_a, user_b):
    """Recalculate the match row between two users from their current
    mutual interactions, inserting / updating / deleting as needed."""

    a_to_b = _get_interaction(conn, user_a, user_b)
    b_to_a = _get_interaction(conn, user_b, user_a)

    a_liked   = bool(a_to_b and a_to_b["liked"])
    a_starred = bool(a_to_b and a_to_b["starred"])
    b_liked   = bool(b_to_a and b_to_a["liked"])
    b_starred = bool(b_to_a and b_to_a["starred"])

    if a_starred and b_starred:
        match_type = "super"
    elif (a_starred and b_liked) or (b_starred and a_liked):
        match_type = "priority"
    elif a_liked and b_liked:
        match_type = "normal"
    else:
        match_type = None

    user1_id, user2_id = sorted((user_a, user_b))

    existing = conn.execute(
        """
        SELECT id, match_type
        FROM matches
        WHERE event_id=? AND user1_id=? AND user2_id=?
        """,
        (EVENT_ID, user1_id, user2_id),
    ).fetchone()

    if match_type is None:
        if existing:
            conn.execute("DELETE FROM matches WHERE id=?", (existing["id"],))
        return

    if existing:
        if existing["match_type"] != match_type:
            conn.execute(
                "UPDATE matches SET match_type=? WHERE id=?",
                (match_type, existing["id"]),
            )
    else:
        conn.execute(
            """
            INSERT INTO matches(event_id, user1_id, user2_id, match_type)
            VALUES(?,?,?,?)
            """,
            (EVENT_ID, user1_id, user2_id, match_type),
        )


def _validate_target(conn, from_id, to_id):
    """Returns the target user row if the interaction is allowed
    (same event, opposite gender, not self), otherwise None."""
    if not to_id or from_id == to_id:
        return None

    me = conn.execute(
        "SELECT gender FROM users WHERE id=? AND event_id=?",
        (from_id, EVENT_ID),
    ).fetchone()

    target = conn.execute(
        "SELECT id, gender FROM users WHERE id=? AND event_id=?",
        (to_id, EVENT_ID),
    ).fetchone()

    if not me or not target or target["gender"] == me["gender"]:
        return None

    return target


# ─────────────────────────────────────────
# Profile
# ─────────────────────────────────────────

@interactions_bp.get("/profile/<int:user_id>")
@login_required
def get_profile(user_id):
    conn = get_db()
    my_id = session["user_id"]

    user = conn.execute(
        "SELECT * FROM users WHERE id=? AND event_id=?",
        (user_id, EVENT_ID),
    ).fetchone()

    if not user:
        conn.close()
        return jsonify(success=False), 404

    is_self = user_id == my_id

    if not is_self:
        me = conn.execute(
            "SELECT gender FROM users WHERE id=?", (my_id,)
        ).fetchone()
        if not me or me["gender"] == user["gender"]:
            conn.close()
            return jsonify(success=False), 404

    interaction = None if is_self else _get_interaction(conn, my_id, user_id)

    conn.close()

    return jsonify(
        success=True,
        user={
            "id":         user["id"],
            "name":       user["full_name"],
            "age":        user["age"],
            "occupation": user["occupation"],
            "education":  user["education"],
            "bio":        user["bio"],
            "tags":       _parse_tags(user["tags"]),
            "photo":      user["photo_filename"],
            "is_admin":   bool(user["is_admin"]),
            "is_self":    is_self,
            "liked":      bool(interaction and interaction["liked"]),
            "starred":    bool(interaction and interaction["starred"]),
        },
    )


# ─────────────────────────────────────────
# Like
# ─────────────────────────────────────────

@interactions_bp.post("/interactions/like")
@login_required
def toggle_like():
    data    = request.get_json(silent=True) or {}
    to_id   = data.get("to_user_id")
    from_id = session["user_id"]

    conn = get_db()

    target = _validate_target(conn, from_id, to_id)
    if not target:
        conn.close()
        return jsonify(success=False, message="invalid target"), 400

    current     = _get_interaction(conn, from_id, to_id)
    next_liked  = not bool(current and current["liked"])
    # Removing a like always removes its star too.
    next_starred = bool(current and current["starred"]) if next_liked else False

    _upsert_interaction(conn, from_id, to_id, int(next_liked), int(next_starred))
    _recompute_match(conn, from_id, to_id)

    conn.commit()
    conn.close()

    return jsonify(success=True, liked=next_liked, starred=next_starred)


# ─────────────────────────────────────────
# Star
# ─────────────────────────────────────────

@interactions_bp.post("/interactions/star")
@login_required
def toggle_star():
    data    = request.get_json(silent=True) or {}
    to_id   = data.get("to_user_id")
    from_id = session["user_id"]

    conn = get_db()

    target = _validate_target(conn, from_id, to_id)
    if not target:
        conn.close()
        return jsonify(success=False, message="invalid target"), 400

    current            = _get_interaction(conn, from_id, to_id)
    currently_starred  = bool(current and current["starred"])
    previous_star_id    = None

    if currently_starred:
        # Deactivating: like state is left untouched.
        result_liked   = bool(current and current["liked"])
        result_starred = False
        _upsert_interaction(conn, from_id, to_id, int(result_liked), 0)

    else:
        # Activating: clear any other star this user currently holds
        # (a user may only have ONE active star at a time).
        prev = conn.execute(
            """
            SELECT to_user_id
            FROM interactions
            WHERE event_id=? AND from_user_id=? AND starred=1 AND to_user_id != ?
            """,
            (EVENT_ID, from_id, to_id),
        ).fetchone()

        if prev:
            previous_star_id = prev["to_user_id"]
            prev_interaction = _get_interaction(conn, from_id, previous_star_id)
            prev_liked = bool(prev_interaction and prev_interaction["liked"])
            _upsert_interaction(conn, from_id, previous_star_id, int(prev_liked), 0)

        # Starring always forces like = true.
        result_liked   = True
        result_starred = True
        _upsert_interaction(conn, from_id, to_id, 1, 1)

    conn.commit()

    _recompute_match(conn, from_id, to_id)
    if previous_star_id:
        _recompute_match(conn, from_id, previous_star_id)

    conn.commit()
    conn.close()

    return jsonify(
        success=True,
        liked=result_liked,
        starred=result_starred,
        previous_star=previous_star_id,
    )