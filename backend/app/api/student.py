"""Oʻquvchi: natijalarni yuborish (oflayn navbatdan), oʻz natijalari va vazifalari."""
import re
from typing import Annotated
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Assignment, Attempt, Classroom, Membership, User, now
from ..security import role
from ..stats import UNIT_COUNTS, assignment_status, best_by_unit

router = APIRouter(prefix="/api", tags=["student"])
KEY_RE = re.compile(r"^([1-6])-(r?)(\d{1,2})$")


def valid_key(k: str) -> str:
    m = KEY_RE.match(k or "")
    if not m or int(m.group(3)) >= UNIT_COUNTS[int(m.group(1))]:
        raise ValueError("notoʻgʻri mavzu kaliti")
    return k


class ExIn(BaseModel):
    i: int = Field(ge=0, le=99)        # mavzudagi mashq tartibi
    s: int = Field(ge=0, le=100)       # mashq natijasi, %
    c: int = Field(ge=0, le=100)
    t: int = Field(ge=1, le=100)
    # Birinchi urinishda notoʻgʻri javob berilgan savollar: [savol tartibi, bola javobi]
    w: list[tuple[Annotated[int, Field(ge=0, le=999)], Annotated[str, Field(max_length=120)]]] | None = \
        Field(default=None, max_length=100)
    # Chala qolgan mashq (bola oxirigacha yetmay chiqib ketgan): nechta savolga javob berilgan.
    # Bunday urinish natija/yulduzga taʼsir qilmaydi — faqat oʻqituvchi va ota-ona koʻrishi uchun.
    n: int | None = Field(default=None, ge=0, le=100)


class AttemptIn(BaseModel):
    client_id: str = Field(min_length=6, max_length=40)
    unit: str
    score: int = Field(ge=0, le=100)
    stars: int = Field(ge=0, le=3)
    # Mavzu boʻyicha yigʻma natija (mashqlar bittadan ishlanadi): 5–6-kitobda mavzuda 500 tagacha savol.
    correct: int = Field(ge=0, le=2000)
    total: int = Field(ge=1, le=2000)
    seconds: int = Field(ge=0, le=6 * 3600)
    mistakes: list[str] = Field(default_factory=list, max_length=60)
    at: datetime | None = None
    ex: ExIn | None = None
    _k = field_validator("unit")(valid_key)


class SyncIn(BaseModel):
    attempts: list[AttemptIn] = Field(default_factory=list, max_length=500)


def progress_map(db: Session, sid: int) -> dict:
    # ex — mashqlar boʻyicha eng yaxshi natija: boshqa qurilmada ham qaysi mashq ishlangani tiklanadi.
    out = {}
    for k, v in best_by_unit(db, [sid]).get(sid, {}).items():
        out[k] = {"stars": v["stars"], "best": v["best"]}
        done = {i: e["best"] for i, e in v["ex"].items() if e["tries"]}
        if done:
            out[k]["ex"] = done
    return out


def my_assignments(db: Session, sid: int) -> list[dict]:
    units = best_by_unit(db, [sid]).get(sid, {})
    rows = db.execute(select(Assignment, Classroom).join(Classroom, Assignment.class_id == Classroom.id)
                      .join(Membership, Membership.class_id == Classroom.id)
                      .where(Membership.student_id == sid).order_by(Assignment.created_at.desc())).all()
    return [{"id": a.id, "title": a.title, "class": c.name, "units": a.units, "min_score": a.min_score,
             "due": a.due.isoformat() if a.due else None, **assignment_status(a, units)} for a, c in rows]


@router.post("/progress/sync")
def sync(data: SyncIn, u: User = Depends(role("student")), db: Session = Depends(get_db)):
    accepted = 0
    latest = now() + timedelta(minutes=5)
    for a in data.attempts:
        if db.scalar(select(Attempt.id).where(Attempt.student_id == u.id, Attempt.client_id == a.client_id)):
            continue   # avval qabul qilingan
        at = a.at.replace(tzinfo=None) if a.at else now()
        db.add(Attempt(student_id=u.id, client_id=a.client_id, unit_key=a.unit, score=a.score, stars=a.stars,
                       correct=min(a.correct, a.total), total=a.total, seconds=a.seconds,
                       mistakes=[m[:200] for m in a.mistakes], done_at=min(at, latest),
                       ex=a.ex.model_dump() if a.ex else None))
        try:
            db.commit()
            accepted += 1
        except IntegrityError:
            db.rollback()
    return {"accepted": accepted, "progress": progress_map(db, u.id), "assignments": my_assignments(db, u.id)}


@router.get("/progress")
def my_progress(u: User = Depends(role("student")), db: Session = Depends(get_db)):
    return {"progress": progress_map(db, u.id), "assignments": my_assignments(db, u.id)}


class JoinIn(BaseModel):
    class_code: str


@router.post("/student/join")
def join(data: JoinIn, u: User = Depends(role("student")), db: Session = Depends(get_db)):
    cls = db.scalar(select(Classroom).where(Classroom.join_code == data.class_code.strip().upper()))
    if not cls:
        raise HTTPException(404, "Sinf kodi topilmadi")
    if not db.scalar(select(Membership.id).where(Membership.class_id == cls.id, Membership.student_id == u.id)):
        db.add(Membership(class_id=cls.id, student_id=u.id))
        db.commit()
    return {"ok": True, "class": {"id": cls.id, "name": cls.name, "book": cls.book}}
