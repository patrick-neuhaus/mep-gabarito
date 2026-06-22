from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://gabarito:gabarito@localhost:5432/gabarito"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
