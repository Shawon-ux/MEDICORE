from datetime import timedelta

import pyotp
import io

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import Response
from PIL import Image, ImageOps
from pydantic import BaseModel
from sqlalchemy.orm import Session as DB

from ..db import get_db
from ..models import Notification, User, now
from ..security import (PERMISSIONS, ROLE_LABELS, audit, check_password_strength, current_user, hash_password,
                        issue_tokens, load_bytes, rate_limit, store_bytes, refresh_tokens, revoke_user_sessions, verify_password, client_ip)

router = APIRouter(tags=["auth"])


class LoginIn(BaseModel):
    email: str
    password: str
    otp: str | None = None


class RefreshIn(BaseModel):
    refresh_token: str


def user_out(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "role_label": ROLE_LABELS.get(u.role, u.role),
            "permissions": sorted(PERMISSIONS.get(u.role, set())), "mfa_enabled": u.mfa_enabled, "status": u.status,
            "notify_prefs": u.notify_prefs or {}, "job_title": u.job_title or "", "department": u.department or "",
            "phone": u.phone or "", "bio": u.bio or "", "has_avatar": bool(u.avatar_key), "avatar_version": u.avatar_version or 0}


@router.post("/auth/login")
def login(body: LoginIn, request: Request, db: DB = Depends(get_db)):
    rate_limit(f"login:{client_ip(request)}", 20, 60)
    u = db.query(User).filter(User.email == body.email.strip().lower()).first()
    generic = HTTPException(401, "Invalid email or password.")
    if not u:
        audit(db, None, "login_failed", detail=f"unknown account {body.email[:80]}", request=request)
        raise generic
    if u.locked_until and u.locked_until > now():
        raise HTTPException(423, "Account temporarily locked after repeated failed sign-ins. Try again later.")
    if u.status != "active" or not verify_password(u.password_hash, body.password):
        u.failed_logins += 1
        if u.failed_logins >= 5:
            u.locked_until = now() + timedelta(minutes=15)
            u.failed_logins = 0
        db.commit()
        audit(db, u, "login_failed", request=request)
        raise generic
    if u.mfa_enabled:
        if not body.otp:
            raise HTTPException(401, "MFA code required.", headers={"X-MFA-Required": "1"})
        if not pyotp.TOTP(u.mfa_secret).verify(body.otp, valid_window=1):
            audit(db, u, "login_failed", detail="bad MFA code", request=request)
            raise HTTPException(401, "Invalid MFA code.", headers={"X-MFA-Required": "1"})
    u.failed_logins, u.locked_until = 0, None
    db.commit()
    audit(db, u, "login", request=request)
    return {**issue_tokens(db, u), "user": user_out(u)}


@router.post("/auth/refresh")
def refresh(body: RefreshIn, db: DB = Depends(get_db)):
    return refresh_tokens(db, body.refresh_token)


@router.post("/auth/logout")
def logout(request: Request, user: User = Depends(current_user), db: DB = Depends(get_db)):
    revoke_user_sessions(db, user.id)
    audit(db, user, "logout", request=request)
    return {"ok": True}


