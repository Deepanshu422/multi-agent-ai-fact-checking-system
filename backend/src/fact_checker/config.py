from functools import lru_cache
from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    """
    Centralized, type-safe application configuration loaded from environment variables or .env.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # LLMs & Search Providers Keys
    groq_api_key : str | None = None
    gemini_api_key: str | None = None
    serper_api_key: str | None = None

    # Model routing
    
    research_model: str = "openai/gpt-oss-120b"

    judge_model: str = "gemini-3.8-flash"
    judge_fallback_model: str = "openai/gpt-oss-120b"

    cors_origins: str = "http://localhost:5173,http://localhost:3000"


    # Graph Execution & HITL Thresholds

    default_max_iterations: int = Field(default=2, ge=1, le=5)
    confidence_threshold: float = Field(default=0.95, ge=0.0, le=1.0)

    # Required Supabase Postgres URI
    database_url: str

    @model_validator(mode="after")
    def verify_at_least_one_llm_key(self) -> "Settings":
        if not self.groq_api_key and not self.gemini_api_key:
            raise ValueError(
                "Configuration error: Set at least one of GROQ_API_KEY or GEMINI_API_KEY in .env."
            )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
