import os
import uuid

from flask import (
    Blueprint,
    render_template,
    request,
    jsonify,
    session,
    redirect,
    url_for,
)
from werkzeug.utils import secure_filename

from db import get_db
from auth_helpers import login_required

# ─────────────────────────────────────────
# Config
# ─────────────────────────────────────────

admin_bp = Blueprint("admin", __name__, url_prefix="/admin")

EVENT_ID            = 1
UPLOAD_FOLDER        = "static/uploads"
ALLOWED_EXTENSIONS   = {"jpg", "jpeg", "png", "webp"}

# ─────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────

def is_admin():
    if "user_id" not in session:
        return False
    conn = get_db()
    user = conn.execute(
        "SELECT is_admin FROM users WHERE id=?",
        (session["user_id"],)
    ).fetchone()
    conn.close()
    return bool(user and user["is_admin"] == 1)


def allowed_file(filename):
    return (
        "." in filename
        and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS
    )


def save_photo(file):
    if not file or file.filename == "" or not allowed_file(file.filename):
        return None
    ext      = file.filename.rsplit(".", 1)[1].lower()
    filename = f"{uuid.uuid4()}.{ext}"
    file.save(os.path.join(UPLOAD_FOLDER, secure_filename(filename)))
    return filename

# ─────────────────────────────────────────
# Dashboard
# ─────────────────────────────────────────

@admin_bp.get("/")
@login_required
def dashboard():
    if not is_admin():
        return redirect(url_for("main.home"))

    conn = get_db()

    stats = {
        "users": conn.execute(
            "SELECT COUNT(*) FROM users WHERE event_id=?",
            (EVENT_ID,)
        ).fetchone()[0],

        "likes": conn.execute(
            "SELECT COUNT(*) FROM interactions WHERE event_id=? AND liked=1",
            (EVENT_ID,)
        ).fetchone()[0],

        "stars": conn.execute(
            "SELECT COUNT(*) FROM interactions WHERE event_id=? AND starred=1",
            (EVENT_ID,)
        ).fetchone()[0],

        "matches": conn.execute(
            "SELECT COUNT(*) FROM matches WHERE event_id=?",
            (EVENT_ID,)
        ).fetchone()[0],
    }

    users = conn.execute("""
        SELECT *
        FROM users
        WHERE event_id = ?
        ORDER BY is_admin DESC, full_name
    """, (EVENT_ID,)).fetchall()

    interactions = conn.execute("""
        SELECT i.*, u1.full_name AS from_name, u2.full_name AS to_name
        FROM interactions i
        JOIN users u1 ON u1.id = i.from_user_id
        JOIN users u2 ON u2.id = i.to_user_id
        WHERE i.event_id = ?
        ORDER BY i.updated_at DESC
    """, (EVENT_ID,)).fetchall()

    matches = conn.execute("""
        SELECT m.*, u1.full_name AS user1_name, u2.full_name AS user2_name
        FROM matches m
        JOIN users u1 ON u1.id = m.user1_id
        JOIN users u2 ON u2.id = m.user2_id
        WHERE m.event_id = ?
        ORDER BY m.created_at DESC
    """, (EVENT_ID,)).fetchall()

    conn.close()

    return render_template(
        "admin/dashboard.html",
        stats=stats,
        users=users,
        interactions=interactions,
        matches=matches,
    )

# ─────────────────────────────────────────
# Settings & Reset
# ─────────────────────────────────────────

@admin_bp.post("/settings")
@login_required
def save_settings():
    if not is_admin():
        return jsonify(status="error"), 403

    data = request.json
    conn = get_db()
    conn.execute(
        "UPDATE settings SET value=? WHERE key='registration_open'",
        (data["registration_open"],)
    )
    conn.execute(
        "UPDATE settings SET value=? WHERE key='matches_visible'",
        (data["matches_visible"],)
    )
    conn.commit()
    conn.close()
    return jsonify(status="ok")


