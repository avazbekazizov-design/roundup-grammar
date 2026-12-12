"""EduTest (edukidsonline.uz) orqali kirish — yagona login va obuna.

Round-Up EduTest ichida «📘 Grammatika» boʻlimi sifatida (ichki oyna)
ochiladi. Bola u yerda allaqachon kirgan, ota-ona esa toʻlovni oʻsha
yerda (Click) qilgan. Shuning uchun:

    1. EduTest sahifasi oynaga tokenini beradi: ?ext_token=<JWT>
    2. Round-Up bu tokenni EduTest'ning OʻZIGA yuboradi (EDUTEST_AUTH_URL)
       va «bu kim?» deb soʻraydi. Biz EduTest kalitini bilmaymiz va
       bilishimiz shart emas — ishonch manbai EduTest javobi.
    3. Javobdagi rol boʻyicha shu yerdagi hisob topiladi yoki yaratiladi,
       grammatika obunasi muddati (entitlements.grammar.until) yoziladi.
    4. Round-Up oʻz tokenini qaytaradi.

Ota-ona kirganda uning farzandlari ham (EduTest roʻyxatidan) yaratiladi va
ulanadi — oila ikki joyda ikki marta kiritilmaydi.
"""
import secrets
from datetime import datetime

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Classroom, Membership, ParentLink, User, now
from ..security import hash_secret, make_token, random_code
from .auth import unique_parent_code, user_out

router = APIRouter(prefix="/api", tags=["edutest"])

ROLES = {"student": "student", "parent": "parent", "admin": "admin", "teacher": "teacher"}


class ExternalIn(BaseModel):
    token: str = Field(min_length=10, max_length=4000)


