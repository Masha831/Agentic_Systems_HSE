"""Bind existing tests that call store directly to their original temporary DB."""
from fastapi.testclient import TestClient as Client


class TestClient(Client):
    __test__ = False

    def __init__(self, app):
        from backend.app import accounts
        super().__init__(app)
        with accounts.database() as db:
            self.cookies.set(accounts.COOKIE, accounts.session(db, None, "legacy"))
