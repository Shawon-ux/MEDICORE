import os
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import config
from .db import Base, SessionLocal, engine
from .routers import admin, auth, clinical, documents, workspaces


def _add_missing_columns():
    """Tiny forward-only migration so existing databases gain new columns (use Alembic for a real deployment)."""
    from sqlalchemy import inspect, text
    insp = inspect(engine)
    with engine.begin() as cx:
        for table in Base.metadata.sorted_tables:
            have = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name not in have:
                    ddl = col.type.compile(engine.dialect)
                    default = "''" if ddl.startswith("VARCHAR") and not col.nullable else ("0" if not col.nullable and ddl == "INTEGER" else None)
                    cx.execute(text(f'ALTER TABLE {table.name} ADD COLUMN {col.name} {ddl}' + (f" DEFAULT {default}" if default else "")))


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    _add_missing_columns()
    if os.environ.get("MEDICORE_SEED", "1") == "1":
        from .seed import seed
        db = SessionLocal()
        try:
            seed(db)
        finally:
            db.close()
    yield


app = FastAPI(title="MediCore API", version="1.0.0", lifespan=lifespan,
              description="AI-assisted medical intelligence & clinical decision-support (prototype). Not a medical device.")
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"], allow_headers=["*"],
                   expose_headers=["X-Request-ID", "X-MFA-Required"])


@app.middleware("http")
async def security_headers(request: Request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    resp = await call_next(request)
    resp.headers.setdefault("X-Request-ID", rid)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    resp.headers.setdefault("Cache-Control", "no-store") if request.url.path.startswith("/api") else None
    return resp


@app.exception_handler(StarletteHTTPException)
async def http_err(request: Request, exc: StarletteHTTPException):
    return JSONResponse({"detail": exc.detail}, status_code=exc.status_code, headers=getattr(exc, "headers", None))


@app.exception_handler(RequestValidationError)
async def validation_err(request: Request, exc: RequestValidationError):
    msgs = [f"{'.'.join(str(x) for x in e['loc'][1:])}: {e['msg']}" for e in exc.errors()][:4]
    return JSONResponse({"detail": "Invalid request. " + "; ".join(msgs)}, status_code=422)


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):  # never expose internals
    return JSONResponse({"detail": "An unexpected error occurred."}, status_code=500)


@app.get("/api/v1/health")
def health():
    return {"status": "ok"}


for r in (auth.router, workspaces.router, documents.router, clinical.router, admin.router):
    app.include_router(r, prefix="/api/v1")

# Serve the built frontend when present (single-process deployment).
DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = (DIST / path).resolve()
        if path and DIST in f.parents and f.is_file():
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
