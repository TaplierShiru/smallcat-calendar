import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from sqlalchemy import text

from app.api import api_router
from app.api.deps import DbSession
from app.cleanup import main as cleanup_orphan_files
from app.config import settings
from app.metrics import MetricsMiddleware
from app.schemas import HealthResponse

logger = logging.getLogger(__name__)
_CLEANUP_INTERVAL_SECONDS = 24 * 60 * 60


async def _cleanup_orphan_files_periodically() -> None:
    while True:
        await asyncio.sleep(_CLEANUP_INTERVAL_SECONDS)
        try:
            await asyncio.to_thread(cleanup_orphan_files)
        except Exception:
            logger.exception("Scheduled orphaned-file cleanup failed")


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.storage_dir.mkdir(parents=True, exist_ok=True)
    cleanup_task = asyncio.create_task(_cleanup_orphan_files_periodically())
    try:
        yield
    finally:
        cleanup_task.cancel()
        try:
            await cleanup_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title=settings.app_name,
    version=settings.version,
    description="REST API for calendars, events, sticky notes, and attachments.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(MetricsMiddleware)

app.include_router(api_router)


@app.get("/metrics", include_in_schema=False)
def metrics() -> Response:
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)


@app.get("/", tags=["meta"])
def root() -> dict[str, str]:
    return {
        "message": f"{settings.app_name} is running",
        "docs": "/docs",
        "health": "/api/health",
    }


@app.get("/api/health", response_model=HealthResponse, tags=["meta"])
def health(db: DbSession) -> HealthResponse:
    """Liveness probe that also verifies the database connection."""
    db.execute(text("SELECT 1"))
    return HealthResponse(status="ok", service="calendar-backend", version=settings.version)
