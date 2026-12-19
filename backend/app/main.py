"""HTTP layer: 12 operations of the contract api/openapi.yaml.

Request and response models are generated from the contract (app/generated/models.py).
Rules are in app/rules.py, use cases are in app/service.py.
"""

from __future__ import annotations

import os
import re
from datetime import date
from pathlib import Path

from fastapi import Depends, FastAPI, Header, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.routing import Match

from app.clock import Clock, clock_from_env
from app.db import Store, seed_demo
from app.errors import ApiError
from app.generated.models import (
    Assignment,
    AttendanceUpdate,
    Booking,
    BookingCreate,
    CancelRequest,
    DaySchedule,
    User,
    Window,
    WindowCreate,
)
from app.service import Service

CONTRACT = Path(__file__).resolve().parents[2] / "api" / "openapi.yaml"


def contract_version() -> str:
    """The version comes from api/openapi.yaml, not from a second place that would drift."""
    m = re.search(r"^  version:\s*(\S+)$", CONTRACT.read_text(encoding="utf-8"), re.M)
    if m is None:
        raise RuntimeError(f"{CONTRACT} has no info.version")
    return m.group(1)


def create_app(store: Store | None = None, clock: Clock | None = None, *, demo: bool = False) -> FastAPI:
    clock = clock or clock_from_env()
    store = store or Store(os.environ.get("SDACHA_DB", "sdacha.db"))
    if demo and store.is_empty():
        seed_demo(store, clock.now())
    service = Service(store, clock)

    # FastAPI's own schema is off: the only source of shape is api/openapi.yaml,
    # which schemathesis reads in tests/test_contract.py. A second schema is a second source.
    app = FastAPI(
        title="Sdacha Queue",
        version=contract_version(),
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.service = service
    app.add_middleware(
        CORSMiddleware,
        allow_origins=os.environ.get("SDACHA_CORS", "http://localhost:5173,http://127.0.0.1:5173").split(","),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(ApiError)
    async def api_error(_: Request, e: ApiError) -> JSONResponse:
        return JSONResponse({"code": e.code, "message": e.message}, status_code=e.status)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, e: StarletteHTTPException) -> JSONResponse:
        """The body of any error is the contract's Error schema. An unreadable body is 422
        VALIDATION_ERROR (not 400: the contract has no such status). For 405 the Allow header
        lists every method of the path."""
        if e.status_code == 400:
            return JSONResponse(
                {"code": "VALIDATION_ERROR", "message": "The request body is not valid JSON."},
                status_code=422,
            )
        if e.status_code == 404:
            return JSONResponse({"code": "NOT_FOUND", "message": "No such API path."}, status_code=404)
        headers = dict(e.headers or {})
        if e.status_code == 405:
            methods: set[str] = set()
            for route in request.app.router.routes:
                match, _ = route.matches({**request.scope, "method": "GET"})
                if match != Match.NONE and isinstance(route, APIRoute):
                    methods |= route.methods
            headers["Allow"] = ", ".join(sorted(methods))
        return JSONResponse(
            {"code": "VALIDATION_ERROR", "message": str(e.detail)}, status_code=e.status_code, headers=headers
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, e: RequestValidationError) -> JSONResponse:
        first = e.errors()[0] if e.errors() else {}
        where = ".".join(str(p) for p in first.get("loc", ()))
        return JSONResponse(
            {"code": "VALIDATION_ERROR", "message": f"Invalid field {where}: {first.get('msg', '')}"},
            status_code=422,
        )

    def svc() -> Service:
        return app.state.service

    UserId = Header(default=None, alias="X-User-Id")

    @app.get("/api/me", response_model=User)
    def get_me(s: Service = Depends(svc), x_user_id: str | None = UserId):
        return s.me(x_user_id)

    @app.get("/api/users", response_model=list[User])
    def list_users(s: Service = Depends(svc)):
        return s.list_users()

    @app.get("/api/assignments", response_model=list[Assignment])
    def list_assignments(s: Service = Depends(svc), x_user_id: str | None = UserId):
        return s.list_assignments(x_user_id)

    def server_time(s: Service, response: Response):
        """One moment in time per request: the flags are computed for it, it goes into X-Server-Time."""
        now = s.now()
        response.headers["X-Server-Time"] = now.isoformat().replace("+00:00", "Z")
        return now

    @app.get("/api/windows", response_model=list[Window])
    def list_windows(
        response: Response,
        from_: date = Depends(_date_param("from")),
        to: date = Depends(_date_param("to")),
        s: Service = Depends(svc),
        x_user_id: str | None = UserId,
        only_bookable: bool = Query(default=False, alias="onlyBookable"),
    ):
        return s.list_windows(x_user_id, from_, to, server_time(s, response), only_bookable=only_bookable)

    @app.post("/api/windows", response_model=Window, status_code=201)
    def create_window(body: WindowCreate, s: Service = Depends(svc), x_user_id: str | None = UserId):
        return s.create_window(x_user_id, body.startsAt, body.endsAt, body.slotMinutes, body.hostId)

    @app.post("/api/windows/{windowId}/cancel", response_model=Window)
    def cancel_window(
        windowId: str, body: CancelRequest, s: Service = Depends(svc), x_user_id: str | None = UserId
    ):
        return s.cancel_window(x_user_id, windowId)

    @app.post("/api/bookings", response_model=Booking, status_code=201)
    def create_booking(body: BookingCreate, s: Service = Depends(svc), x_user_id: str | None = UserId):
        return s.create_booking(x_user_id, body.slotId, body.assignmentId, body.studentId)

    @app.get("/api/bookings/my", response_model=list[Booking])
    def list_my_bookings(response: Response, s: Service = Depends(svc), x_user_id: str | None = UserId):
        return s.list_my_bookings(x_user_id, server_time(s, response))

    @app.post("/api/bookings/{bookingId}/cancel", response_model=Booking)
    def cancel_booking(
        bookingId: str,
        body: CancelRequest | None = None,
        s: Service = Depends(svc),
        x_user_id: str | None = UserId,
    ):
        return s.cancel_booking(x_user_id, bookingId, body.reason if body else None)

    @app.put("/api/bookings/{bookingId}/attendance", response_model=Booking)
    def set_attendance(
        bookingId: str, body: AttendanceUpdate, s: Service = Depends(svc), x_user_id: str | None = UserId
    ):
        return s.set_attendance(x_user_id, bookingId, body.attendance)

    @app.get("/api/schedule/day", response_model=DaySchedule)
    def day_schedule(
        response: Response,
        day: date = Depends(_date_param("date")),
        s: Service = Depends(svc),
        x_user_id: str | None = UserId,
    ):
        return s.day_schedule(x_user_id, day, server_time(s, response))

    @app.post("/api/students/{userId}/no-shows/reset", response_model=User)
    def reset_no_shows(userId: str, s: Service = Depends(svc), x_user_id: str | None = UserId):
        return s.reset_no_shows(x_user_id, userId)

    return app


def _date_param(name: str):
    """A date strictly as YYYY-MM-DD (format: date in the contract).

    In lax mode Pydantic accepts ``date=0`` as 1970-01-01 (Unix time) — schemathesis caught that,
    see the case log (outside the repository). So we parse the string ourselves.
    """
    from fastapi import Query

    def dep(value: str = Query(alias=name)) -> date:
        try:
            if len(value) != 10:
                raise ValueError
            return date.fromisoformat(value)
        except ValueError as e:
            raise ApiError(422, "VALIDATION_ERROR", f"Parameter {name}: expected a YYYY-MM-DD date.") from e

    return dep


def app_factory() -> FastAPI:
    """Entry point: ``uv run uvicorn app.main:app_factory --factory``."""
    return create_app(demo=os.environ.get("SDACHA_DEMO", "1") == "1")
