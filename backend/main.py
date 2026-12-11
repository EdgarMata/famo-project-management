"""Functional API for local use and the private installation."""
import hashlib
import json
import os
import sqlite3
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, unquote

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from backend.private_auth import (
    LOGIN_COOKIE,
    LOGIN_SCHEMA,
    LOGIN_SECONDS,
    PASSWORD_MAX_BYTES,
    SESSION_COOKIE,
    SESSION_SECONDS,
    PrivateAuth,
    PrivateConfig,
    csrf_matches,
    new_token,
    valid_token,
)

ROOT = Path(__file__).resolve().parents[1]
COLLECTIONS = ("artigos", "lojas", "picagens", "envios")
MAX_FILE = 20 * 1024 * 1024
OWNER = {"id": "local-owner", "name": "Edgar", "email": ""}
LOOPBACK = {"127.0.0.1", "::1"}
SAFE_METHODS = {"GET", "HEAD"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS documents (
 collection TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
 updated_at TEXT NOT NULL, PRIMARY KEY(collection,id));
CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT OR IGNORE INTO metadata VALUES ('revision',0);
CREATE TABLE IF NOT EXISTS asset_metadata (
 id TEXT PRIMARY KEY,name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,
 available INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS profiles (user_id TEXT PRIMARY KEY,name TEXT NOT NULL);
"""

class ApiError(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message

def valid_id(value):
    return (isinstance(value, str) and 0 < len(value) <= 500
            and value not in {".", "..", "__proto__", "constructor", "prototype"}
            and not any(ord(c) < 32 or c in "/\\" for c in value))

def kind(data):
    if data.startswith(b"%PDF"): return "application/pdf"
    if data.startswith(b"\x89PNG"): return "image/png"
    if data.startswith(b"\xff\xd8"): return "image/jpeg"
    if data.startswith(b"GIF8"): return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP": return "image/webp"
    raise ApiError(415, "Apenas PDF e imagens são aceites.")

async def read_bytes(request, limit):
    output = bytearray()
    async for chunk in request.stream():
        output.extend(chunk)
        if len(output) > limit: raise ApiError(413, "Pedido demasiado grande.")
    return bytes(output)

async def read_json(request, limit=4*1024*1024):
    try: return json.loads(await read_bytes(request, limit))
    except (ValueError, UnicodeError): raise ApiError(400, "JSON inválido.")

def create_app(data_dir=None, *, private_config=None, vendor_dir=None):
    data = Path(data_dir or ROOT / "data")
    data.mkdir(parents=True, exist_ok=True)
    blobs = data / "assets"
    blobs.mkdir(exist_ok=True)
    db = data / "app.sqlite3"

    @contextmanager
    def connect():
        conn = sqlite3.connect(db, timeout=10)
        conn.row_factory = sqlite3.Row
        try:
            with conn:
                yield conn
        finally: conn.close()

    auth = PrivateAuth(private_config, connect) if private_config else None
    with connect() as conn:
        # Use the rollback journal in production, including when opening an old WAL database.
        journal = "DELETE" if auth else "WAL"
        actual_journal = conn.execute(f"PRAGMA journal_mode={journal}").fetchone()[0]
        if actual_journal.upper() != journal:
            raise RuntimeError("Não foi possível aplicar o modo de journal do SQLite.")
        conn.executescript(SCHEMA)
        if auth:
            conn.executescript(LOGIN_SCHEMA)
    app = FastAPI(title="Gestão de Projectos", docs_url=None, redoc_url=None, openapi_url=None)
    owner = {"id": "private-admin", "name": "Administrador", "email": ""} if auth else OWNER

    if vendor_dir:
        app.mount("/vendor", StaticFiles(directory=vendor_dir), name="vendor")

    @app.exception_handler(ApiError)
    async def on_error(request, exc):
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    def private_access(request, peer):
        path = request.scope["path"]
        if path == "/health":
            return None if peer in LOOPBACK else Response(status_code=404)
        if (
            peer != private_config.proxy_ip
            or request.headers.get("host", "").lower() != private_config.host
            or request.headers.get("x-forwarded-proto") != "https"
        ):
            return JSONResponse({"error": "Acesso reservado ao proxy HTTPS."}, status_code=403)
        if request.method not in SAFE_METHODS and (
            request.headers.get("origin") != private_config.origin
            or request.headers.get("sec-fetch-site") == "cross-site"
        ):
            return JSONResponse({"error": "Origem não autorizada."}, status_code=403)
        if path == "/login":
            return None

        token = request.cookies.get(SESSION_COOKIE)
        if not auth.active_session(token):
            if request.method in SAFE_METHODS and path in {"/", "/index.html"}:
                return RedirectResponse("/login", status_code=303)
            return JSONResponse({"error": "Inicie sessão."}, status_code=401)
        request.state.session_token = token
        if request.method not in SAFE_METHODS and not csrf_matches(
            auth.csrf_token(token), request.headers.get("x-csrf-token")
        ):
            return JSONResponse({"error": "Validação do pedido falhou."}, status_code=403)
        return None

    @app.middleware("http")
    async def access(request, call_next):
        peer = request.client.host if request.client else None
        denied = None
        if auth:
            denied = await run_in_threadpool(private_access, request, peer)
        elif peer not in LOOPBACK:
            denied = JSONResponse({"error": "Apenas acesso local."}, status_code=403)
        elif request.method not in SAFE_METHODS:
            origin = request.headers.get("origin")
            if origin and origin != str(request.base_url).rstrip("/"):
                denied = JSONResponse({"error": "Origem não autorizada."}, status_code=403)
            elif request.headers.get("sec-fetch-site") == "cross-site":
                denied = JSONResponse({"error": "Pedido não autorizado."}, status_code=403)
        response = denied if denied is not None else await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Cache-Control"] = "no-store"
        if auth:
            response.headers["Referrer-Policy"] = "same-origin"
        return response

    allowed_hosts = ["localhost", "127.0.0.1"]
    if auth:
        allowed_hosts.append(private_config.host)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)

    @app.get("/health")
    def health():
        try:
            with connect() as conn:
                if conn.execute("SELECT value FROM metadata WHERE key = 'revision'").fetchone() is None:
                    return Response(status_code=503)
        except sqlite3.Error:
            return Response(status_code=503)
        return Response(status_code=204)

    if auth:
        login_template = (ROOT / "web/login.html").read_text(encoding="utf-8")

        def login_page(request, error="", status=200):
            token = request.cookies.get(LOGIN_COOKIE)
            if not valid_token(token):
                token = new_token()
            page = login_template.replace("{{csrf}}", token).replace("{{message}}", error)
            response = HTMLResponse(page, status_code=status)
            response.headers["Content-Security-Policy"] = (
                "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; "
                "frame-ancestors 'none'; base-uri 'none'"
            )
            response.set_cookie(LOGIN_COOKIE, token, max_age=LOGIN_SECONDS,
                                secure=True, httponly=True, samesite="strict")
            return response

        @app.get("/login")
        def login_form(request: Request):
            if auth.active_session(request.cookies.get(SESSION_COOKIE)):
                return RedirectResponse("/", status_code=303)
            return login_page(request)

        @app.post("/login")
        async def submit_login(request: Request):
            if request.headers.get("content-type", "").split(";", 1)[0] != "application/x-www-form-urlencoded":
                raise ApiError(415, "Formato de autenticação inválido.")
            try:
                form = parse_qs((await read_bytes(request, 4096)).decode(),
                                strict_parsing=True, errors="strict", max_num_fields=3)
                username, = form["username"]
                password, = form["password"]
                submitted, = form["csrf"]
            except (KeyError, ValueError):
                return login_page(request, "Preencha os campos de autenticação.", 400)
            csrf = request.cookies.get(LOGIN_COOKIE)
            if not valid_token(csrf) or not csrf_matches(csrf, submitted):
                return login_page(request, "Validação do pedido falhou. Tente novamente.", 403)
            if len(username) > 64 or len(password.encode()) > PASSWORD_MAX_BYTES:
                return login_page(request, "Dados de autenticação inválidos.", 400)
            session, wait = await run_in_threadpool(
                auth.login, username, password, request.cookies.get(SESSION_COOKIE)
            )
            if wait:
                response = login_page(request, "Demasiadas tentativas. Tente mais tarde.", 429)
                response.headers["Retry-After"] = str(wait)
                return response
            if not session:
                return login_page(request, "Utilizador ou palavra-passe inválidos.", 401)
            response = RedirectResponse("/", status_code=303)
            response.set_cookie(SESSION_COOKIE, session, max_age=SESSION_SECONDS,
                                secure=True, httponly=True, samesite="strict")
            response.delete_cookie(LOGIN_COOKIE, secure=True, httponly=True, samesite="strict")
            return response

        @app.post("/api/logout")
        def logout(request: Request):
            auth.revoke(request.state.session_token)
            response = Response(status_code=204)
            response.delete_cookie(SESSION_COOKIE, secure=True, httponly=True, samesite="strict")
            return response

    def blob_path(asset_id):
        if not valid_id(asset_id): raise ApiError(400,"Ficheiro inválido.")
        return blobs / hashlib.sha256(asset_id.encode()).hexdigest()

    def write_docs(records):
        if not isinstance(records,list) or not 1 <= len(records) <= 25:
            raise ApiError(400,"Importe entre 1 e 25 registos por lote.")
        rows = []
        now = datetime.now(timezone.utc).isoformat()
        for r in records:
            if not isinstance(r,dict) or r.get("collection") not in COLLECTIONS or not valid_id(r.get("id")) or not isinstance(r.get("data"),dict):
                raise ApiError(400,"Registo inválido.")
            try: body = json.dumps(r["data"],ensure_ascii=False,allow_nan=False)
            except ValueError: raise ApiError(400,"JSON inválido.")
            if len(body.encode()) > 2*1024*1024: raise ApiError(413,"Registo demasiado grande.")
            rows.append((r["collection"],r["id"],body,now))
        with connect() as conn:
            conn.executemany("INSERT INTO documents VALUES (?,?,?,?) ON CONFLICT(collection,id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at",rows)
            conn.execute("UPDATE metadata SET value=value+1 WHERE key='revision'")

    @app.get("/")
    @app.get("/index.html")
    def index(request: Request):
        html = (ROOT/"web/original.html").read_text(encoding="utf-8")
        runtime = '<script src="/sites-runtime.js"></script>\n<script>'
        policy = "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        if auth:
            csrf = auth.csrf_token(request.state.session_token)
            html = html.replace("</head>", f'<meta name="famo-csrf" content="{csrf}">\n</head>', 1)
        if vendor_dir:
            html = html.replace("</head>", '<meta name="famo-vendor" content="/vendor/">\n</head>', 1)
            if auth:
                nonce = new_token()
                runtime = runtime.removesuffix("<script>") + f'<script nonce="{nonce}">'
                policy += (
                    f"; default-src 'self'; script-src 'self' 'nonce-{nonce}' 'wasm-unsafe-eval'"
                    "; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com"
                    "; font-src 'self' https://fonts.gstatic.com"
                    "; img-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'self' blob:"
                    "; object-src 'none'"
                )
        response = HTMLResponse(html.replace("<script>", runtime, 1))
        if auth:
            response.headers["Content-Security-Policy"] = policy
        return response

    @app.get("/sites-runtime.js")
    def runtime(): return FileResponse(ROOT/"web/runtime.js",media_type="text/javascript")

    @app.get("/api/me")
    def me():
        with connect() as conn:
            conn.execute("INSERT INTO profiles VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name",(owner["id"],owner["name"]))
        return owner

    @app.post("/api/profiles")
    async def profiles(request:Request):
        ids = await read_json(request,64000)
        if not isinstance(ids,list) or len(ids)>100 or not all(isinstance(x,str) for x in ids):
            raise ApiError(400,"Utilizadores inválidos.")
        result = {i:{"name":"Utilizador anterior"} for i in ids}
        if ids:
            with connect() as conn:
                for row in conn.execute("SELECT user_id,name FROM profiles WHERE user_id IN ("+",".join("?" for _ in ids)+")",ids):
                    result[row["user_id"]]={"name":row["name"]}
        return result

    @app.get("/api/snapshot")
    def snapshot(request:Request):
        with connect() as conn:
            conn.execute("BEGIN")
            revision=conn.execute("SELECT value FROM metadata WHERE key='revision'").fetchone()[0]
            tag='"'+str(revision)+'"'
            if request.headers.get("if-none-match")==tag:
                return Response(status_code=304,headers={"ETag":tag})
            result={c:[] for c in COLLECTIONS}
            for row in conn.execute("SELECT collection,id,body FROM documents ORDER BY collection,id"):
                result[row["collection"]].append({"id":row["id"],"data":json.loads(row["body"])})
        return JSONResponse({"revision":revision,"collections":result},headers={"ETag":tag})

    @app.put("/api/docs/{collection}/{doc_id}")
    async def put_doc(collection:str,doc_id:str,request:Request):
        write_docs([{"collection":collection,"id":doc_id,"data":await read_json(request)}])
        return {"ok":True}

    @app.delete("/api/docs/{collection}/{doc_id}")
    def delete_doc(collection:str,doc_id:str):
        if collection not in COLLECTIONS or not valid_id(doc_id): raise ApiError(400,"Identificador inválido.")
        with connect() as conn:
            conn.execute("DELETE FROM documents WHERE collection=? AND id=?",(collection,doc_id))
            conn.execute("UPDATE metadata SET value=value+1 WHERE key='revision'")
        return {"ok":True}

    @app.post("/api/import/docs")
    async def import_docs(request:Request):
        items=await read_json(request,8*1024*1024)
        write_docs(items)
        return {"ok":True,"count":len(items)}

    @app.get("/api/assets")
    def list_assets():
        with connect() as conn:
            return [dict(row) for row in conn.execute("SELECT id,name,mime,size FROM asset_metadata WHERE available=1 ORDER BY id") if blob_path(row["id"]).is_file()]

    @app.put("/api/assets/{asset_id}")
    async def put_asset(asset_id:str,request:Request):
        path=blob_path(asset_id)
        raw=await read_bytes(request,MAX_FILE)
        mime=kind(raw)
        name=unquote(request.headers.get("x-file-name",asset_id))
        with tempfile.NamedTemporaryFile(dir=blobs,delete=False) as f:
            f.write(raw)
            tmp=Path(f.name)
        try:
            os.replace(tmp,path)
            with connect() as conn:
                conn.execute("INSERT INTO asset_metadata VALUES (?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET name=excluded.name,mime=excluded.mime,size=excluded.size,available=1",(asset_id,name,mime,len(raw)))
        finally: tmp.unlink(missing_ok=True)
        return {"id":asset_id,"sizeBytes":len(raw)}

    @app.get("/api/assets/{asset_id}")
    @app.get("/_blob/{asset_id}")
    def get_asset(asset_id:str):
        path=blob_path(asset_id)
        with connect() as conn:
            row=conn.execute("SELECT mime FROM asset_metadata WHERE id=? AND available=1",(asset_id,)).fetchone()
        if not row or not path.is_file(): raise ApiError(404,"Este ficheiro não foi incluído na cópia importada.")
        return FileResponse(path,media_type=row["mime"],headers={"Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; sandbox"})

    @app.delete("/api/assets/{asset_id}")
    def delete_asset(asset_id:str):
        path=blob_path(asset_id)
        path.unlink(missing_ok=True)
        with connect() as conn:
            conn.execute("DELETE FROM asset_metadata WHERE id=?",(asset_id,))
        return {"ok":True}

    return app

def app_from_environment():
    mode = os.environ.get("FAMO_MODE", "local")
    data_dir = os.environ.get("FAMO_DATA_DIR")
    vendor_dir = os.environ.get("FAMO_VENDOR_DIR")
    if mode == "local":
        return create_app(data_dir, vendor_dir=vendor_dir)
    if mode == "production" and data_dir and vendor_dir:
        return create_app(data_dir, private_config=PrivateConfig.from_environment(), vendor_dir=vendor_dir)
    raise RuntimeError("Configure FAMO_MODE e defina FAMO_DATA_DIR e FAMO_VENDOR_DIR para produção.")


app = app_from_environment()
