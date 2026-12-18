import os
import secrets
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("MEDICORE_DATA", BASE / "data"))
DATA.mkdir(parents=True, exist_ok=True)
STORAGE = DATA / "storage"
STORAGE.mkdir(exist_ok=True)

DB_URL = os.environ.get("MEDICORE_DB", f"sqlite:///{(DATA / 'medicore.db').as_posix()}")


def _persistent_secret(name: str, maker) -> str:
    env = os.environ.get(name.upper())
    if env:
        return env
    f = DATA / f".{name}"
    if not f.exists():
        f.write_text(maker())
    return f.read_text().strip()


# Secrets live outside source code (env var or a generated file inside data/, which is git-ignored).
JWT_SECRET = _persistent_secret("jwt_secret", lambda: secrets.token_urlsafe(48))


def _fernet_key():
    from cryptography.fernet import Fernet
    return Fernet.generate_key().decode()


FILE_KEY = _persistent_secret("file_key", _fernet_key)

ACCESS_TTL_MIN = 30
REFRESH_TTL_DAYS = 7
MAX_UPLOAD_MB = 25
ALLOWED_DOC_TYPES = {"application/pdf", "image/png", "image/jpeg", "text/plain"}
CORS_ORIGINS = os.environ.get("MEDICORE_CORS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
MODEL_VERSION_SUMMARY = "medicore-extractive-1.0"
MODEL_VERSION_NER = "medicore-rules-ner-1.0"
