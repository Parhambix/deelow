import logging
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.admin import router as admin_router
from app.auth.router import router as auth_router
from app.core.database import dispose_database, ping_database
from app.core.redis import close_redis, ping_redis
from app.core.settings import settings
from app.events.router import router as events_router
from app.social.router import router as social_router

logger = logging.getLogger("deelow.api")


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await close_redis()
    await dispose_database()


app = FastAPI(
    title="Deelow API",
    version="1.0.0",
    description="Versioned API for the Deelow event-based dating platform.",
    openapi_url="/api/openapi.json" if settings.app_env != "production" else None,
    docs_url="/docs" if settings.app_env != "production" else None,
    redoc_url=None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token", "Idempotency-Key", "X-Request-ID"],
    expose_headers=["X-Request-ID"],
)


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    request_id = str(uuid4())
    request.state.request_id = request_id
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("Unhandled request failure request_id=%s", request_id)
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "internal_error",
                    "message": "درخواست انجام نشد.",
                    "request_id": request_id,
                }
            },
            headers={"X-Request-ID": request_id},
        )
    response.headers["X-Request-ID"] = request_id
    return response


@app.get("/api/v1/health/live", tags=["health"])
async def live() -> dict[str, str]:
    return {"status": "alive"}


@app.get("/api/v1/health/ready", tags=["health"])
async def ready():
    database_ok = await ping_database()
    redis_ok = await ping_redis()
    status = "ready" if database_ok and redis_ok else "not_ready"
    return JSONResponse(
        status_code=200 if status == "ready" else 503,
        content={"status": status, "dependencies": {"database": database_ok, "redis": redis_ok}},
    )


@app.get("/api/v1/health", tags=["health"])
async def health():
    return await ready()


app.include_router(events_router, prefix="/api/v1")
app.include_router(admin_router, prefix="/api/v1")
app.include_router(auth_router, prefix="/api/v1")
app.include_router(social_router, prefix="/api/v1")
app.mount(
    "/media", StaticFiles(directory=settings.uploads_directory, check_dir=False), name="media"
)
