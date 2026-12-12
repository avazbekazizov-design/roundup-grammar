"""Ota-ona: farzandini kod orqali ulash va uning oʻzlashtirishini koʻrish."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import ParentLink, User
from ..security import role
from ..stats import (UNIT_COUNTS, activity, best_by_unit, exercise_detail, recent_attempts, student_brief,
                     student_report, summary)
from .student import my_assignments

router = APIRouter(prefix="/api/parent", tags=["parent"])
Parent = role("parent")


@router.get("/children")
def children(p: User = Depends(Parent), db: Session = Depends(get_db)):
    kids = list(db.execute(select(User).join(ParentLink, ParentLink.student_id == User.id)
                           .where(ParentLink.parent_id == p.id).order_by(User.full_name)).scalars())
    units = best_by_unit(db, [k.id for k in kids])
    return [{**student_brief(k), **summary(units.get(k.id, {}), UNIT_COUNTS),
             "units": {key: v["best"] for key, v in units.get(k.id, {}).items()},
             "activity": activity(db, k.id), "recent": recent_attempts(db, k.id, 15),
             "assignments": my_assignments(db, k.id)} for k in kids]


@router.get("/children/{sid}")
def child_detail(sid: int, book: int | None = None, p: User = Depends(Parent), db: Session = Depends(get_db)):
    """Farzandning batafsil natijasi — oʻqituvchi koʻradigan bilan bir xil (mashqlargacha)."""
    if not db.scalar(select(ParentLink.id).where(ParentLink.parent_id == p.id, ParentLink.student_id == sid)):
        raise HTTPException(404, "Farzand topilmadi")
    return student_report(db, db.get(User, sid), book)


@router.get("/children/{sid}/exercise")
def child_exercise(sid: int, unit: str, e: int, p: User = Depends(Parent), db: Session = Depends(get_db)):
    """Bitta kitob mashqi — oʻqituvchi koʻradigan bilan bir xil."""
    if not db.scalar(select(ParentLink.id).where(ParentLink.parent_id == p.id, ParentLink.student_id == sid)):
        raise HTTPException(404, "Farzand topilmadi")
    try:
        return exercise_detail(db, db.get(User, sid), unit, e)
    except LookupError:
        raise HTTPException(404, "Mashq topilmadi")


class LinkIn(BaseModel):
    parent_code: str


@router.post("/children")
def link_child(data: LinkIn, p: User = Depends(Parent), db: Session = Depends(get_db)):
    kid = db.scalar(select(User).where(User.parent_code == data.parent_code.strip().upper(), User.role == "student"))
    if not kid:
        raise HTTPException(404, "Kod topilmadi. Farzandingiz ilovasidagi «Ota-ona kodi»ni tekshiring")
    if not db.scalar(select(ParentLink.id).where(ParentLink.parent_id == p.id, ParentLink.student_id == kid.id)):
        db.add(ParentLink(parent_id=p.id, student_id=kid.id))
        db.commit()
    return {"ok": True, "child": student_brief(kid)}


@router.delete("/children/{sid}")
def unlink_child(sid: int, p: User = Depends(Parent), db: Session = Depends(get_db)):
    db.query(ParentLink).filter(ParentLink.parent_id == p.id, ParentLink.student_id == sid).delete()
    db.commit()
    return {"ok": True}
