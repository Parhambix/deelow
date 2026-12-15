from celery import Celery

from app.core.settings import settings

celery_app = Celery(
    "deelow", broker=settings.redis_url, backend=settings.redis_url, include=["app.core.worker"]
)
celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    task_track_started=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
    task_default_queue="deelow:v1:default",
)


@celery_app.task(name="deelow.health.echo")
def health_echo() -> str:
    return "ok"
