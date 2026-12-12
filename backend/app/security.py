"""Parol/PIN xeshlash, tokenlar, rollar boʻyicha ruxsat, login urinishlarini cheklash."""
import secrets
import string
import time
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import User, now

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer = HTTPBearer(auto_error=False)
ALG = "HS256"


def hash_secret(raw: str) -> str:
    return pwd.hash(raw)


def verify_secret(raw: str, hashed: str) -> bool:
    try:
        return pwd.verify(raw, hashed)
    except ValueError:
        return False


def make_token(user: User) -> str:
    exp = datetime.now(timezone.utc) + timedelta(days=settings.token_days)
    return jwt.encode({"sub": str(user.id), "role": user.role, "exp": exp}, settings.secret_key, algorithm=ALG)


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    if not cred:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Tizimga kiring")
    try:
        uid = int(jwt.decode(cred.credentials, settings.secret_key, algorithms=[ALG])["sub"])
    except (JWTError, KeyError, ValueError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessiya muddati tugagan, qaytadan kiring")
    user = db.get(User, uid)
    if not user or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Hisob topilmadi yoki oʻchirilgan")
    # last_seen ni har soʻrovda emas, 5 daqiqada bir yangilaymiz.
    if not user.last_seen or (now() - user.last_seen).total_seconds() > 300:
        user.last_seen = now()
        db.commit()
    return user


def role(*roles: str):
    def dep(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Bu boʻlim sizning rolingiz uchun emas")
        return user
    return dep


# ── Login urinishlarini cheklash (PIN 4 xonali — taxmin qilib topishdan himoya) ──
_fails: dict[str, list[float]] = {}


def check_lock(login: str) -> None:
    window = settings.login_lock_minutes * 60
    recent = [t for t in _fails.get(login, []) if time.time() - t < window]
    _fails[login] = recent
    if len(recent) >= settings.login_max_fails:
        left = int((window - (time.time() - recent[0])) // 60) + 1
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, f"Koʻp marta xato kiritildi. {left} daqiqadan keyin urinib koʻring")


def note_fail(login: str) -> None:
    _fails.setdefault(login, []).append(time.time())


def clear_fails(login: str) -> None:
    _fails.pop(login, None)


# ── Kodlar ──
_ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # oʻxshash belgilar (0/O, 1/I) yoʻq


def random_code(n: int = 6) -> str:
    return "".join(secrets.choice(_ALPHA) for _ in range(n))


def random_pin() -> str:
    return "".join(secrets.choice(string.digits) for _ in range(4))
