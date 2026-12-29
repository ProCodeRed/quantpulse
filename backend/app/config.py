import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()


class Settings:
    PROJECT_NAME: str = "QuantPulse AI API"
    VERSION: str = "1.0.0"
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./quantpulse.db")
    SECRET_KEY: str = os.getenv("SECRET_KEY") or secrets.token_urlsafe(32)
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "1440"))
    CORS_ORIGINS: list[str] = [
        origin.strip().rstrip("/")
        for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
        ).split(",")
        if origin.strip()
    ]
    MODEL_ARTIFACTS_DIR: str = os.getenv("MODEL_ARTIFACTS_DIR", "./model_artifacts")
    # Optional: enable auto-retraining whenever new CSV/live data is ingested
    AUTO_RETRAIN_ON_INGEST: bool = os.getenv("AUTO_RETRAIN_ON_INGEST", "true").lower() in (
        "1",
        "true",
        "yes",
    )

    # Low-latency market quote providers (optional — falls back to Yahoo Finance automatically)
    FINNHUB_API_KEY: str = os.getenv("FINNHUB_API_KEY", "").strip()
    TWELVEDATA_API_KEY: str = os.getenv("TWELVEDATA_API_KEY", "").strip()
    QUOTE_CACHE_TTL_SECONDS: float = float(os.getenv("QUOTE_CACHE_TTL_SECONDS", "5"))


settings = Settings()
Path(settings.MODEL_ARTIFACTS_DIR).mkdir(parents=True, exist_ok=True)
