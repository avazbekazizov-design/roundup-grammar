"""Maʼlumotlar bazasi jadvallari.

Rollar: admin, teacher (oʻqituvchi), student (oʻquvchi), parent (ota-ona).
Natijalar "attempts" jadvalida — har bir mashq sessiyasi alohida yozuv.
Mavzu kaliti frontend bilan bir xil: "1-0" (1-kitob, 1-mavzu), "1-r0" (takrorlash testi).
"""
from datetime import datetime, timezone

from sqlalchemy import (JSON, Boolean, DateTime, ForeignKey, Integer, String,
                        UniqueConstraint)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    role: Mapped[str] = mapped_column(String(10), index=True)
    login: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    secret_hash: Mapped[str] = mapped_column(String(200))   # parol yoki PIN xeshi
    full_name: Mapped[str] = mapped_column(String(80))
    # Ota-ona farzandini shu kod orqali ulaydi (faqat oʻquvchida).
    parent_code: Mapped[str | None] = mapped_column(String(12), unique=True, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    last_seen: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # EduTest (edukidsonline.uz) orqali kirgan foydalanuvchi: "edutest:s:<student_id>"
    # (oʻquvchi) yoki "edutest:u:<user_id>" (ota-ona, admin, ustoz).
    ext_id: Mapped[str | None] = mapped_column(String(40), unique=True, nullable=True, index=True)
    # Grammatika obunasi shu vaqtgacha (EduTest har kirishda yangilaydi). None — obunasiz.
    paid_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Classroom(Base):
    __tablename__ = "classes"
    id: Mapped[int] = mapped_column(primary_key=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    book: Mapped[int] = mapped_column(Integer, default=1)       # sinf asosiy kitobi
    join_code: Mapped[str] = mapped_column(String(10), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
    members: Mapped[list["Membership"]] = relationship(cascade="all, delete-orphan")


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (UniqueConstraint("class_id", "student_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    joined_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class ParentLink(Base):
    __tablename__ = "parent_links"
    __table_args__ = (UniqueConstraint("parent_id", "student_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    parent_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)


class Attempt(Base):
    __tablename__ = "attempts"
    __table_args__ = (UniqueConstraint("student_id", "client_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    client_id: Mapped[str] = mapped_column(String(40))   # takroriy yuborishdan himoya
    unit_key: Mapped[str] = mapped_column(String(10), index=True)
    score: Mapped[int] = mapped_column(Integer)          # 0–100, birinchi urinishdagi toʻgʻri javoblar %
    stars: Mapped[int] = mapped_column(Integer)
    correct: Mapped[int] = mapped_column(Integer)
    total: Mapped[int] = mapped_column(Integer)
    seconds: Mapped[int] = mapped_column(Integer, default=0)
    mistakes: Mapped[list | None] = mapped_column(JSON, nullable=True)   # xato qilingan savollar matni
    # Kitob mashqi (mashqlar bittadan ishlanadi): {"i": mashq tartibi, "s": %, "c": toʻgʻri, "t": jami}.
    # score/correct/total esa — shu paytdagi mavzu boʻyicha yigʻma natija.
    ex: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    done_at: Mapped[datetime] = mapped_column(DateTime, default=now)     # qurilmadagi vaqt
    received_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Assignment(Base):
    __tablename__ = "assignments"
    id: Mapped[int] = mapped_column(primary_key=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(100))
    units: Mapped[list] = mapped_column(JSON)            # ["1-0", "1-1", ...]
    due: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    min_score: Mapped[int] = mapped_column(Integer, default=70)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)
