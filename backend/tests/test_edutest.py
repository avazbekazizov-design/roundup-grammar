"""EduTest orqali kirish (SSO), obuna muddati va ota-ona farzandlari."""
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api import edutest
from app.config import settings
from app.main import app


class FakeResp:
    def __init__(self, status, data):
        self.status_code, self._d = status, data

    def json(self):
        return self._d


@pytest.fixture
def c():
    with TestClient(app) as client:
        yield client


def fake(monkeypatch, status, data):
    monkeypatch.setattr(edutest.httpx, "get", lambda *a, **k: FakeResp(status, data))


def test_student_sso_free_then_paid(c, monkeypatch):
    sid = uuid.uuid4().int % 10**8
    me = {"id": sid + 1, "role": "student", "full_name": "Ali Valiyev", "student": {"student_id": sid},
          "entitlements": {"grammar": {"active": False, "until": None}}}
    fake(monkeypatch, 200, {"user": me})   # EduTest javobi shu shaklda
    r = c.post("/api/auth/edutest", json={"token": "x" * 20})
    assert r.status_code == 200, r.text
    u = r.json()["user"]
    assert u["role"] == "student" and u["paid"] is False and u["edutest"] and u["free_units"] == 3
    # Ota-ona toʻladi → keyingi kirishda ochiq, hisob oʻsha-oʻsha
    me["entitlements"]["grammar"] = {"active": True, "until": "2099-01-01 00:00:00"}
    r2 = c.post("/api/auth/edutest", json={"token": "x" * 20}).json()
    assert r2["user"]["paid"] is True and r2["user"]["id"] == u["id"]
    # Natija yuborish ishlaydi
    tok = r2["token"]
    s = c.post("/api/progress/sync", headers={"Authorization": f"Bearer {tok}"}, json={"attempts": [
        {"client_id": "sso-attempt-1", "unit": "1-5", "score": 80, "stars": 2, "correct": 8, "total": 10,
         "seconds": 60, "mistakes": [], "at": "2026-12-10T10:00:00Z"}]})
    assert s.status_code == 200 and s.json()["progress"]["1-5"]["best"] == 80


def test_parent_sso_links_children(c, monkeypatch):
    base = uuid.uuid4().int % 10**7
    kids = [{"student_id": base + 1, "full_name": "Bola Bir"}, {"student_id": base + 2, "full_name": "Bola Ikki"}]
    me = {"id": base + 100, "role": "parent", "full_name": "Ota Ona", "children": kids,
          "entitlements": {"grammar": {"active": True, "until": "2099-01-01 00:00:00"}}}
    fake(monkeypatch, 200, me)
    r = c.post("/api/auth/edutest", json={"token": "y" * 20}).json()
    h = {"Authorization": f"Bearer {r['token']}"}
    names = sorted(k["name"] for k in c.get("/api/parent/children", headers=h).json())
    assert names == ["Bola Bir", "Bola Ikki"]
    # EduTest'da bitta farzand olib tashlandi → bu yerda ham koʻrinmaydi
    me["children"] = kids[:1]
    c.post("/api/auth/edutest", json={"token": "y" * 20})
    assert [k["name"] for k in c.get("/api/parent/children", headers=h).json()] == ["Bola Bir"]
    # Farzand oʻzi kirganda — ota-ona toʻlagani uchun ochiq va oʻsha hisob
    fake(monkeypatch, 200, {"id": 5, "role": "student", "full_name": "Bola Bir",
                            "student": {"student_id": base + 1}, "entitlements": {}})
    kid = c.post("/api/auth/edutest", json={"token": "z" * 20}).json()["user"]
    assert kid["name"] == "Bola Bir"


def test_bad_token_and_roles(c, monkeypatch):
    fake(monkeypatch, 401, {})
    assert c.post("/api/auth/edutest", json={"token": "q" * 20}).status_code == 401
    fake(monkeypatch, 200, {"id": 9, "role": "hacker"})
    assert c.post("/api/auth/edutest", json={"token": "q" * 20}).status_code == 403

    def boom(*a, **k):
        raise httpx.ConnectError("down")
    monkeypatch.setattr(edutest.httpx, "get", boom)
    assert c.post("/api/auth/edutest", json={"token": "q" * 20}).status_code == 502


def test_self_register_can_be_closed(c, monkeypatch):
    monkeypatch.setattr(settings, "allow_self_register", False)
    r = c.post("/api/auth/register/parent", json={"full_name": "X Y", "login": "closed.p", "password": "secret12"})
    assert r.status_code == 403


def test_admin_stats(c):
    tok = c.post("/api/auth/login", json={"login": "admin", "secret": "admin-pass-1"}).json()["token"]
    d = c.get("/api/admin/overview", headers={"Authorization": f"Bearer {tok}"}).json()
    for k in ("daily", "by_book", "hardest", "minutes", "paid_students", "via_edutest", "recent"):
        assert k in d
    assert d["via_edutest"] >= 1


def test_teacher_sso_builds_class(c, monkeypatch):
    base = uuid.uuid4().int % 10**7 + 10**7
    studs = [{"student_id": base + 1, "full_name": "Aziz Bir"}, {"student_id": base + 2, "full_name": "Zarina Ikki"}]
    me = {"id": base + 500, "role": "teacher", "full_name": "Ustoz Opa", "students": studs, "entitlements": {}}
    fake(monkeypatch, 200, {"user": me})
    r = c.post("/api/auth/edutest", json={"token": "t" * 20}).json()
    # Ustoz obunasiz barcha mavzularni OCHMAYDI (EduTest'da har kim ustoz boʻlib roʻyxatdan oʻta oladi)
    assert r["user"]["role"] == "teacher" and r["user"]["paid"] is False
    h = {"Authorization": f"Bearer {r['token']}"}
    classes = c.get("/api/teacher/classes", headers=h).json()
    assert len(classes) == 1 and classes[0]["join_code"].startswith("ET") and classes[0]["students"] == 2
    # Ota-ona bitta bolani ustozdan uzdi → keyingi kirishda sinfda bitta qoladi, sinf takrorlanmaydi
    me["students"] = studs[1:]
    c.post("/api/auth/edutest", json={"token": "t" * 20})
    classes = c.get("/api/teacher/classes", headers=h).json()
    assert len(classes) == 1 and classes[0]["students"] == 1
    d = c.get(f"/api/teacher/classes/{classes[0]['id']}", headers=h).json()
    assert [s["name"] for s in d["students"]] == ["Zarina Ikki"]
    # EduTest'dagi "O'quvchilarim" oynasi natijani o'z o'quvchisiga shu raqam orqali bog'laydi
    assert d["students"][0]["edutest_id"] == base + 2
