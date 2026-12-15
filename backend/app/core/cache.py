import asyncio
import json
import random
from collections.abc import Awaitable, Callable

from redis.exceptions import RedisError

from app.core.redis import cache_key, get_redis


async def get_or_load_public_json[T](
    namespace: str,
    identity: tuple[str, ...],
    loader: Callable[[], Awaitable[T]],
    *,
    ttl_seconds: int,
) -> T:
    """Cache only explicitly public data; database remains authoritative.

    Redis failures degrade to a database load. Authentication, limits, and
    any private object must never use this availability-first helper.
    """
    key = cache_key("public", namespace, *identity)
    lock_key = f"{key}:fill"
    redis = get_redis()
    try:
        cached = await redis.get(key)
        if cached is not None:
            try:
                return json.loads(cached)
            except (json.JSONDecodeError, TypeError):
                await redis.delete(key)
        locked = bool(await redis.set(lock_key, "1", ex=5, nx=True))
        if not locked:
            for delay in (0.04, 0.08, 0.12):
                await asyncio.sleep(delay)
                cached = await redis.get(key)
                if cached is not None:
                    try:
                        return json.loads(cached)
                    except (json.JSONDecodeError, TypeError):
                        await redis.delete(key)
                    break
    except RedisError:
        return await loader()

    try:
        value = await loader()
        try:
            await redis.set(
                key,
                json.dumps(value, ensure_ascii=False, separators=(",", ":")),
                ex=ttl_seconds + random.randint(0, max(1, ttl_seconds // 5)),
            )
        except RedisError:
            pass
        return value
    finally:
        if locked:
            try:
                await redis.delete(lock_key)
            except RedisError:
                pass


def public_cache_identity(stage: str | None, limit: int) -> tuple[str, ...]:
    return (stage or "all", str(limit))
