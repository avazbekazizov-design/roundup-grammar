"""Roʻyxatdan oʻtish va kirish.

Oʻqituvchi va ota-ona — login + parol (kamida 6 belgi).
Oʻquvchi — login + 4 xonali PIN; oʻzi roʻyxatdan oʻtsa, sinf kodi shart
(shunda har bir bola hisobi biror oʻqituvchiga bogʻlangan boʻladi).
"""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Classroom, Membership, User, now
from ..security import (check_lock, clear_fails, current_user, hash_secret, make_token,
                        note_fail, random_code, verify_secret)

router = APIRouter(prefix="/api", tags=["auth"])
LOGIN_RE = re.compile(r"^[a-z0-9][a-z0-9._]{2,29}$")


def norm_login(v: str) -> str:
    v = (v or "").strip().lower()
    if not LOGIN_RE.match(v):
        raise ValueError("Login 3–30 belgi: lotin harflari, raqam, nuqta yoki pastki chiziq")
    return v


def norm_name(v: str) -> str:
    v = " ".join((v or "").split())
    if not 2 <= len(v) <= 80:
        raise ValueError("Ism 2–80 belgi boʻlishi kerak")
    return v


class LoginIn(BaseModel):
    login: str
    secret: str


class AdultIn(BaseModel):
    full_name: str
    login: str
    password: str = Field(min_length=6, max_length=100)
    _n = field_validator("full_name")(norm_name)
    _l = field_validator("login")(norm_login)


class StudentIn(BaseModel):
    full_name: str
    login: str
    pin: str = Field(pattern=r"^\d{4}$")
    class_code: str
    _n = field_validator("full_name")(norm_name)
    _l = field_validator("login")(norm_login)


def user_out(u: User, db: Session) -> dict:
    out = {"id": u.id, "role": u.role, "login": u.login, "name": u.full_name,
           "paid": has_access(u), "paid_until": u.paid_until.isoformat() if u.paid_until else None,
           "edutest": bool(u.ext_id), "free_units": settings.free_units}
    if u.role == "student":
        out["parent_code"] = u.parent_code
        rows = db.execute(select(Classroom).join(Membership).where(Membership.student_id == u.id)).scalars()
        out["classes"] = [{"id": c.id, "name": c.name, "book": c.book} for c in rows]
    return out


def has_access(u: User) -> bool:
    """Barcha mavzular ochiqmi: admin doim, qolganlar (oʻqituvchi ham) — obuna muddati ichida.

    Oʻqituvchi bepul ochilmaydi: EduTest'da har kim tekshiruvsiz «ustoz» boʻlib
    roʻyxatdan oʻta oladi, ya'ni bu rol orqali obunasiz barcha mavzular ochilib
    ketardi. Oʻqituvchi vazifa berishi va natijalarni koʻrishi uchun mavzu
    ochishi shart emas; oʻquvchining mavzulari uning oilasi toʻlovi bilan ochiladi.
    """
    if u.role == "admin":
        return True
    return bool(u.paid_until and u.paid_until > now())


def self_register_allowed() -> None:
    if not settings.allow_self_register:
        raise HTTPException(403, "Roʻyxatdan oʻtish edukidsonline.uz orqali")


def unique_parent_code(db: Session) -> str:
    while True:
        code = random_code(8)
        if not db.scalar(select(User.id).where(User.parent_code == code)):
            return code


def ensure_free(db: Session, login: str) -> None:
    if db.scalar(select(User.id).where(User.login == login)):
        raise HTTPException(409, "Bu login band. Boshqasini tanlang")


@router.post("/auth/login")
def login(data: LoginIn, db: Session = Depends(get_db)):
    lg = data.login.strip().lower()
    check_lock(lg)
    u = db.scalar(select(User).where(User.login == lg))
    if not u or not verify_secret(data.secret, u.secret_hash):
        note_fail(lg)
        raise HTTPException(401, "Login yoki parol (PIN) notoʻgʻri")
    if not u.is_active:
        raise HTTPException(403, "Hisob oʻchirilgan. Administratorga murojaat qiling")
    clear_fails(lg)
    return {"token": make_token(u), "user": user_out(u, db)}


def _register_adult(data: AdultIn, role: str, db: Session):
    ensure_free(db, data.login)
    u = User(role=role, login=data.login, full_name=data.full_name, secret_hash=hash_secret(data.password))
    db.add(u)
    db.commit()
    return {"token": make_token(u), "user": user_out(u, db)}


@router.post("/auth/register/teacher")
def register_teacher(data: AdultIn, db: Session = Depends(get_db)):
    self_register_allowed()
    return _register_adult(data, "teacher", db)


@router.post("/auth/register/parent")
def register_parent(data: AdultIn, db: Session = Depends(get_db)):
    self_register_allowed()
    return _register_adult(data, "parent", db)


@router.post("/auth/register/student")
def register_student(data: StudentIn, db: Session = Depends(get_db)):
    self_register_allowed()
    cls = db.scalar(select(Classroom).where(Classroom.join_code == data.class_code.strip().upper()))
    if not cls:
        raise HTTPException(404, "Sinf kodi topilmadi. Oʻqituvchingizdan kodni soʻrang")
    ensure_free(db, data.login)
    u = User(role="student", login=data.login, full_name=data.full_name, secret_hash=hash_secret(data.pin),
             parent_code=unique_parent_code(db), created_by=cls.teacher_id)
    db.add(u)
    db.flush()
    db.add(Membership(class_id=cls.id, student_id=u.id))
    db.commit()
    return {"token": make_token(u), "user": user_out(u, db)}


@router.get("/me")
def me(u: User = Depends(current_user), db: Session = Depends(get_db)):
    return user_out(u, db)


class SecretChange(BaseModel):
    old: str
    new: str = Field(min_length=4, max_length=100)


@router.post("/me/secret")
def change_secret(data: SecretChange, u: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_secret(data.old, u.secret_hash):
        raise HTTPException(400, "Eski parol (PIN) notoʻgʻri")
    if u.role == "student" and not re.fullmatch(r"\d{4}", data.new):
        raise HTTPException(400, "PIN 4 ta raqamdan iborat boʻlishi kerak")
    if u.role != "student" and len(data.new) < 6:
        raise HTTPException(400, "Parol kamida 6 belgi boʻlishi kerak")
    u.secret_hash = hash_secret(data.new)
    db.commit()
    return {"ok": True}
