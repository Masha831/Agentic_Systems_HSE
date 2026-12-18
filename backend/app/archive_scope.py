"""Select storage before routing, including uploads, direct media and live audio."""
import secrets
from urllib.parse import urlsplit

from starlette.datastructures import MutableHeaders
from starlette.requests import HTTPConnection
from starlette.responses import JSONResponse, Response

from . import accounts, store


class ArchiveScope:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        if scope["type"] not in {"http", "websocket"} or not path.startswith(("/api/", "/media/")) or path == "/api/health":
            return await self.app(scope, receive, send)
        request = HTTPConnection(scope)
        socket = scope["type"] == "websocket"
        origin = request.headers.get("origin")
        if not socket and scope["method"] not in ("GET", "HEAD") and (
            request.headers.get("sec-fetch-site") == "cross-site" or
            (origin and urlsplit(origin).netloc != request.headers.get("host"))
        ):
            return await Response(status_code=403)(scope, receive, send)
        token = request.cookies.get(accounts.COOKIE, "")
        new_cookie = None
        with accounts.database() as db:
            ctx = accounts.find_session(db, token)
            if not ctx and path == "/api/state" and scope["method"] == "GET":
                token = accounts.session(db, None, secrets.token_hex(16))
                ctx = accounts.find_session(db, token)
                response = Response()
                accounts.set_session(response, token, request.url.scheme == "https")
                new_cookie = response.headers["set-cookie"]
        version = request.query_params.get("book") if socket else request.headers.get("x-pomnu-book")
        if not ctx or (version and ctx["version"] != version):
            if socket:
                return await send({"type":"websocket.close", "code":1008})
            return await JSONResponse({"detail":"Книга изменилась. Обновите страницу."},
                                      status_code=409 if ctx else 401)(scope, receive, send)
        request.state.account = ctx

        async def private_send(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["cache-control"] = "no-store"
                if new_cookie:
                    headers.append("set-cookie", new_cookie)
            await send(message)

        if path.startswith("/api/account/"):
            return await self.app(scope, receive, private_send)
        with store.archive(ctx["space"], seed=not ctx["login"]):
            await self.app(scope, receive, private_send)