@admin_bp.post("/reset")
@login_required
def reset_event():
    if not is_admin():
        return jsonify(status="error"), 403

    conn = get_db()
    conn.execute("DELETE FROM interactions WHERE event_id=?", (EVENT_ID,))
    conn.execute("DELETE FROM matches WHERE event_id=?", (EVENT_ID,))
    conn.commit()
    conn.close()
    return jsonify(status="ok")

# ─────────────────────────────────────────
# Users
# ─────────────────────────────────────────

@admin_bp.get("/users/<int:user_id>")
@login_required
def get_user(user_id):
    if not is_admin():
        return jsonify(status="error"), 403

    conn = get_db()
    row = conn.execute(
        "SELECT * FROM users WHERE id=?", (user_id,)
    ).fetchone()
    conn.close()

    if not row:
        return jsonify(status="error"), 404
    return jsonify(dict(row))


@admin_bp.post("/users/create")
@login_required
def create_user():
    if not is_admin():
        return jsonify(status="error"), 403

    form  = request.form
    photo = save_photo(request.files.get("photo"))
    is_admin_flag = 1 if form.get("is_admin") == "on" else 0
    conn  = get_db()

    conn.execute("""
        INSERT INTO users(
            full_name, phone, gender, age,
            occupation, education, bio, tags,
            photo_filename, is_admin, event_id
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?)
    """, (
        form["full_name"], form["phone"], form["gender"], form["age"],
        form["occupation"], form["education"], form["bio"], form["tags"],
        photo, is_admin_flag, EVENT_ID,
    ))

    conn.commit()
    conn.close()
    return jsonify(status="ok")


@admin_bp.post("/users/update/<int:user_id>")
@login_required
def update_user(user_id):
    if not is_admin():
        return jsonify(status="error"), 403

    form = request.form
    conn = get_db()

    old = conn.execute(
        "SELECT photo_filename, is_admin FROM users WHERE id=?", (user_id,)
    ).fetchone()

    if not old:
        conn.close()
        return jsonify(status="error"), 404

    photo = save_photo(request.files.get("photo")) or old["photo_filename"]
    is_admin_flag = 1 if form.get("is_admin") == "on" else 0

    # Prevent removing admin rights from the last remaining admin
    if old["is_admin"] == 1 and is_admin_flag == 0:
        admin_count = conn.execute(
            "SELECT COUNT(*) FROM users WHERE is_admin=1"
        ).fetchone()[0]
        if admin_count <= 1:
            conn.close()
            return jsonify(status="error", message="حداقل یک ادمین باید باقی بماند"), 400

    conn.execute("""
        UPDATE users
        SET
            full_name=?, phone=?, gender=?, age=?,
            occupation=?, education=?, bio=?, tags=?,
            photo_filename=?, is_admin=?
        WHERE id=?
    """, (
        form["full_name"], form["phone"], form["gender"], form["age"],
        form["occupation"], form["education"], form["bio"], form["tags"],
        photo, is_admin_flag, user_id,
    ))

    conn.commit()
    conn.close()
    return jsonify(status="ok")


@admin_bp.post("/users/delete")
@login_required
def delete_user():
    if not is_admin():
        return jsonify(status="error"), 403

    data = request.json
    conn = get_db()

    target = conn.execute(
        "SELECT is_admin FROM users WHERE id=?", (data["id"],)
    ).fetchone()

    if target and target["is_admin"] == 1:
        admin_count = conn.execute(
            "SELECT COUNT(*) FROM users WHERE is_admin=1"
        ).fetchone()[0]
        if admin_count <= 1:
            conn.close()
            return jsonify(status="error", message="حداقل یک ادمین باید باقی بماند"), 400

    conn.execute("DELETE FROM users WHERE id=?", (data["id"],))
    conn.commit()
    conn.close()
    return jsonify(status="ok")