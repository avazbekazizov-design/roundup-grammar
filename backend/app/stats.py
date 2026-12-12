"""Natijalarni hisoblash: mavzu boʻyicha eng yaxshi natija, oʻzlashtirish darajasi, faollik.

Oʻzlashtirish darajalari (mavzudagi eng yaxshi natija boʻyicha):
  90–100 — aʼlo, 75–89 — yaxshi, 70–74 — qoniqarli, 0–69 — oʻzlashtirilmagan.
Mavzu "oʻtilgan" hisoblanadi, agar eng yaxshi natija ≥ 70 boʻlsa (frontenddagi qoida bilan bir xil).
"""
import json
import os
from collections import defaultdict
from datetime import timedelta
from functools import lru_cache
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Assignment, Attempt, User, now

PASS = 70
# Har bir kitobdagi mavzular soni (frontend content/books.js bilan bir xil boʻlishi kerak).
UNIT_COUNTS = {1: 19, 2: 22, 3: 24, 4: 18, 5: 15, 6: 12}


def level(score: int | None) -> str:
    if score is None:
        return "none"
    return "excellent" if score >= 90 else "good" if score >= 75 else "fair" if score >= PASS else "weak"


CONTENT_DIR = Path(os.getenv("RU_CONTENT_DIR") or Path(__file__).resolve().parent / "content")


@lru_cache(maxsize=8)
def _units(book: int) -> list:
    f = CONTENT_DIR / f"book{book}.json"
    return json.loads(f.read_bytes()) if f.exists() else []


@lru_cache(maxsize=8)
def _exercises(book: int) -> list:
    """Har mavzu uchun: [(savollar soni, {savol matni, ...}), ...] (mashqlar tartibida)."""
    out = []
    for u in _units(book):
        out.append([(len(e["t"]), {str(t[1])[:200] for t in e["t"]}) for e in (u.get("ex") or [])])
    return out


