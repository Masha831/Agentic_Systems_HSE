"""Accounts, server-side sessions and single-use invitations to a shared book."""
import hashlib
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from threading import BoundedSemaphore

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from . import config

router = APIRouter(prefix="/api/account")
COOKIE = "pomnu_session"
DB = config.DB_PATH.with_name(config.DB_PATH.name + ".accounts")
BOOKS = DB.with_name(DB.name + ".books")
TTL = 30 * 86400
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


@contextmanager
def database():
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


with database() as db:
    db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            login TEXT PRIMARY KEY, name TEXT NOT NULL, salt BLOB, password BLOB,
            personal TEXT UNIQUE NOT NULL, family TEXT);
        CREATE TABLE IF NOT EXISTS families (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL,
            invitation TEXT UNIQUE, expires INTEGER);
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY, login TEXT, personal TEXT NOT NULL,
            shared INTEGER NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS transfer (digest TEXT PRIMARY KEY);
    """)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


_hash_slots = BoundedSemaphore(3)


def password_hash(password, salt):
    with _hash_slots:
        return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=64*1024*1024)


def session(db, login, personal, shared=False):
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO sessions VALUES(?,?,?,?,?)",
               (digest(token), login, personal, shared, int(time.time()) + TTL))
    return token


def find_session(db, token):
    row = db.execute("""SELECT s.*, u.name, u.family, f.name AS family_name, f.owner
        FROM sessions s LEFT JOIN users u ON u.login=s.login
        LEFT JOIN families f ON u.family=f.id WHERE token=? AND s.expires>?""",
        (digest(token), time.time())).fetchone()
    if not row:
        return None
    ctx = dict(row)
    ctx["space"] = row["family"] if row["shared"] and row["family"] else row["personal"]
    ctx["version"] = digest(row["token"] + ctx["space"])[:24]
    return ctx


def profile(ctx):
    name = ctx["name"] or "Гость"
    family = None
    if ctx["family"]:
        with database() as db:
            members = db.execute("SELECT name FROM users WHERE family=? ORDER BY rowid", (ctx["family"],))
            family = dict(name=ctx["family_name"], owner=ctx["login"] == ctx["owner"],
                          members=[r["name"] for r in members], active=ctx["space"] == ctx["family"])
    with database() as db:
        transfer = not ctx["login"] and bool(db.execute("SELECT 1 FROM transfer").fetchone())
    return dict(fullName=name, initials="".join(w[0] for w in name.split()[:2]).upper(),
                login=ctx["login"], family=family, version=ctx["version"], transfer=transfer,
                drafts="" if ctx["space"] == "legacy" else digest(ctx["personal"] + ":" + ctx["space"])[:24])


def require(condition, msg, status=400):
    if not condition:
        raise HTTPException(status, msg)


def set_session(response, token, secure):
    response.set_cookie(COOKIE, token, max_age=TTL, httponly=True, samesite="lax", secure=secure)


def replace_session(db, request, response, login, personal, shared=False):
    old = request.state.account
    db.execute("DELETE FROM sessions WHERE token=? OR expires<=?", (old["token"], time.time()))
    token = session(db, login, personal, shared)
    set_session(response, token, request.url.scheme == "https")


class Credentials(BaseModel):
    login: str = Field(max_length=48)
    password: str = Field(max_length=128)


class Registration(Credentials):
    name: str = Field(max_length=60)
    transfer: str = Field("", max_length=80)


@router.post("/register")
def register(body: Registration, request: Request, response: Response):
    ctx = request.state.account
    require(not ctx["login"], "Сначала выйдите из аккаунта.")
    login, name = body.login.strip().casefold(), body.name.strip()
    require(name, "Укажите имя.")
    require(re.fullmatch(r"[а-яёa-z0-9_.-]{3,32}", login), "Логин — от 3 до 32 букв, цифр или символов . _ -")
    require(len(body.password.strip()) >= 8, "Придумайте пароль минимум из 8 символов.")
    salt = secrets.token_bytes(16)
    hashed = password_hash(body.password, salt)
    personal = ctx["personal"]
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        require(db.execute("SELECT 1 FROM sessions WHERE token=?", (ctx["token"],)).fetchone(),
                "Обновите страницу и попробуйте ещё раз.", 409)
        if body.transfer:
            require(db.execute("DELETE FROM transfer WHERE digest=?", (digest(body.transfer.strip()),)).rowcount,
                    "Код переноса неверен или уже использован.")
            personal = "legacy"
        try:
            db.execute("INSERT INTO users VALUES(?,?,?,?,?,NULL)", (login, name, salt, hashed, personal))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Логин уже занят. Выберите другой.")
        replace_session(db, request, response, login, personal)
    return {"ok": True}


@router.post("/login")
def login(body: Credentials, request: Request, response: Response):
    with database() as db:
        row = db.execute("SELECT * FROM users WHERE login=?", (body.login.strip().casefold(),)).fetchone()
        hashed = password_hash(body.password, row["salt"] if row else bytes(16))
        require(row and secrets.compare_digest(row["password"], hashed), "Проверьте логин и пароль.", 401)
        replace_session(db, request, response, row["login"], row["personal"])
    return {"ok": True}


@router.post("/logout")
def logout(request: Request, response: Response):
    with database() as db:
        db.execute("DELETE FROM sessions WHERE token=?", (request.state.account["token"],))
    response.delete_cookie(COOKIE)
    return {"ok": True}


class FamilyRequest(BaseModel):
    name: str = Field("", max_length=60)
    code: str = Field("", max_length=32)


def invite(db, family):
    code = "".join(secrets.choice(ALPHABET) for _ in range(10))
    db.execute("UPDATE families SET invitation=?,expires=? WHERE id=?",
               (digest(code), int(time.time()) + 86400, family))
    return {"code": code[:5] + "-" + code[5:]}


@router.post("/family/{action}")
def family(action: str, body: FamilyRequest, request: Request, response: Response):
    ctx = request.state.account
    require(ctx["login"], "Сначала войдите в аккаунт.", 401)
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        current = find_session(db, request.cookies.get(COOKIE, ""))
        require(current and current["version"] == ctx["version"], "Обновите страницу.", 409)
        fid, user = current["family"], current["login"]
        result = {"ok": True}
        if action in ("create", "join"):
            require(not fid, "Вы уже в семье.", 409)
            if action == "create":
                require(body.name.strip(), "Напишите название семьи.")
                fid = secrets.token_hex(16)
                db.execute("INSERT INTO families(id,name,owner) VALUES (?,?,?)", (fid, body.name.strip(), user))
                result = invite(db, fid)
            else:
                code = re.sub(r"[-\s]", "", body.code).upper()
                row = db.execute("SELECT id FROM families WHERE invitation=? AND expires>?",
                                 (digest(code), time.time())).fetchone()
                require(row, "Код неверен, истёк или уже использован. Попросите новый.")
                fid = row["id"]
                db.execute("UPDATE families SET invitation=NULL WHERE id=?", (fid,))
            db.execute("UPDATE users SET family=? WHERE login=?", (fid, user))
        elif action == "invite":
            require(fid and current["owner"] == user, "Код создаёт владелец семьи.", 403)
            return invite(db, fid)
        elif action == "leave":
            require(fid and current["owner"] != user, "Владелец остаётся в семье.", 403)
            db.execute("UPDATE users SET family=NULL WHERE login=?", (user,))
            db.execute("UPDATE sessions SET shared=0 WHERE login=?", (user,))
        else:
            require(action == "personal" or (fid and action == "shared"), "Книга недоступна.", 403)
        replace_session(db, request, response, user, current["personal"], action in ("shared","create","join"))
        return result


if __name__ == "__main__":
    # Run locally once to link pre-account data. Never sent via the public API.
    with database() as db:
        if db.execute("SELECT 1 FROM users WHERE personal='legacy'").fetchone():
            raise SystemExit("Архив уже привязан.")
        key = secrets.token_urlsafe(20)
        db.execute("DELETE FROM transfer")
        db.execute("INSERT INTO transfer VALUES (?)", (digest(key),))
        print(key)
