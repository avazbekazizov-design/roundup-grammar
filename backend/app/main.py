"""Round-Up Grammar API.

Ilova sahifasi GitHub Pages'da turadi va bu serverga faqat maʼlumot uchun murojaat qiladi.
Lokal sinovda esa shu server sahifani ham beradi (repo ildizidagi index.html, app.js…).
"""
import logging
from contextlib import asynccontextmanager
from pathlib import Path

import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from .api import admin, auth, content, edutest, parent, student, teacher
from .config import settings
from .db import Base, SessionLocal, engine
from .models import User
from .security import hash_secret

log = logging.getLogger("roundup")


@asynccontextmanager
async def lifespan(_: FastAPI):
    startup()
    yield


app = FastAPI(title="Round-Up Grammar API", version="2.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json",
              lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"],
                   allow_headers=["Authorization", "Content-Type"], max_age=86400)

for r in (auth.router, edutest.router, student.router, teacher.router, parent.router, admin.router,
          content.router):
    app.include_router(r)


def migrate() -> None:
    """create_all mavjud jadvalga yangi ustun qoʻshmaydi — shuni qoʻlda qilamiz."""
    from sqlalchemy import inspect, text
    cols = {c["name"] for c in inspect(engine).get_columns("users")}
    with engine.begin() as con:
        if "ext_id" not in cols:
            con.execute(text("ALTER TABLE users ADD COLUMN ext_id VARCHAR(40)"))
            con.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_ext_id ON users (ext_id)"))
            log.info("Migratsiya: users.ext_id qoʻshildi")
        if "paid_until" not in cols:
            con.execute(text("ALTER TABLE users ADD COLUMN paid_until TIMESTAMP"))
            log.info("Migratsiya: users.paid_until qoʻshildi")
        if "ex" not in {c["name"] for c in inspect(engine).get_columns("attempts")}:
            con.execute(text("ALTER TABLE attempts ADD COLUMN ex JSON"))
            log.info("Migratsiya: attempts.ex qoʻshildi")


def startup() -> None:
    Base.metadata.create_all(engine)
    migrate()
    if not settings.admin_password:
        return
    with SessionLocal() as db:
        if not db.scalar(select(User.id).where(User.login == settings.admin_login)):
            db.add(User(role="admin", login=settings.admin_login, full_name="Administrator",
                        secret_hash=hash_secret(settings.admin_password)))
            db.commit()
            log.info("Administrator yaratildi: %s", settings.admin_login)


@app.get("/api/health")
def health():
    return {"status": "ok", "version": app.version}


# Lokal sinov: sahifani ham shu server beradi.
FRONT = Path(__file__).resolve().parents[2]
# Faqat lokal sinovda: Render'da (RENDER muhit oʻzgaruvchisi bor) repo fayllari ochiq berilmaydi.
if (FRONT / "index.html").exists() and not os.getenv("RENDER"):
    app.mount("/", StaticFiles(directory=FRONT, html=True), name="front")
