from flask import (
    Blueprint,
    jsonify,
    session
)

import json

from db import get_db
from auth_helpers import login_required

profile_bp = Blueprint(
    "profile",
    __name__
)


@profile_bp.route("/api/profile/<int:user_id>")
@login_required
def profile(user_id):

    conn = get_db()

    me = session["user_id"]
    event_id = session["event_id"]

    user = conn.execute(
        """
        SELECT
            id,
            full_name,
            age,
            occupation,
            education,
            bio,
            tags,
            photo_filename

        FROM users

        WHERE id=?
        """,
        (user_id,)
    ).fetchone()

    if not user:

        conn.close()

        return jsonify(
            {
                "success":False
            }
        ),404

    interaction = conn.execute(
        """
        SELECT

            liked,
            starred

        FROM interactions

        WHERE

            event_id=?

            AND

            from_user_id=?

            AND

            to_user_id=?

        """,
        (
            event_id,
            me,
            user_id
        )
    ).fetchone()

    conn.close()

    liked=False
    starred=False

    if interaction:

        liked=bool(
            interaction["liked"]
        )

        starred=bool(
            interaction["starred"]
        )

    tags=[]

    if user["tags"]:

        try:

            tags=json.loads(
                user["tags"]
            )

        except:

            tags=[]

    return jsonify(

        {
            "success":True,

            "user":{

                "id":user["id"],

                "name":user["full_name"],

                "age":user["age"],

                "occupation":user["occupation"],

                "education":user["education"],

                "bio":user["bio"],

                "photo":user["photo_filename"],

                "tags":tags,

                "liked":liked,

                "starred":starred
            }

        }

    )