"""Account boundaries use real cookies and isolated temporary SQLite storage."""
import secrets
import unittest

import test_voice  # temporary config before application imports
from fastapi.testclient import TestClient
from backend.app import accounts
from backend.app.main import app
from test_photo_analysis import image_bytes


class Accounts(unittest.TestCase):
    def guest(self):
        c = TestClient(app)
        c.get("/api/state").raise_for_status()
        return c

    def register(self, c, **params):
        body = {"name":"Вера", "login":secrets.token_hex(6), "password":secrets.token_hex(8)} | params
        c.post("/api/account/register", json=body).raise_for_status()
        return body

    def story(self, c):
        return c.post("/api/stories", json={"title":"Тест", "narrator":"Вера", "quick":True}).json()["id"]

    def family(self, c, action, **body):
        return c.post("/api/account/family/" + action, json=body)

    def test_private_state_media_and_session(self):
        a,b = self.guest(),self.guest()
        sid = self.story(a)
        image = a.post("/api/uploads",files={"file":("test.jpg", image_bytes())}).json()["src"]
        self.assertEqual(b.get(image).status_code,404)
        credentials = self.register(a)
        self.assertEqual(a.get(image).status_code,200)
        self.assertIn(sid, a.get("/api/state").text)
        self.assertNotIn(sid, b.get("/api/state").text)
        self.assertEqual(b.get(f"/api/stories/{sid}/question").status_code,404)
        self.assertEqual(b.patch(f"/api/stories/{sid}",json={"title":"нет"}).status_code,404)
        token = a.cookies.get(accounts.COOKIE)
        a.post("/api/account/logout").raise_for_status()
        a.cookies.set(accounts.COOKIE, token)
        self.assertEqual(a.get(image).status_code,401)
        self.assertEqual(b.post("/api/account/login",json=credentials | {"password":"wrong"}).status_code,401)
        b.post("/api/account/login",json=credentials).raise_for_status()
        self.assertEqual(b.get(image).content, image_bytes())

    def test_transfer_only_once(self):
        key = secrets.token_urlsafe()
        with accounts.database() as db:
            db.execute("INSERT INTO transfer VALUES (?)",(accounts.digest(key),))
        a,b = self.guest(),self.guest()
        self.register(a, transfer=key)
        self.assertEqual(b.post("/api/account/register", json={"login":"nova","name":"Вера",
            "password":"password1","transfer":key}).status_code,400)
        with accounts.database() as db:
            db.execute("DELETE FROM users WHERE personal='legacy'")

    def test_invitation_and_leaving(self):
        a,b,c = self.guest(),self.guest(),self.guest()
        self.assertEqual(self.family(c,"create",name="Тест").status_code,401)
        for client in (a,b,c):
            self.register(client)
        private = self.story(a)
        version = a.get("/api/state").json()["user"]["version"]
        first = self.family(a,"create",name="Орловы").json()["code"]
        self.assertEqual(a.get("/api/state",headers={"X-Pomnu-Book":version}).status_code,409)
        second = self.family(a,"invite").json()["code"]
        self.assertEqual(self.family(b,"join",code=first).status_code,400)
        self.family(b,"join",code=second).raise_for_status()
        self.assertEqual(self.family(c,"join",code=second).status_code,400)
        self.assertEqual(self.family(b,"invite").status_code,403)
        third = self.family(a,"invite").json()["code"]
        with accounts.database() as db:
            db.execute("UPDATE families SET expires=0 WHERE invitation=?", (accounts.digest(third.replace("-","")),))
        self.assertEqual(self.family(c,"join",code=third).status_code,400)
        shared = self.story(a)
        image = a.post("/api/uploads",files={"file":("test.jpg", image_bytes())}).json()["src"]
        self.assertIn(shared, b.get("/api/state").text)
        self.assertNotIn(private,b.get("/api/state").text)
        self.assertEqual(b.get(image).status_code,200)
        self.family(b,"leave").raise_for_status()
        self.assertNotIn(shared,b.get("/api/state").text)
        self.assertEqual(b.get(image).status_code,404)
        self.assertEqual(self.family(b,"shared").status_code,403)
        self.assertIn(shared,a.get("/api/state").text)
        self.family(a,"personal").raise_for_status()
        self.assertIn(private,a.get("/api/state").text)
        self.assertNotIn(shared,a.get("/api/state").text)
