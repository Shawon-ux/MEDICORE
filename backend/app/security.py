import hashlib
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from cryptography.fernet import Fernet
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session as DB

from . import config
from .db import get_db
from .models import AccessGrant, AuditLog, Notification, Session, User, Workspace, now

ph = PasswordHasher()
fernet = Fernet(config.FILE_KEY.encode())
bearer = HTTPBearer(auto_error=False)

# ---------------------------------------------------------------- RBAC
PERMISSIONS: dict[str, set[str]] = {
    "admin": {"user:manage", "grant:manage", "audit:read", "model:manage", "knowledge:manage", "system:health", "knowledge:query", "analytics:view"},
    "healthcare_professional": {"workspace:create", "doc:view", "doc:upload", "doc:process", "entity:review", "summary:generate",
                                "summary:review", "imaging:view", "imaging:upload", "imaging:run", "imaging:review", "knowledge:query"},
    "imaging_reviewer": {"doc:view", "imaging:view", "imaging:upload", "imaging:run", "imaging:review", "knowledge:query"},
    "researcher": {"analytics:view", "knowledge:query"},
    "records_officer": {"workspace:create", "doc:view", "doc:upload", "doc:process", "imaging:view", "imaging:upload"},
    "auditor": {"audit:read"},
    "patient": set(),
}
ROLE_LABELS = {
    "admin": "System Administrator", "healthcare_professional": "Healthcare Professional",
    "imaging_reviewer": "Imaging Reviewer", "researcher": "Clinical Researcher",
    "records_officer": "Medical Records Officer", "auditor": "Auditor", "patient": "Patient (future)",
}
# Roles whose workspace access is gated by explicit grants.
CLINICAL_ROLES = {"healthcare_professional", "imaging_reviewer", "records_officer"}


# ---------------------------------------------------------------- passwords
def hash_password(p: str) -> str:
    return ph.hash(p)


def verify_password(h: str, p: str) -> bool:
    try:
        return ph.verify(h, p)
    except (VerifyMismatchError, InvalidHashError):
        return False


def check_password_strength(p: str):
    if len(p) < 10 or p.lower() == p or not any(c.isdigit() for c in p):
        raise HTTPException(422, "Password must be at least 10 characters and include upper-case letters and digits.")


# ---------------------------------------------------------------- tokens
def _sha(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def issue_tokens(db: DB, user: User) -> dict:
    refresh = secrets.token_urlsafe(40)
    sess = Session(user_id=user.id, refresh_hash=_sha(refresh), expires_at=now() + timedelta(days=config.REFRESH_TTL_DAYS))
    db.add(sess)
    db.commit()
    return {"access_token": make_access(user, sess), "refresh_token": refresh, "token_type": "bearer",
            "expires_in": config.ACCESS_TTL_MIN * 60}


def make_access(user: User, sess: Session) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=config.ACCESS_TTL_MIN)
    return jwt.encode({"sub": user.id, "sid": sess.id, "exp": exp}, config.JWT_SECRET, algorithm="HS256")


def refresh_tokens(db: DB, refresh: str) -> dict:
    sess = db.query(Session).filter(Session.refresh_hash == _sha(refresh)).first()
    if not sess or sess.revoked or sess.expires_at < now():
        raise HTTPException(401, "Session expired. Please sign in again.")
    user = db.get(User, sess.user_id)
    if not user or user.status != "active":
        raise HTTPException(401, "Account is not active.")
    new_refresh = secrets.token_urlsafe(40)  # rotate
    sess.refresh_hash = _sha(new_refresh)
    sess.last_seen = now()
    db.commit()
    return {"access_token": make_access(user, sess), "refresh_token": new_refresh, "token_type": "bearer",
            "expires_in": config.ACCESS_TTL_MIN * 60}


def revoke_user_sessions(db: DB, user_id: str):
    db.query(Session).filter(Session.user_id == user_id, Session.revoked == False).update({"revoked": True})  # noqa: E712
    db.commit()