def derive_ex(unit_key: str, total: int, correct: int, mistakes: list | None) -> tuple[dict[int, int], bool]:
    """Eski urinishdan (mavzu mashqlari hammasi birga ishlangan) mashqlar natijasini tiklash.

    Urinishda birinchi marta xato qilingan savollar matni saqlangan — har bir xato
    qaysi mashqniki ekani topiladi va mashq natijasi = (savollar − xatolar) / savollar.
    Qaytaradi: ({mashq: %}, taxminiymi). Taxminiy — mazmun keyin biroz tahrir qilingan
    (savollar soni yoki ayrim savol matni boshqacha). Xatolar roʻyxati toʻliq boʻlmasa
    (60 tadan kesilgan) yoki mazmun butunlay boshqa boʻlsa — ({}, False)."""
    try:
        b, i = unit_key.split("-")
        exs = _exercises(int(b))[int(i)]
    except (ValueError, IndexError):
        return {}, False
    mistakes = mistakes or []
    now_total = sum(n for n, _ in exs)
    if not exs or len(mistakes) != total - correct or abs(total - now_total) > max(3, now_total * 0.2):
        return {}, False
    wrong = [0] * len(exs)
    lost = 0
    for m in mistakes:
        k = next((k for k, (_, qs) in enumerate(exs) if m in qs), None)
        if k is None:
            lost += 1
        else:
            wrong[k] += 1
    if lost > max(1, len(mistakes) // 4):
        return {}, False
    return ({k: round(max(0, n - wrong[k]) * 100 / n) for k, (n, _) in enumerate(exs)},
            bool(lost) or total != now_total)


def _iso(d):
    return d.isoformat() if d else None


def _answer(t: list) -> str:
    if t[0] == "c":
        return str(t[2][t[3]])
    if t[0] == "w":
        return str(t[2] if isinstance(t[2], str) else t[2][0])
    return str(t[1])


def exercise_detail(db: Session, s: User, key: str, e: int) -> dict:
    """Bitta kitob mashqi: har bir savol — toʻgʻri yoki xato (oxirgi urinish boʻyicha) va urinishlar tarixi.

    Yangi urinishlarda (ex.w) bola bergan notoʻgʻri javob ham bor; eskilarida faqat qaysi
    savolda xato qilingani (xatolar matni) maʼlum. LookupError — bunday mashq yoʻq."""
    try:
        b, i = key.split("-")
        x = _units(int(b))[int(i)]["ex"][e]
    except (ValueError, IndexError, KeyError, TypeError):
        raise LookupError(key)
    tasks = x["t"]
    hist, pick = [], None
    for a in db.scalars(select(Attempt).where(Attempt.student_id == s.id, Attempt.unit_key == key)
                        .order_by(Attempt.done_at)):
        if a.ex and a.ex.get("i") == e:
            part = is_partial(a)
            hist.append({"at": _iso(a.done_at), "s": a.ex.get("s", 0), "approx": False,
                         "part": part, "n": a.ex["n"] if part else None})
            pick = a
        elif not (a.ex and "i" in a.ex):
            per, approx = derive_ex(key, a.total, a.correct, a.mistakes)
            if e in per:
                hist.append({"at": _iso(a.done_at), "s": per[e], "approx": approx, "part": False, "n": None})
                pick = a
    wrong: dict[int, str | None] = {}
    if pick is not None:
        if pick.ex and pick.ex.get("i") == e and pick.ex.get("w") is not None:
            wrong = {int(j): str(g) for j, g in pick.ex["w"] if 0 <= int(j) < len(tasks)}
        else:
            texts = set(pick.mistakes or [])
            wrong = {j: None for j, t in enumerate(tasks) if str(t[1])[:200] in texts}
    yetdi = pick.ex["n"] if pick is not None and is_partial(pick) else len(tasks)   # chala: shu savolgacha
    qs = [{"k": t[0], "q": str(t[1]), "a": _answer(t), "uz": str(t[2]) if t[0] == "o" else None,
           "ok": None if pick is None or j >= yetdi else j not in wrong, "given": wrong.get(j)}
          for j, t in enumerate(tasks)]
    return {"unit": key, "e": e, "p": x.get("p"), "n": x.get("n"), "uz": x.get("uz"), "en": x.get("en"),
            "attempts": hist[-10:], "questions": qs}


def is_partial(a) -> bool:
    return bool(a.ex) and a.ex.get("n") is not None and a.ex["n"] < (a.ex.get("t") or 0)


def best_by_unit(db: Session, student_ids: list[int]) -> dict[int, dict[str, dict]]:
    """{student_id: {unit_key: {best, stars, tries, last, seconds}}}"""
    out: dict[int, dict[str, dict]] = defaultdict(dict)
    if not student_ids:
        return out
    rows = db.execute(select(Attempt).where(Attempt.student_id.in_(student_ids))).scalars()
    for a in rows:
        u = out[a.student_id].setdefault(a.unit_key, {"best": 0, "stars": 0, "tries": 0, "last": None, "seconds": 0, "ex": {}})
        u["seconds"] += a.seconds or 0
        if not u["last"] or a.done_at > u["last"]:
            u["last"] = a.done_at
        if is_partial(a):
            # Chala mashq: natijaga taʼsir qilmaydi, faqat «qayergacha yetgani» koʻrinadi.
            e = u["ex"].setdefault(str(a.ex["i"]), {"best": 0, "tries": 0, "last": None})
            if not e.get("part_at") or a.done_at > e["part_at"]:
                e["part"], e["part_at"] = {"n": a.ex["n"], "t": a.ex.get("t"), "s": a.ex.get("s", 0)}, a.done_at
            continue
        u["best"] = max(u["best"], a.score)
        u["stars"] = max(u["stars"], a.stars)
        u["tries"] += 1
        approx = False
        if a.ex and "i" in a.ex:
            per = {a.ex["i"]: a.ex.get("s", 0)}
        elif "-r" not in a.unit_key:
            per, approx = derive_ex(a.unit_key, a.total, a.correct, a.mistakes)   # eski tartibdagi urinish
        else:
            per = {}
        for i, sc in per.items():
            e = u["ex"].setdefault(str(i), {"best": 0, "tries": 0, "last": None})
            if sc >= e["best"]:
                e["approx"] = approx   # eng yaxshi natija qaysi urinishdan — shuniki
            e["best"] = max(e["best"], sc)
            e["tries"] += 1
            if not e["last"] or a.done_at > e["last"]:
                e["last"] = a.done_at
    return out


def student_report(db: Session, s: User, book: int | None = None) -> dict:
    """Bitta oʻquvchining batafsil natijasi — oʻqituvchi va ota-ona bir xil koʻradi.

    units[k].ex — mashqlar boʻyicha: {"3": {best, tries, last}}; recent — soʻnggi mashqlar
    (book berilsa, shu kitobniki)."""
    units = best_by_unit(db, [s.id]).get(s.id, {})
    iso = lambda d: d.isoformat() if d else None
    return {**student_brief(s), **summary(units, UNIT_COUNTS),
            "units": {k: {"best": v["best"], "stars": v["stars"], "tries": v["tries"],
                          "minutes": round(v["seconds"] / 60), "last": iso(v["last"]),
                          "ex": {i: {"best": e["best"], "tries": e["tries"], "last": iso(e["last"]), "approx": e.get("approx", False),
                                     "part": e.get("part")}
                                 for i, e in v["ex"].items()}}
                      for k, v in units.items()},
            "activity": activity(db, s.id),
            "recent": recent_attempts(db, s.id, book=book if book in UNIT_COUNTS else None)}


def summary(units: dict[str, dict], unit_counts: dict[int, int] | None = None) -> dict:
    """Bitta oʻquvchining umumiy koʻrsatkichlari."""
    lessons = {k: v for k, v in units.items() if "-r" not in k}
    passed = [v for v in lessons.values() if v["best"] >= PASS]
    by_book: dict[int, dict] = {}
    for k, v in lessons.items():
        b = int(k.split("-")[0])
        s = by_book.setdefault(b, {"book": b, "started": 0, "passed": 0, "sum": 0})
        s["started"] += 1
        s["sum"] += v["best"]
        if v["best"] >= PASS:
            s["passed"] += 1
    books = []
    for b, s in sorted(by_book.items()):
        total = (unit_counts or {}).get(b)
        books.append({
            "book": b, "started": s["started"], "passed": s["passed"], "total": total,
            "avg": round(s["sum"] / s["started"]) if s["started"] else 0,
            # Kitobni oʻzlashtirish: barcha mavzular boʻyicha oʻrtacha (boshlanmagan = 0)
            "mastery": round(s["sum"] / total) if total else None,
        })
    last = max((v["last"] for v in units.values() if v["last"]), default=None)
    return {
        "passed": len(passed),
        "started": len(lessons),
        "avg": round(sum(v["best"] for v in lessons.values()) / len(lessons)) if lessons else 0,
        "stars": sum(v["stars"] for v in units.values()),
        "minutes": round(sum(v["seconds"] for v in units.values()) / 60),
        "last": last.isoformat() if last else None,
        "books": books,
        "weak": sorted([k for k, v in lessons.items() if v["best"] < 75], key=lambda k: units[k]["best"])[:8],
    }


def activity(db: Session, student_id: int, days: int = 14) -> list[dict]:
    """Soʻnggi kunlar boʻyicha: nechta mashq, necha daqiqa."""
    since = now() - timedelta(days=days)
    rows = db.execute(select(Attempt).where(Attempt.student_id == student_id, Attempt.done_at >= since)).scalars()
    per: dict[str, dict] = {}
    for a in rows:
        d = a.done_at.date().isoformat()
        x = per.setdefault(d, {"date": d, "sessions": 0, "minutes": 0})
        x["sessions"] += 1
        x["minutes"] += (a.seconds or 0) / 60
    for x in per.values():
        x["minutes"] = round(x["minutes"])
    return sorted(per.values(), key=lambda x: x["date"])


def recent_attempts(db: Session, student_id: int, limit: int = 30, book: int | None = None) -> list[dict]:
    """Soʻnggi mashqlar. book berilsa — faqat shu kitobniki (oʻqituvchiga bitta kitob muhim)."""
    q = select(Attempt).where(Attempt.student_id == student_id)
    if book:
        q = q.where(Attempt.unit_key.like(f"{book}-%"))
    rows = db.execute(q.order_by(Attempt.done_at.desc()).limit(limit)).scalars()
    return [{"unit": a.unit_key, "score": a.score, "stars": a.stars, "correct": a.correct, "total": a.total,
             "seconds": a.seconds, "mistakes": a.mistakes or [], "ex": a.ex, "at": a.done_at.isoformat()} for a in rows]


def assignment_status(asg: Assignment, units: dict[str, dict]) -> dict:
    done = [k for k in asg.units if units.get(k, {}).get("best", 0) >= asg.min_score]
    return {"done": len(done), "total": len(asg.units), "complete": len(done) == len(asg.units),
            "scores": {k: units.get(k, {}).get("best") for k in asg.units}}


def student_brief(u: User) -> dict:
    # edutest_id — EduTest'dagi o'quvchi raqami (ext_id "edutest:s:<id>"): EduTest'dagi
    # ustoz oynasi Round Up natijalarini o'z o'quvchisiga shu orqali bog'laydi.
    eid = u.ext_id.split(":")[-1] if u.ext_id and u.ext_id.startswith("edutest:s:") else None
    return {"id": u.id, "name": u.full_name, "login": u.login,
            "edutest_id": int(eid) if eid and eid.isdigit() else None,
            "last_seen": u.last_seen.isoformat() if u.last_seen else None}
