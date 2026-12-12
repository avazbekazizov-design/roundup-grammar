"""Administrator: umumiy koʻrsatkichlar va hisoblarni yoqish/oʻchirish."""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Attempt, Classroom, Membership, User, now
from ..security import role

router = APIRouter(prefix="/api/admin", tags=["admin"])
Admin = role("admin")


@router.get("/overview")
def overview(a: User = Depends(Admin), db: Session = Depends(get_db)):
    counts = dict(db.execute(select(User.role, func.count()).group_by(User.role)).all())
    week = now() - timedelta(days=7)
    active = db.scalar(select(func.count(func.distinct(Attempt.student_id))).where(Attempt.done_at >= week)) or 0
    teachers = []
    for t in db.execute(select(User).where(User.role == "teacher").order_by(User.created_at.desc())).scalars():
        classes = db.scalar(select(func.count()).select_from(Classroom).where(Classroom.teacher_id == t.id)) or 0
        students = db.scalar(select(func.count(func.distinct(Membership.student_id))).join(Classroom)
                             .where(Classroom.teacher_id == t.id)) or 0
        teachers.append({"id": t.id, "name": t.full_name, "login": t.login, "active": t.is_active,
                         "classes": classes, "students": students,
                         "created": t.created_at.isoformat(), "last_seen": t.last_seen.isoformat() if t.last_seen else None})
    return {"counts": counts, "attempts": db.scalar(select(func.count()).select_from(Attempt)) or 0,
            "active_students_week": active, "teachers": teachers, **learning_stats(db)}


def learning_stats(db: Session) -> dict:
    """Oʻqish statistikasi: kunlik faollik, kitoblar, eng qiyin mavzular, obunachilar."""
    t = now()
    month = t - timedelta(days=30)
    rows = db.execute(select(Attempt.student_id, Attempt.unit_key, Attempt.score, Attempt.seconds,
                             Attempt.done_at)).all()
    # Kunlik (30 kun): mashqlar soni va faol oʻquvchilar
    days: dict[str, dict] = {}
    for r in rows:
        if r.done_at and r.done_at >= month:
            d = days.setdefault(r.done_at.date().isoformat(), {"attempts": 0, "students": set()})
            d["attempts"] += 1
            d["students"].add(r.student_id)
    daily = [{"date": k, "attempts": v["attempts"], "students": len(v["students"])} for k, v in sorted(days.items())]
    # Har mavzu boʻyicha har oʻquvchining eng yaxshi natijasi
    best: dict[tuple, int] = {}
    for r in rows:
        k = (r.student_id, r.unit_key)
        best[k] = max(best.get(k, 0), r.score)
    books: dict[int, dict] = {}
    units: dict[str, list] = {}
    for (sid, key), sc in best.items():
        b = int(key.split("-")[0])
        x = books.setdefault(b, {"book": b, "students": set(), "passed": 0, "scores": []})
        x["students"].add(sid)
        x["scores"].append(sc)
        if sc >= 60:
            x["passed"] += 1
        if "-r" not in key:
            units.setdefault(key, []).append(sc)
    by_book = [{"book": b, "students": len(x["students"]), "passed": x["passed"],
                "avg": round(sum(x["scores"]) / len(x["scores"]))} for b, x in sorted(books.items())]
    hardest = sorted(({"unit": k, "avg": round(sum(v) / len(v)), "students": len(v)}
                      for k, v in units.items() if len(v) >= 2), key=lambda x: x["avg"])[:10]
    minutes = round(sum(r.seconds for r in rows) / 60)
    paid = db.scalar(select(func.count()).select_from(User)
                     .where(User.role == "student", User.paid_until > t)) or 0
    via_edutest = db.scalar(select(func.count()).select_from(User).where(User.ext_id.is_not(None))) or 0
    recent = []
    for at, u in db.execute(select(Attempt, User).join(User, User.id == Attempt.student_id)
                            .order_by(Attempt.done_at.desc()).limit(15)).all():
        recent.append({"name": u.full_name, "unit": at.unit_key, "score": at.score,
                       "at": at.done_at.isoformat() if at.done_at else None})
    return {"daily": daily, "by_book": by_book, "hardest": hardest, "minutes": minutes,
            "paid_students": paid, "via_edutest": via_edutest, "recent": recent,
            "attempts_month": sum(d["attempts"] for d in daily)}


class ActiveIn(BaseModel):
    is_active: bool


@router.patch("/users/{uid}")
def set_active(uid: int, data: ActiveIn, a: User = Depends(Admin), db: Session = Depends(get_db)):
    u = db.get(User, uid)
    if not u or u.id == a.id:
        raise HTTPException(404, "Foydalanuvchi topilmadi")
    u.is_active = data.is_active
    db.commit()
    return {"ok": True}
