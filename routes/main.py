from flask import Blueprint, session, render_template

from auth_helpers import login_required
from db import get_db

main_bp = Blueprint("main", __name__)

EVENT_ID = 1


@main_bp.route("/")
@login_required
def home():

    conn = get_db()

    me = conn.execute(
        "SELECT gender FROM users WHERE id = ?",
        (session["user_id"],)
    ).fetchone()

    target_gender = "female" if me["gender"] == "male" else "male"

    participants = conn.execute(
        """
        SELECT
            u.id,
            u.full_name,
            u.age,
            u.occupation,
            u.photo_filename,
            u.is_admin,
            COALESCE(i.liked,   0) AS liked,
            COALESCE(i.starred, 0) AS starred
        FROM users u
        LEFT JOIN interactions i
            ON  i.to_user_id   = u.id
            AND i.from_user_id = ?
            AND i.event_id     = ?
        WHERE
            u.event_id = ?
            AND u.gender   = ?
        ORDER BY u.full_name
        """,
        (session["user_id"], EVENT_ID, EVENT_ID, target_gender)
    ).fetchall()

    conn.close()

    return render_template(
        "home.html",
        participants=participants,
        current_user_id=session["user_id"],
    )