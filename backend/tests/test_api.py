"""Asosiy oqimlar va rollar boʻyicha ruxsatlarni tekshiradi."""
import os
import uuid


import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.security import _fails  # noqa: E402


@pytest.fixture()
def c():
    Base.metadata.drop_all(engine)
    _fails.clear()
    with TestClient(app) as client:
        yield client
    Base.metadata.drop_all(engine)


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


def teacher(c, login="ustoz1"):
    r = c.post("/api/auth/register/teacher", json={"full_name": "Malika Opa", "login": login, "password": "secret12"})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def attempt(unit, score, stars=1):
    return {"client_id": uuid.uuid4().hex, "unit": unit, "score": score, "stars": stars, "correct": 8, "total": 10,
            "seconds": 120, "mistakes": ["She ___ happy."]}


def test_full_flow(c):
    t = teacher(c)
    cls = c.post("/api/teacher/classes", json={"name": "3-A", "book": 1}, headers=H(t)).json()
    # oʻqituvchi oʻquvchi qoʻshadi
    made = c.post(f"/api/teacher/classes/{cls['id']}/students", json={"names": ["Ali Karimov", "Ali Karimov"]}, headers=H(t)).json()["created"]
    assert made[0]["login"] == "ali.k" and made[1]["login"] == "ali.k2" and len(made[0]["pin"]) == 4
    # oʻquvchi kiradi va natija yuboradi (bir xil client_id ikki marta — bitta yoziladi)
    s = c.post("/api/auth/login", json={"login": "ali.k", "secret": made[0]["pin"]}).json()["token"]
    a = attempt("1-0", 94, 3)
    r = c.post("/api/progress/sync", json={"attempts": [a, a, attempt("1-1", 50, 0)]}, headers=H(s)).json()
    assert r["accepted"] == 2 and r["progress"]["1-0"] == {"stars": 3, "best": 94}
    # oʻquvchi oʻzi roʻyxatdan oʻtadi (sinf kodi bilan)
    r = c.post("/api/auth/register/student", json={"full_name": "Vali", "login": "vali01", "pin": "1234", "class_code": cls["join_code"].lower()})
    assert r.status_code == 200 and r.json()["user"]["classes"][0]["name"] == "3-A"
    # vazifa
    asg = c.post(f"/api/teacher/classes/{cls['id']}/assignments", json={"title": "1-hafta", "units": ["1-0", "1-1"]}, headers=H(t))
    assert asg.status_code == 200
    d = c.get(f"/api/teacher/classes/{cls['id']}", headers=H(t)).json()
    ali = next(x for x in d["students"] if x["login"] == "ali.k")
    assert ali["passed"] == 1 and ali["units"]["1-0"] == 94 and "1-1" in ali["weak"]
    st = d["assignments"][0]["status"][str(ali["id"])]
    assert st["done"] == 1 and st["total"] == 2
    # ota-ona farzandini ulaydi
    p = c.post("/api/auth/register/parent", json={"full_name": "Ota", "login": "ota1", "password": "secret12"}).json()["token"]
    assert c.post("/api/parent/children", json={"parent_code": made[0]["parent_code"]}, headers=H(p)).status_code == 200
    kids = c.get("/api/parent/children", headers=H(p)).json()
    assert kids[0]["passed"] == 1 and kids[0]["books"][0]["total"] == 19 and kids[0]["assignments"][0]["done"] == 1
    # oʻquvchining batafsil sahifasi
    det = c.get(f"/api/teacher/students/{ali['id']}", headers=H(t)).json()
    assert det["recent"][0]["mistakes"] == ["She ___ happy."] and det["activity"][0]["sessions"] == 2
    # Mashqlar bittadan: har urinishda mashq natijasi (ex) va mavzu boʻyicha yigʻma natija
    e1 = dict(attempt("1-2", 30), ex={"i": 0, "s": 90, "c": 9, "t": 10})
    e2 = dict(attempt("1-2", 55), ex={"i": 1, "s": 60, "c": 6, "t": 10})
    e3 = dict(attempt("1-2", 60), ex={"i": 1, "s": 80, "c": 8, "t": 10})
    r = c.post("/api/progress/sync", json={"attempts": [e1, e2, e3]}, headers=H(s)).json()
    assert r["progress"]["1-2"] == {"stars": 1, "best": 60, "ex": {"0": 90, "1": 80}}
    det = c.get(f"/api/teacher/students/{ali['id']}?book=1", headers=H(t)).json()
    assert det["units"]["1-2"]["ex"]["1"]["best"] == 80 and det["units"]["1-2"]["ex"]["1"]["tries"] == 2
    assert det["recent"][0]["ex"]["i"] in (0, 1)
    # ota-ona oʻqituvchi koʻradigan bilan bir xil batafsil natijani koʻradi; begona bolani — yoʻq
    pd = c.get(f"/api/parent/children/{ali['id']}?book=1", headers=H(p)).json()
    assert pd["units"] == det["units"] and pd["recent"] == det["recent"]
    vali = next(x for x in d["students"] if x["login"] == "vali01")
    assert c.get(f"/api/parent/children/{vali['id']}", headers=H(p)).status_code == 404
    assert c.post("/api/progress/sync", json={"attempts": [dict(attempt("1-2", 50), ex={"i": 0, "s": 101, "c": 1, "t": 1})]},
                  headers=H(s)).status_code == 422


