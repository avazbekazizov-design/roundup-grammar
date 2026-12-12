"""Oʻqituvchi: sinflar, oʻquvchilar, vazifalar va natijalar.

Oʻqituvchi faqat oʻz sinflaridagi oʻquvchilarni koʻradi va boshqaradi.
"""
import re
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Assignment, Classroom, Membership, User
from ..security import hash_secret, random_code, random_pin, role
from ..stats import (UNIT_COUNTS, activity, assignment_status, best_by_unit, exercise_detail, recent_attempts,
                     student_brief, student_report, summary)
from .auth import norm_name, unique_parent_code
from .student import valid_key

router = APIRouter(prefix="/api/teacher", tags=["teacher"])
Teacher = role("teacher", "admin")


def own_class(db: Session, cid: int, t: User) -> Classroom:
    c = db.get(Classroom, cid)
    if not c or (c.teacher_id != t.id and t.role != "admin"):
        raise HTTPException(404, "Sinf topilmadi")
    return c


def own_student(db: Session, sid: int, t: User) -> User:
    q = select(User).join(Membership, Membership.student_id == User.id).join(Classroom, Classroom.id == Membership.class_id) \
        .where(User.id == sid, User.role == "student")
    if t.role != "admin":
        q = q.where(Classroom.teacher_id == t.id)
    s = db.scalar(q.limit(1))
    if not s:
        raise HTTPException(404, "Oʻquvchi topilmadi")
    return s


def class_students(db: Session, cid: int) -> list[User]:
    return list(db.execute(select(User).join(Membership, Membership.student_id == User.id)
                           .where(Membership.class_id == cid).order_by(User.full_name)).scalars())


class ClassIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    book: int = Field(ge=1, le=6)


@router.get("/classes")
def list_classes(t: User = Depends(Teacher), db: Session = Depends(get_db)):
    rows = db.execute(select(Classroom, func.count(Membership.id)).outerjoin(Membership)
                      .where(Classroom.teacher_id == t.id).group_by(Classroom.id).order_by(Classroom.created_at)).all()
    return [{"id": c.id, "name": c.name, "book": c.book, "join_code": c.join_code, "students": n} for c, n in rows]


