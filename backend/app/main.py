from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .database import Base, DATABASE_URL, SessionLocal, engine
from .ml_engine import get_active_model
from .routers import auth, data, models, portfolio, signals
from .seed import seed_quantpulse


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_quantpulse(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description=(
        "Self-trainable AI/ML Stock Entry & Exit Signal Predictor with CSV/live data ingestion, "
        "champion-challenger model registry, and backtesting. Educational showcase — not financial advice."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", tags=["System"])
def health_check():
    db = SessionLocal()
    try:
        active = get_active_model(db)
        return {
            "status": "ok",
            "service": settings.PROJECT_NAME,
            "version": settings.VERSION,
            "database": "sqlite" if DATABASE_URL.startswith("sqlite") else "postgresql",
            "active_model": active.version_tag if active else None,
        }
    finally:
        db.close()


app.include_router(auth.router)
app.include_router(signals.router)
app.include_router(portfolio.router)
app.include_router(data.router)
app.include_router(models.router)