def test_permissions(c):
    t1, t2 = teacher(c, "ustoz1"), teacher(c, "ustoz2")
    cls = c.post("/api/teacher/classes", json={"name": "A", "book": 2}, headers=H(t1)).json()
    stu = c.post(f"/api/teacher/classes/{cls['id']}/students", json={"names": ["Bobur"]}, headers=H(t1)).json()["created"][0]
    # boshqa oʻqituvchi koʻra olmaydi
    assert c.get(f"/api/teacher/classes/{cls['id']}", headers=H(t2)).status_code == 404
    assert c.get(f"/api/teacher/students/{stu['id']}", headers=H(t2)).status_code == 404
    assert c.post(f"/api/teacher/students/{stu['id']}/reset-pin", headers=H(t2)).status_code == 404
    # oʻquvchi oʻqituvchi/admin boʻlimiga kira olmaydi
    s = c.post("/api/auth/login", json={"login": stu["login"], "secret": stu["pin"]}).json()["token"]
    assert c.get("/api/teacher/classes", headers=H(s)).status_code == 403
    assert c.get("/api/admin/overview", headers=H(s)).status_code == 403
    # ota-ona ulanmagan bolani koʻrmaydi
    p = c.post("/api/auth/register/parent", json={"full_name": "Ona", "login": "ona1", "password": "secret12"}).json()["token"]
    assert c.get("/api/parent/children", headers=H(p)).json() == []
    # tokensiz
    assert c.get("/api/me").status_code == 401
    # admin
    adm = c.post("/api/auth/login", json={"login": "admin", "secret": "admin-pass-1"}).json()["token"]
    ov = c.get("/api/admin/overview", headers=H(adm)).json()
    assert ov["counts"]["teacher"] == 2 and len(ov["teachers"]) == 2


def test_validation_and_lockout(c):
    t = teacher(c)
    assert c.post("/api/auth/register/teacher", json={"full_name": "X Y", "login": "ustoz1", "password": "secret12"}).status_code == 409
    assert c.post("/api/auth/register/teacher", json={"full_name": "X Y", "login": "a!", "password": "secret12"}).status_code == 422
    cls = c.post("/api/teacher/classes", json={"name": "A", "book": 1}, headers=H(t)).json()
    stu = c.post(f"/api/teacher/classes/{cls['id']}/students", json={"names": ["Sardor"]}, headers=H(t)).json()["created"][0]
    s = c.post("/api/auth/login", json={"login": stu["login"], "secret": stu["pin"]}).json()["token"]
    # mavjud boʻlmagan mavzu va notoʻgʻri ball rad etiladi
    assert c.post("/api/progress/sync", json={"attempts": [attempt("1-19", 50)]}, headers=H(s)).status_code == 422
    assert c.post("/api/progress/sync", json={"attempts": [attempt("1-0", 101)]}, headers=H(s)).status_code == 422
    # Mashqlar bittadan ishlanadi, serverga mavzu boʻyicha yigʻma natija ketadi: 6-kitobda mavzuda 500 tagacha savol
    big = dict(attempt("6-1", 40), correct=200, total=502)
    assert c.post("/api/progress/sync", json={"attempts": [big]}, headers=H(s)).status_code == 200
    assert c.post("/api/teacher/classes/1/assignments", json={"title": "x", "units": ["7-0"]}, headers=H(t)).status_code == 422
    # 5 marta xato PIN → bloklanadi, toʻgʻri PIN ham vaqtincha oʻtmaydi
    for _ in range(5):
        assert c.post("/api/auth/login", json={"login": stu["login"], "secret": "0000" if stu["pin"] != "0000" else "1111"}).status_code == 401
    assert c.post("/api/auth/login", json={"login": stu["login"], "secret": stu["pin"]}).status_code == 429