# ---------------------------------------------------------------- rate limiting (in-memory, per process)
_hits: dict[str, deque] = defaultdict(deque)


def rate_limit(key: str, limit: int, window: int = 60):
    t = time.time()
    q = _hits[key]
    while q and q[0] < t - window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Too many requests. Please wait and try again.")
    q.append(t)


# ---------------------------------------------------------------- audit + notifications
def client_ip(request: Request | None) -> str:
    return request.client.host if request is not None and request.client else ""


def audit(db: DB, actor: User | None, action: str, rtype: str = "", rid: str = "", detail: str = "",
          workspace_id: str | None = None, request: Request | None = None, commit: bool = True):
    db.add(AuditLog(actor_id=actor.id if actor else None, actor_label=(actor.email if actor else "anonymous"),
                    action=action, resource_type=rtype, resource_id=rid, workspace_id=workspace_id,
                    detail=detail[:1000], ip=client_ip(request)))
    if commit:
        db.commit()


def notify(db: DB, user_id: str, kind: str, message: str, link: str = ""):
    """Notifications intentionally carry no clinical detail (FR-11)."""
    u = db.get(User, user_id)
    if not u:
        return
    prefs = u.notify_prefs or {}
    key = "reviews" if kind == "review" else "processing"
    if kind != "system" and not prefs.get(key, True):
        return
    db.add(Notification(user_id=user_id, kind=kind, message=message, link=link))
    db.commit()


# ---------------------------------------------------------------- dependencies
def current_user(request: Request, cred: HTTPAuthorizationCredentials | None = Depends(bearer),
                 db: DB = Depends(get_db)) -> User:
    if not cred:
        raise HTTPException(401, "Authentication required.")
    try:
        payload = jwt.decode(cred.credentials, config.JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token.")
    sess = db.get(Session, payload.get("sid"))
    user = db.get(User, payload.get("sub"))
    if not sess or sess.revoked or not user or user.status != "active":
        raise HTTPException(401, "Session is no longer valid.")
    if now() - sess.last_seen > timedelta(minutes=45):  # inactivity expiry
        sess.revoked = True
        db.commit()
        raise HTTPException(401, "Session expired due to inactivity.")
    sess.last_seen = now()
    db.commit()
    request.state.user = user
    return user


def require(*perms: str):
    def dep(request: Request, user: User = Depends(current_user), db: DB = Depends(get_db)) -> User:
        have = PERMISSIONS.get(user.role, set())
        if not all(p in have for p in perms):
            audit(db, user, "access_denied", detail=f"{request.method} {request.url.path} needs {','.join(perms)}", request=request)
            raise HTTPException(403, "Your role does not allow this action.")
        return user
    return dep


def workspace_for(db: DB, user: User, workspace_id: str, request: Request | None = None, log: bool = False) -> Workspace:
    """Resource-level authorization: clinical roles need an explicit grant. Admins and others have none by default."""
    ws = db.get(Workspace, workspace_id)
    allowed = False
    if ws and user.role in CLINICAL_ROLES:
        allowed = db.query(AccessGrant).filter_by(workspace_id=workspace_id, user_id=user.id).first() is not None
    if not ws or not allowed:
        audit(db, user, "access_denied", "workspace", workspace_id, "workspace access refused", request=request)
        raise HTTPException(404, "Workspace not found or you do not have access.")
    if log:
        audit(db, user, "workspace_access", "workspace", ws.id, "", workspace_id=ws.id, request=request)
    return ws


# ---------------------------------------------------------------- encrypted file storage
def store_bytes(data: bytes) -> str:
    key = secrets.token_hex(16)
    (config.STORAGE / f"{key}.bin").write_bytes(fernet.encrypt(data))
    return key


def load_bytes(key: str) -> bytes:
    return fernet.decrypt((config.STORAGE / f"{key}.bin").read_bytes())


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
