"""Sozlamalar — hammasi muhit oʻzgaruvchilaridan olinadi (Render dashboard yoki .env)."""
import os
import secrets


def _list(value: str) -> list[str]:
    return [v.strip().rstrip("/") for v in value.replace(",", " ").split() if v.strip()]


class Settings:
    # Lokal: SQLite fayl. Serverda: postgresql://... yoki sqlite:////var/data/roundup.db
    database_url: str = os.getenv("DATABASE_URL", "sqlite:///./roundup.db")
    # Tokenlarni imzolash kaliti. Serverda albatta muhitda berilishi kerak,
    # aks holda har qayta ishga tushganda hamma foydalanuvchi tizimdan chiqib ketadi.
    secret_key: str = os.getenv("SECRET_KEY") or secrets.token_urlsafe(32)
    token_days: int = int(os.getenv("TOKEN_DAYS", "60"))
    # Ilova sahifasi joylashgan manzillar (GitHub Pages va lokal sinov).
    cors_origins: list[str] = _list(os.getenv(
        "CORS_ORIGINS",
        "https://avazbekazizov-design.github.io http://localhost:8090 http://127.0.0.1:8090 http://localhost:8000",
    ))
    # Birinchi ishga tushishda shu maʼlumotlar bilan administrator yaratiladi.
    admin_login: str = os.getenv("ADMIN_LOGIN", "admin")
    admin_password: str | None = os.getenv("ADMIN_PASSWORD")
    # EduTest (edukidsonline.uz): token shu manzilda tekshiriladi ("bu kim?").
    edutest_auth_url: str = os.getenv(
        "EDUTEST_AUTH_URL", "https://edutest-api-1wc8.onrender.com/api/v1/auth/me")
    # Oʻzi roʻyxatdan oʻtish (oʻqituvchi/ota-ona/oʻquvchi). Kirish faqat EduTest
    # orqali boʻlgani uchun standart holatda oʻchiq.
    allow_self_register: bool = os.getenv("ALLOW_SELF_REGISTER", "0") == "1"
    # Har kitobning nechta mavzusi obunasiz ochiq.
    free_units: int = int(os.getenv("FREE_UNITS", "3"))
    # PIN/parolni ketma-ket necha marta xato terish mumkin va qancha bloklanadi.
    login_max_fails: int = 5
    login_lock_minutes: int = 10


settings = Settings()