def test_exercise_questions_for_teacher_and_parent(c):
    """Mashq ichida: qaysi savolga toʻgʻri, qaysisiga xato javob berilgan (bola javobi bilan)."""
    from app.stats import CONTENT_DIR
    if not (CONTENT_DIR / "book1.json").exists():
        pytest.skip("kitob mazmuni yoʻq")
    t = teacher(c, "ustoz7")
    cls = c.post("/api/teacher/classes", json={"name": "4-B", "book": 1}, headers=H(t)).json()
    made = c.post(f"/api/teacher/classes/{cls['id']}/students", json={"names": ["Lola Ali"]}, headers=H(t)).json()["created"]
    s = c.post("/api/auth/login", json={"login": made[0]["login"], "secret": made[0]["pin"]}).json()["token"]
    a1 = dict(attempt("1-0", 40), ex={"i": 0, "s": 75, "c": 9, "t": 12, "w": [[2, "a"], [4, "a"], [9, "an"]]})
    a2 = dict(attempt("1-0", 45), ex={"i": 0, "s": 92, "c": 11, "t": 12, "w": [[4, "a"]]})
    assert c.post("/api/progress/sync", json={"attempts": [a1, a2]}, headers=H(s)).status_code == 200
    sid = c.get(f"/api/teacher/classes/{cls['id']}", headers=H(t)).json()["students"][0]["id"]
    d = c.get(f"/api/teacher/students/{sid}/exercise?unit=1-0&e=0", headers=H(t)).json()
    assert (d["p"], d["n"]) == (3, 1) and [x["s"] for x in d["attempts"]] == [75, 92]
    q = d["questions"]
    assert len(q) == 12 and q[4]["ok"] is False and q[4]["given"] == "a" and q[4]["a"] == "an"
    assert q[2]["ok"] is True and q[2]["given"] is None          # oxirgi urinish boʻyicha
    assert c.get(f"/api/teacher/students/{sid}/exercise?unit=1-0&e=1", headers=H(t)).json()["questions"][0]["ok"] is None
    assert c.get(f"/api/teacher/students/{sid}/exercise?unit=1-0&e=40", headers=H(t)).status_code == 404
    p = c.post("/api/auth/register/parent", json={"full_name": "Ona", "login": "ona7", "password": "secret12"}).json()["token"]
    assert c.get(f"/api/parent/children/{sid}/exercise?unit=1-0&e=0", headers=H(p)).status_code == 404
    c.post("/api/parent/children", json={"parent_code": made[0]["parent_code"]}, headers=H(p))
    assert c.get(f"/api/parent/children/{sid}/exercise?unit=1-0&e=0", headers=H(p)).json() == d
    # chala qolgan mashq: natijaga taʼsir qilmaydi, lekin qayergacha yetgani va xatolari koʻrinadi
    pa = dict(attempt("1-0", 23), ex={"i": 1, "s": 50, "c": 2, "t": 6, "n": 4, "w": [[1, "an"], [3, "an"]]})
    r = c.post("/api/progress/sync", json={"attempts": [pa]}, headers=H(s)).json()
    assert r["progress"]["1-0"]["ex"] == {"0": 92}                 # chala mashq «bajarilgan» emas
    det = c.get(f"/api/teacher/students/{sid}?book=1", headers=H(t)).json()["units"]["1-0"]
    assert det["tries"] == 2 and det["ex"]["1"]["tries"] == 0 and det["ex"]["1"]["part"] == {"n": 4, "t": 6, "s": 50}
    d1 = c.get(f"/api/teacher/students/{sid}/exercise?unit=1-0&e=1", headers=H(t)).json()
    assert d1["attempts"][0]["part"] is True and d1["attempts"][0]["n"] == 4
    assert [q["ok"] for q in d1["questions"]] == [True, False, True, False, None, None]
    # bola javobi uzun boʻlsa — rad etiladi (navbat tiqilib qolmasin, ilova 80 belgigacha kesadi)
    bad = dict(attempt("1-0", 45), ex={"i": 0, "s": 92, "c": 11, "t": 12, "w": [[4, "x" * 121]]})
    assert c.post("/api/progress/sync", json={"attempts": [bad]}, headers=H(s)).status_code == 422
