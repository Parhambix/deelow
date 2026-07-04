from flask import Blueprint, render_template, session

from auth_helpers import login_required
from db import get_db

matches_bp = Blueprint("matches", __name__)

EVENT_ID = 1


@matches_bp.route("/matches")
@login_required
def my_matches():

    conn = get_db()
    user_id = session["user_id"]

    rows = conn.execute(
        """
        SELECT
            m.*,

            CASE WHEN m.user1_id = ? THEN u2.id               ELSE u1.id              END AS partner_id,
            CASE WHEN m.user1_id = ? THEN u2.full_name        ELSE u1.full_name       END AS partner_name,
            CASE WHEN m.user1_id = ? THEN u2.photo_filename   ELSE u1.photo_filename  END AS partner_photo,
            CASE WHEN m.user1_id = ? THEN u2.age              ELSE u1.age             END AS partner_age,
            CASE WHEN m.user1_id = ? THEN u2.occupation       ELSE u1.occupation      END AS partner_job,
            CASE WHEN m.user1_id = ? THEN u2.is_admin         ELSE u1.is_admin        END AS partner_is_admin

        FROM matches m

        JOIN users u1 ON u1.id = m.user1_id
        JOIN users u2 ON u2.id = m.user2_id

        WHERE
            m.event_id = ?
            AND (m.user1_id = ? OR m.user2_id = ?)

        ORDER BY m.created_at DESC
        """,
        (
            user_id, user_id, user_id, user_id, user_id, user_id,
            EVENT_ID, user_id, user_id,
        )
    ).fetchall()

    conn.close()

    return render_template("matches.html", matches=rows)