"""Pullik mavzular mazmuni — faqat obunasi borlarga.

Ochiq ilovada (GitHub Pages) har kitobning dastlabki FREE_UNITS ta mavzusi
toʻliq turadi, qolganlaridan faqat nomi. Toʻliq mazmun shu serverda
(roundup_app/content/bookN.json, yopiq repo; manbasi grammar/content/*.js,
grammar/tools/build_content.js yasaydi).

    GET /api/content          — kitoblar mazmuni versiyalari (kichik javob)
    GET /api/content/{kitob}  — shu kitobning pullik mavzulari

Ilova olingan mazmunni telefonda saqlaydi (internetsiz ishlashi uchun) va
versiya oʻzgargandagina qayta yuklaydi.
"""
import hashlib
import json
import os
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response

from ..config import settings
from ..models import User
from ..security import current_user
from .auth import has_access

router = APIRouter(prefix="/api/content", tags=["content"])

CONTENT_DIR = Path(os.getenv("RU_CONTENT_DIR") or Path(__file__).resolve().parents[1] / "content")
BOOKS = range(1, 7)


@lru_cache(maxsize=8)
def _load(book: int) -> tuple[list, str]:
    f = CONTENT_DIR / f"book{book}.json"
    if not f.exists():
        raise HTTPException(503, "Mavzular serverda topilmadi")
    raw = f.read_bytes()
    return json.loads(raw), hashlib.sha256(raw).hexdigest()[:16]


def _paid_only(user: User) -> None:
    if not has_access(user):
        raise HTTPException(402, "Bu mavzular grammatika obunasi bilan ochiladi")


@router.get("")
def versions(response: Response, user: User = Depends(current_user)):
    _paid_only(user)
    response.headers["Cache-Control"] = "no-store"
    return {"free": settings.free_units, "v": {str(b): _load(b)[1] for b in BOOKS}}


@router.get("/books")
def books(response: Response):
    """Kitoblar va mavzular nomlari (ochiq maʼlumot, ilovadagi content/books.js bilan bir xil)."""
    f = CONTENT_DIR / "books.json"
    if not f.exists():
        raise HTTPException(503, "Kitoblar roʻyxati topilmadi")
    response.headers["Cache-Control"] = "public, max-age=600"
    return json.loads(f.read_bytes())


@router.get("/{book}")
def book_content(book: int, response: Response, user: User = Depends(current_user)):
    if book not in BOOKS:
        raise HTTPException(404, "Kitob topilmadi")
    _paid_only(user)
    units, v = _load(book)
    response.headers["Cache-Control"] = "private, no-store"
    free = settings.free_units
    return {"book": book, "v": v, "free": free,
            "units": {str(i): u for i, u in enumerate(units) if i >= free}}
