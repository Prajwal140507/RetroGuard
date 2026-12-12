"""Production Gunicorn WSGI configuration for RetroGuard (Linux / Render)."""

import multiprocessing
import os

bind = f"0.0.0.0:{os.getenv('PORT', '5000')}"
# Keep worker count conservative for 512 MB Render instances and Isolation Forest memory footprint
workers = int(os.getenv("WEB_CONCURRENCY", str(min(2, max(1, multiprocessing.cpu_count())))))
threads = int(os.getenv("GUNICORN_THREADS", "4"))
worker_class = "gthread"
timeout = int(os.getenv("GUNICORN_TIMEOUT", "60"))
graceful_timeout = 30
keepalive = 5

accesslog = "-"
errorlog = "-"
loglevel = os.getenv("LOG_LEVEL", "info")
