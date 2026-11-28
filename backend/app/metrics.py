from __future__ import annotations

import re
import time
from collections.abc import Awaitable, Callable

from prometheus_client import Counter, Gauge, Histogram
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

REQUESTS_TOTAL = Counter(
    "calendar_http_requests_total",
    "Total HTTP requests handled by the Calendar API.",
    ["method", "path", "status"],
)
REQUEST_DURATION = Histogram(
    "calendar_http_request_duration_seconds",
    "HTTP request duration in seconds.",
    ["method", "path"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)
REQUESTS_IN_FLIGHT = Gauge(
    "calendar_http_requests_in_flight",
    "HTTP requests currently being processed.",
)

EXCLUDED_PATHS = {"/metrics", "/metrics/", "/api/health"}
UUID_PATTERN = re.compile(r"/[0-9a-fA-F-]{36}(?=/|$)")


class MetricsMiddleware(BaseHTTPMiddleware):
    """Record request counts, latency, and in-flight requests for Prometheus."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if request.url.path in EXCLUDED_PATHS:
            return await call_next(request)

        REQUESTS_IN_FLIGHT.inc()
        started = time.perf_counter()
        status_code = 500

        try:
            response = await call_next(request)
            status_code = response.status_code
            return response
        finally:
            duration = time.perf_counter() - started
            path = _path_label(request)

            REQUESTS_TOTAL.labels(
                method=request.method,
                path=path,
                status=str(status_code),
            ).inc()
            REQUEST_DURATION.labels(method=request.method, path=path).observe(duration)
            REQUESTS_IN_FLIGHT.dec()


def _path_label(request: Request) -> str:
    route = request.scope.get("route")
    route_path = getattr(route, "path", None) if route is not None else None
    if route_path:
        return route_path

    return UUID_PATTERN.sub("/{id}", request.url.path)