def fetch_edutest_user(token: str) -> dict:
    """Tokenni EduTest'ga yuborib, foydalanuvchini aniqlaydi."""
    try:
        r = httpx.get(settings.edutest_auth_url, timeout=15,
                      headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
    except httpx.HTTPError:
        raise HTTPException(502, "EduTest bilan bogʻlanib boʻlmadi. Birozdan keyin urinib koʻring")
    if r.status_code in (401, 403):
        raise HTTPException(401, "EduTest sessiyasi tugagan. edukidsonline.uz ga qayta kiring")
    if r.status_code != 200:
        raise HTTPException(502, "EduTest javob bermadi")
    data = r.json()
    if not isinstance(data, dict) or not (data.get("user") or data).get("id"):
        raise HTTPException(401, "EduTest foydalanuvchini qaytarmadi")
    return data


def grammar_until(data: dict) -> datetime | None:
    """entitlements.grammar = {active, until: "YYYY-MM-DD HH:MM:SS"}."""
    g = ((data.get("entitlements") or {}).get("grammar") or {})
    if not g.get("active") or not g.get("until"):
        return None
    try:
        return datetime.fromisoformat(str(g["until"]).replace("T", " ").replace("Z", "")[:19])
    except ValueError:
        return None


def upsert(db: Session, ext_id: str, role: str, name: str, paid: datetime | None) -> User:
    u = db.scalar(select(User).where(User.ext_id == ext_id))
    if not u:
        login = ext_id.replace("edutest:", "et.").replace(":", "")
        u = User(role=role, login=login, ext_id=ext_id, full_name=name[:80] or "Foydalanuvchi",
                 secret_hash=hash_secret(secrets.token_urlsafe(24)))  # parol bilan kirib boʻlmaydi
        if role == "student":
            u.parent_code = unique_parent_code(db)
        db.add(u)
        db.flush()
    else:
        u.full_name = (name or u.full_name)[:80]
        u.role = role
    u.paid_until = paid
    return u


@router.post("/auth/edutest")
def edutest_login(data: ExternalIn, db: Session = Depends(get_db)):
    ext = fetch_edutest_user(data.token)
    # EduTest /auth/me javobi: {"user": {..., "student"|"children", "entitlements"}}
    eu = ext.get("user", ext)
    ext = {**ext, **eu}
    role = ROLES.get(eu.get("role"))
    if not role:
        raise HTTPException(403, "Bu rol uchun grammatika boʻlimi yoʻq")
    name = eu.get("full_name") or eu.get("username") or ""
    paid = grammar_until(ext)

    if role == "student":
        sid = (ext.get("student") or {}).get("student_id")
        if not sid:
            raise HTTPException(401, "EduTest oʻquvchi maʼlumotini qaytarmadi")
        u = upsert(db, f"edutest:s:{sid}", "student", name, paid)
    else:
        u = upsert(db, f"edutest:u:{eu['id']}", role, name, paid)
        if role == "parent":
            # Farzandlar: EduTest'dagi roʻyxat bilan bir xil boʻladi.
            keep = set()
            for ch in ext.get("children") or []:
                sid = ch.get("student_id")
                if not sid:
                    continue
                kid = db.scalar(select(User).where(User.ext_id == f"edutest:s:{sid}"))
                if not kid:
                    kid = upsert(db, f"edutest:s:{sid}", "student", ch.get("full_name") or "", paid)
                elif paid and (not kid.paid_until or kid.paid_until < paid):
                    kid.paid_until = paid   # ota-ona hozir toʻlagan boʻlsa — bolada ham darhol ochiladi
                keep.add(kid.id)
                if not db.scalar(select(ParentLink).where(ParentLink.parent_id == u.id,
                                                          ParentLink.student_id == kid.id)):
                    db.add(ParentLink(parent_id=u.id, student_id=kid.id))
            # EduTest'da olib tashlangan farzand bu yerda ham koʻrinmasin.
            for link in db.scalars(select(ParentLink).where(ParentLink.parent_id == u.id)):
                kid = db.get(User, link.student_id)
                if kid and kid.ext_id and kid.id not in keep:
                    db.delete(link)

        if role == "teacher":
            sync_teacher_class(db, u, ext.get("students") or [])

    if not u.is_active:
        raise HTTPException(403, "Hisob bloklangan")
    u.last_seen = now()
    db.commit()
    return {"token": make_token(u), "user": user_out(u, db)}


EDUTEST_CLASS = "EduTest oʻquvchilarim"


def sync_teacher_class(db: Session, teacher: User, students: list) -> None:
    """Ustozning EduTest'dagi oʻquvchilari (ota-ona tasdiqlaganlari) — bu yerda bitta sinf.

    Sinf kodi "ET" bilan boshlanadi: shu belgi orqali u topiladi va interfeysda
    "EduTest sinfi" deb koʻrsatiladi (oʻquvchi qoʻshish/chiqarish EduTest'da).
    Oʻquvchining obuna muddatiga tegilmaydi — u oilaning toʻloviga bogʻliq.
    """
    c = db.scalar(select(Classroom).where(Classroom.teacher_id == teacher.id,
                                          Classroom.join_code.like("ET%")))
    if not c:
        while True:
            code = "ET" + random_code(6)
            if not db.scalar(select(Classroom.id).where(Classroom.join_code == code)):
                break
        c = Classroom(teacher_id=teacher.id, name=EDUTEST_CLASS, book=1, join_code=code)
        db.add(c)
        db.flush()
    keep = set()
    for st in students:
        sid = st.get("student_id")
        if not sid:
            continue
        kid = db.scalar(select(User).where(User.ext_id == f"edutest:s:{sid}"))
        if not kid:
            kid = upsert(db, f"edutest:s:{sid}", "student", st.get("full_name") or "", None)
        keep.add(kid.id)
        if not db.scalar(select(Membership).where(Membership.class_id == c.id,
                                                  Membership.student_id == kid.id)):
            db.add(Membership(class_id=c.id, student_id=kid.id))
    for m in db.scalars(select(Membership).where(Membership.class_id == c.id)):
        if m.student_id not in keep:
            db.delete(m)
