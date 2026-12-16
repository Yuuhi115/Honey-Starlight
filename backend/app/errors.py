import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException

logger = logging.getLogger(__name__)

DEFAULT_CODES = {
    400: "VALIDATION_ERROR", 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND",
    405: "VALIDATION_ERROR", 409: "CONFLICT", 413: "PAYLOAD_TOO_LARGE",
    416: "VALIDATION_ERROR", 429: "RATE_LIMITED", 500: "INTERNAL_ERROR",
}


class APIError(Exception):
    def __init__(self, status: int, message: str, code=None, details=None, headers=None):
        super().__init__(message)
        self.status = status
        self.code = code or DEFAULT_CODES.get(status, "INTERNAL_ERROR")
        self.message = message
        self.details = details
        self.headers = headers


def error_response(error: APIError):
    return JSONResponse(
        {"error": {"code": error.code, "message": error.message, "details": error.details}},
        status_code=error.status,
        headers=error.headers,
        media_type="application/json; charset=utf-8",
    )


def install_error_handlers(app: FastAPI):
    @app.exception_handler(APIError)
    async def api_error(_request: Request, exc: APIError):
        return error_response(exc)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, exc: RequestValidationError):
        details = [{"location": item["loc"], "type": item["type"]} for item in exc.errors()]
        return error_response(APIError(400, "请求参数校验失败", details=details))

    @app.exception_handler(HTTPException)
    async def http_error(_request: Request, exc: HTTPException):
        return error_response(APIError(exc.status_code, str(exc.detail), headers=exc.headers))

    @app.exception_handler(IntegrityError)
    async def integrity_error(_request: Request, _exc: IntegrityError):
        return error_response(APIError(409, "数据约束冲突"))

    @app.exception_handler(Exception)
    async def internal_error(_request: Request, exc: Exception):
        logger.error("Unhandled API error", exc_info=exc)
        return error_response(APIError(500, "服务器内部错误"))