@router.get("/users/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


@router.post("/users/me/password")
def change_password(body: PasswordIn, request: Request, user: User = Depends(current_user), db: DB = Depends(get_db)):
    if not verify_password(user.password_hash, body.current_password):
        raise HTTPException(403, "Current password is incorrect.")
    check_password_strength(body.new_password)
    user.password_hash = hash_password(body.new_password)
    db.commit()
    revoke_user_sessions(db, user.id)
    audit(db, user, "password_changed", request=request)
    return {"ok": True, "message": "Password changed. Please sign in again."}


@router.post("/users/me/mfa/setup")
def mfa_setup(user: User = Depends(current_user), db: DB = Depends(get_db)):
    user.mfa_secret = pyotp.random_base32()
    db.commit()
    return {"secret": user.mfa_secret, "uri": pyotp.TOTP(user.mfa_secret).provisioning_uri(user.email, issuer_name="MediCore")}


class OtpIn(BaseModel):
    otp: str


@router.post("/users/me/mfa/enable")
def mfa_enable(body: OtpIn, request: Request, user: User = Depends(current_user), db: DB = Depends(get_db)):
    if not user.mfa_secret or not pyotp.TOTP(user.mfa_secret).verify(body.otp, valid_window=1):
        raise HTTPException(422, "Invalid code. Start MFA setup again if the problem persists.")
    user.mfa_enabled = True
    db.commit()
    audit(db, user, "mfa_enabled", request=request)
    return user_out(user)


@router.post("/users/me/mfa/disable")
def mfa_disable(body: OtpIn, request: Request, user: User = Depends(current_user), db: DB = Depends(get_db)):
    if not user.mfa_enabled or not pyotp.TOTP(user.mfa_secret).verify(body.otp, valid_window=1):
        raise HTTPException(422, "Invalid code.")
    user.mfa_enabled, user.mfa_secret = False, None
    db.commit()
    audit(db, user, "mfa_disabled", request=request)
    return user_out(user)


class PrefsIn(BaseModel):
    processing: bool = True
    reviews: bool = True


@router.put("/users/me/prefs")
def set_prefs(body: PrefsIn, user: User = Depends(current_user), db: DB = Depends(get_db)):
    user.notify_prefs = body.model_dump()
    db.commit()
    return user_out(user)


# ------------------------------------------------------------ notifications (FR-11)
@router.get("/notifications")
def notifications(limit: int = 30, user: User = Depends(current_user), db: DB = Depends(get_db)):
    limit = max(1, min(limit, 200))
    rows = db.query(Notification).filter_by(user_id=user.id).order_by(Notification.created_at.desc()).limit(limit).all()
    unread = db.query(Notification).filter_by(user_id=user.id, read=False).count()
    return {"unread": unread,
            "items": [{"id": r.id, "kind": r.kind, "message": r.message, "link": r.link, "read": r.read,
                       "created_at": r.created_at.isoformat()} for r in rows]}


@router.post("/notifications/read")
def mark_read(user: User = Depends(current_user), db: DB = Depends(get_db)):
    db.query(Notification).filter_by(user_id=user.id, read=False).update({"read": True})
    db.commit()
    return {"ok": True}


@router.post("/notifications/{nid}/read")
def mark_one_read(nid: str, user: User = Depends(current_user), db: DB = Depends(get_db)):
    n = db.query(Notification).filter_by(id=nid, user_id=user.id).first()  # only your own notifications
    if not n:
        raise HTTPException(404, "Notification not found.")
    n.read = True
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------ profile
class ProfileIn(BaseModel):
    name: str
    job_title: str = ""
    department: str = ""
    phone: str = ""
    bio: str = ""


@router.put("/users/me/profile")
def update_profile(body: ProfileIn, request: Request, user: User = Depends(current_user), db: DB = Depends(get_db)):
    name = " ".join(body.name.split())
    if len(name) < 2:
        raise HTTPException(422, "Please enter your full name (at least 2 characters).")
    user.name, user.job_title, user.department = name[:120], body.job_title.strip()[:120], body.department.strip()[:120]
    user.phone, user.bio = body.phone.strip()[:40], body.bio.strip()[:600]
    db.commit()
    audit(db, user, "profile_updated", "user", user.id, request=request)
    return user_out(user)


@router.post("/users/me/avatar")
async def upload_avatar(request: Request, file: UploadFile = File(...), user: User = Depends(current_user), db: DB = Depends(get_db)):
    data = await file.read(5 * 1024 * 1024 + 1)
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Photo must be under 5 MB.")
    try:
        Image.open(io.BytesIO(data)).verify()
        raw = Image.open(io.BytesIO(data))
        if raw.format not in ("PNG", "JPEG", "WEBP"):
            raise ValueError
        im = ImageOps.exif_transpose(raw)
        im = ImageOps.fit(im.convert("RGB"), (256, 256))  # centre-crop square, re-encoded (strips metadata)
    except Exception:
        raise HTTPException(422, "Please upload a valid PNG, JPEG or WebP image.")
    out = io.BytesIO()
    im.save(out, "JPEG", quality=88)
    user.avatar_key = store_bytes(out.getvalue())
    user.avatar_version = (user.avatar_version or 0) + 1
    db.commit()
    audit(db, user, "avatar_updated", "user", user.id, request=request)
    return user_out(user)


@router.delete("/users/me/avatar")
def delete_avatar(user: User = Depends(current_user), db: DB = Depends(get_db)):
    user.avatar_key, user.avatar_version = None, (user.avatar_version or 0) + 1
    db.commit()
    return user_out(user)


@router.get("/users/{uid}/avatar")
def get_avatar(uid: str, _: User = Depends(current_user), db: DB = Depends(get_db)):
    u = db.get(User, uid)
    if not u or not u.avatar_key:
        raise HTTPException(404, "No photo.")
    return Response(load_bytes(u.avatar_key), media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})
