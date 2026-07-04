from db import get_db


def toggle_like(event_id, from_user_id, to_user_id):

    conn = get_db()

    row = conn.execute(
        """
        SELECT liked, starred
        FROM interactions
        WHERE event_id=?
        AND from_user_id=?
        AND to_user_id=?
        """,
        (event_id, from_user_id, to_user_id)
    ).fetchone()

    if not row:

        conn.execute(
            """
            INSERT INTO interactions(
                event_id,
                from_user_id,
                to_user_id,
                liked,
                starred
            )
            VALUES (?, ?, ?, 1, 0)
            """,
            (event_id, from_user_id, to_user_id)
        )

        conn.commit()
        conn.close()

        return {
            "liked": 1,
            "starred": 0
        }

    liked = row["liked"]
    starred = row["starred"]

    # خاموش کردن لایک
    if liked == 1:

        conn.execute(
            """
            UPDATE interactions
            SET liked=0,
                starred=0
            WHERE event_id=?
            AND from_user_id=?
            AND to_user_id=?
            """,
            (event_id, from_user_id, to_user_id)
        )

        conn.commit()
        conn.close()

        return {
            "liked": 0,
            "starred": 0
        }

    # روشن کردن لایک
    conn.execute(
        """
        UPDATE interactions
        SET liked=1
        WHERE event_id=?
        AND from_user_id=?
        AND to_user_id=?
        """,
        (event_id, from_user_id, to_user_id)
    )

    conn.commit()
    conn.close()

    return {
        "liked": 1,
        "starred": starred
    }


from db import get_db


def toggle_star(event_id, from_user_id, to_user_id):

    conn = get_db()

    row = conn.execute(
        """
        SELECT liked, starred
        FROM interactions
        WHERE event_id=?
        AND from_user_id=?
        AND to_user_id=?
        """,
        (event_id, from_user_id, to_user_id)
    ).fetchone()

    # اگر قبلاً ستاره داشت → حذف
    if row and row["starred"] == 1:

        conn.execute(
            """
            UPDATE interactions
            SET starred=0
            WHERE event_id=?
            AND from_user_id=?
            AND to_user_id=?
            """,
            (event_id, from_user_id, to_user_id)
        )

        conn.commit()
        conn.close()

        return {
            "liked": row["liked"],
            "starred": 0
        }

    # حذف همه ستاره‌های قبلی
    conn.execute(
        """
        UPDATE interactions
        SET starred=0
        WHERE event_id=?
        AND from_user_id=?
        """,
        (event_id, from_user_id)
    )

    if row:

        conn.execute(
            """
            UPDATE interactions
            SET liked=1,
                starred=1
            WHERE event_id=?
            AND from_user_id=?
            AND to_user_id=?
            """,
            (event_id, from_user_id, to_user_id)
        )

    else:

        conn.execute(
            """
            INSERT INTO interactions(
                event_id,
                from_user_id,
                to_user_id,
                liked,
                starred
            )
            VALUES (?, ?, ?, 1, 1)
            """,
            (event_id, from_user_id, to_user_id)
        )

    conn.commit()
    conn.close()

    return {
        "liked": 1,
        "starred": 1
    }



from db import get_db


def get_user_interaction(
    event_id,
    from_user_id,
    to_user_id
):

    conn = get_db()

    row = conn.execute(
        """
        SELECT liked, starred
        FROM interactions
        WHERE event_id=?
        AND from_user_id=?
        AND to_user_id=?
        """,
        (event_id, from_user_id, to_user_id)
    ).fetchone()

    conn.close()

    if not row:

        return {
            "liked": 0,
            "starred": 0
        }

    return {
        "liked": row["liked"],
        "starred": row["starred"]
    }