@router.post("/classes")
def create_class(data: ClassIn, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    while True:
        code = random_code(6)
        if not db.scalar(select(Classroom.id).where(Classroom.join_code == code)):
            break
    c = Classroom(teacher_id=t.id, name=data.name.strip(), book=data.book, join_code=code)
    db.add(c)
    db.commit()
    return {"id": c.id, "name": c.name, "book": c.book, "join_code": c.join_code, "students": 0}


@router.patch("/classes/{cid}")
def update_class(cid: int, data: ClassIn, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    c = own_class(db, cid, t)
    c.name, c.book = data.name.strip(), data.book
    db.commit()
    return {"ok": True}


@router.delete("/classes/{cid}")
def delete_class(cid: int, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    c = own_class(db, cid, t)
    db.query(Assignment).filter(Assignment.class_id == c.id).delete()
    db.delete(c)
    db.commit()
    return {"ok": True}


@router.get("/classes/{cid}")
def class_detail(cid: int, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    c = own_class(db, cid, t)
    students = class_students(db, c.id)
    units = best_by_unit(db, [s.id for s in students])
    asgs = list(db.execute(select(Assignment).where(Assignment.class_id == c.id).order_by(Assignment.created_at.desc())).scalars())
    return {
        "class": {"id": c.id, "name": c.name, "book": c.book, "join_code": c.join_code},
        "students": [{**student_brief(s), **summary(units.get(s.id, {}), UNIT_COUNTS),
                      "units": {k: v["best"] for k, v in units.get(s.id, {}).items()}} for s in students],
        "assignments": [{"id": a.id, "title": a.title, "units": a.units, "min_score": a.min_score,
                         "due": a.due.isoformat() if a.due else None,
                         "status": {s.id: assignment_status(a, units.get(s.id, {})) for s in students}} for a in asgs],
    }


# ── Oʻquvchilar ──
_TR = str.maketrans({"ʻ": "", "ʼ": "", "'": "", "’": "", "‘": "", "`": ""})
_CYR = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюяўқғҳ",
                ["a", "b", "v", "g", "d", "e", "yo", "j", "z", "i", "y", "k", "l", "m", "n", "o", "p", "r", "s", "t",
                 "u", "f", "x", "ts", "ch", "sh", "sh", "", "i", "", "e", "yu", "ya", "o", "q", "g", "h"]))


def suggest_login(db: Session, name: str) -> str:
    raw = "".join(_CYR.get(ch, ch) for ch in name.lower().translate(_TR))
    parts = [re.sub(r"[^a-z0-9]", "", p) for p in raw.split()]
    parts = [p for p in parts if p] or ["pupil"]
    base = (parts[0][:14] + ("." + parts[1][0] if len(parts) > 1 else ""))
    if len(base) < 3:
        base = (base + "pupil")[:5]
    login, n = base, 1
    while db.scalar(select(User.id).where(User.login == login)):
        n += 1
        login = f"{base}{n}"
    return login


class NewStudents(BaseModel):
    names: list[str] = Field(min_length=1, max_length=60)
    _n = field_validator("names")(lambda v: [norm_name(x) for x in v if x.strip()])


@router.post("/classes/{cid}/students")
def add_students(cid: int, data: NewStudents, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    c = own_class(db, cid, t)
    created = []
    for name in data.names:
        login, pin = suggest_login(db, name), random_pin()
        s = User(role="student", login=login, full_name=name, secret_hash=hash_secret(pin),
                 parent_code=unique_parent_code(db), created_by=t.id)
        db.add(s)
        db.flush()
        db.add(Membership(class_id=c.id, student_id=s.id))
        db.commit()
        created.append({"id": s.id, "name": name, "login": login, "pin": pin, "parent_code": s.parent_code})
    return {"created": created}


@router.post("/students/{sid}/reset-pin")
def reset_pin(sid: int, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    s = own_student(db, sid, t)
    pin = random_pin()
    s.secret_hash = hash_secret(pin)
    db.commit()
    return {"login": s.login, "pin": pin}


@router.delete("/classes/{cid}/students/{sid}")
def remove_student(cid: int, sid: int, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    c = own_class(db, cid, t)
    db.query(Membership).filter(Membership.class_id == c.id, Membership.student_id == sid).delete()
    db.commit()
    return {"ok": True}


@router.get("/students/{sid}")
def student_detail(sid: int, book: int | None = None, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    """book — oʻqituvchi kuzatayotgan kitob: soʻnggi mashqlar faqat shu kitobdan."""
    s = own_student(db, sid, t)
    return {**student_report(db, s, book), "parent_code": s.parent_code}


@router.get("/students/{sid}/exercise")
def student_exercise(sid: int, unit: str, e: int, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    """Bitta kitob mashqi: qaysi savolga toʻgʻri, qaysisiga xato javob berilgan."""
    s = own_student(db, sid, t)
    try:
        return exercise_detail(db, s, unit, e)
    except LookupError:
        raise HTTPException(404, "Mashq topilmadi")


# ── Vazifalar ──
class AssignmentIn(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    units: list[str] = Field(min_length=1, max_length=40)
    due: datetime | None = None
    min_score: int = Field(default=70, ge=0, le=100)
    _u = field_validator("units")(lambda v: list(dict.fromkeys(valid_key(k) for k in v)))


@router.post("/classes/{cid}/assignments")
def create_assignment(cid: int, data: AssignmentIn, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    c = own_class(db, cid, t)
    a = Assignment(class_id=c.id, title=data.title.strip(), units=data.units,
                   due=data.due.replace(tzinfo=None) if data.due else None, min_score=data.min_score)
    db.add(a)
    db.commit()
    return {"id": a.id}


@router.delete("/assignments/{aid}")
def delete_assignment(aid: int, t: User = Depends(Teacher), db: Session = Depends(get_db)):
    a = db.get(Assignment, aid)
    if not a:
        raise HTTPException(404, "Vazifa topilmadi")
    own_class(db, a.class_id, t)
    db.delete(a)
    db.commit()
    return {"ok": True}
