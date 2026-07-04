from flask import (
    Blueprint,
    render_template,
    request,
    redirect,
    url_for,
    flash,
    session
)

from db import get_db

auth_bp = Blueprint(
    "auth",
    __name__
)


@auth_bp.route("/login", methods=["GET", "POST"])
def login():

    if request.method == "GET":

        if "user_id" in session:

            if session.get("is_admin"):

                return redirect(
                    url_for("admin.dashboard")
                )

            return redirect(
                url_for("main.home")
            )

        return render_template("login.html")


    phone = request.form.get(
        "phone",
        ""
    ).strip()

    if phone == "":

        flash("شماره موبایل را وارد کنید.")

        return redirect(
            url_for("auth.login")
        )

    conn = get_db()

    user = conn.execute(
        """
        SELECT *
        FROM users
        WHERE phone=?
        """,
        (phone,)
    ).fetchone()

    conn.close()

    if user is None:

        flash("کاربری با این شماره وجود ندارد.")

        return redirect(
            url_for("auth.login")
        )

    session.clear()

    session["user_id"] = user["id"]

    session["is_admin"] = bool(
        user["is_admin"]
    )

    # فعلاً MVP
    session["event_id"] = 1

    if user["is_admin"]:

        return redirect(
            url_for("admin.dashboard")
        )

    return redirect(
        url_for("main.home")
    )


@auth_bp.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("auth.login"))