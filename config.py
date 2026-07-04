from pathlib import Path
import secrets

BASE_DIR = Path(__file__).resolve().parent

DATABASE = BASE_DIR / "deelow.db"

UPLOAD_FOLDER = BASE_DIR / "static" / "uploads"

SECRET_KEY = secrets.token_hex(32)

ALLOWED_EXTENSIONS = {
    "png",
    "jpg",
    "jpeg",
    "webp"
}

MAX_CONTENT_LENGTH = 8 * 1024 * 1024