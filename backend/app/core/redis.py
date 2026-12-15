from redis.asyncio import Redis, from_url

from app.core.settings import settings

_redis: Redis | None = None


def get_redis() -> Redis:
    global _redis
    if _redis is None:
        _redis = from_url(
            settings.redis_url,
            encoding="utf-8",
            decode_responses=True,
            socket_timeout=1.5,
            socket_connect_timeout=1.5,
            health_check_interval=30,
        )
    return _redis


def cache_key(*parts: str) -> str:
    clean_parts = [part.replace(":", "_") for part in parts]
    return ":".join((settings.redis_key_prefix, *clean_parts))


async def ping_redis() -> bool:
    try:
        return bool(await get_redis().ping())
    except Exception:
        return False


async def close_redis() -> None:
    global _redis
    if _redis is not None:
        await _redis.aclose()
        _redis = None
