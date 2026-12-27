import time
import unittest
from http.cookies import SimpleCookie
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException, Request, Response

from app.auth.sessions import (
    CSRF_COOKIE,
    SESSION_COOKIE,
    SESSION_TTL_SECONDS,
    create_session,
    set_session_cookies,
    verify_session,
)


def request_for(token: str, csrf: str, header: str | None = None) -> Request:
    return Request(
        {
            "type": "http",
            "headers": [
                (b"cookie", f"{SESSION_COOKIE}={token}; {CSRF_COOKIE}={csrf}".encode()),
                (b"x-csrf-token", (header if header is not None else csrf).encode()),
            ],
        }
    )


def cookies_from(response: Response) -> SimpleCookie:
    cookies = SimpleCookie()
    for key, value in response.raw_headers:
        if key == b"set-cookie":
            cookies.load(value.decode())
    return cookies


class UserSessionTests(unittest.TestCase):
    def test_signed_expiry_covers_fourteen_days_and_rejects_expired_token(self):
        user_id = uuid4()
        now = int(time.time())
        self.assertEqual(SESSION_TTL_SECONDS, 14 * 86400)
        with patch("app.auth.sessions.time.time", return_value=now):
            token, csrf = create_session(user_id)
        with patch("app.auth.sessions.time.time", return_value=now + 13 * 86400):
            self.assertEqual(verify_session(request_for(token, csrf), require_csrf=True), user_id)
        with patch("app.auth.sessions.time.time", return_value=now + 14 * 86400):
            with self.assertRaises(HTTPException) as error:
                verify_session(request_for(token, csrf))
            self.assertEqual(error.exception.status_code, 401)

    def test_renewal_extends_signed_expiry_and_both_cookies_without_rotating_csrf(self):
        user_id = uuid4()
        now = int(time.time())
        login_response = Response()
        with patch("app.auth.sessions.time.time", return_value=now):
            set_session_cookies(login_response, user_id)
        first = cookies_from(login_response)
        csrf = first[CSRF_COOKIE].value
        renewal_response = Response()
        with patch("app.auth.sessions.time.time", return_value=now + 13 * 86400):
            self.assertEqual(
                verify_session(request_for(first[SESSION_COOKIE].value, csrf)), user_id
            )
            set_session_cookies(renewal_response, user_id, existing_csrf=csrf)
        renewed = cookies_from(renewal_response)
        self.assertEqual(renewed[CSRF_COOKIE].value, csrf)
        self.assertEqual(renewed[CSRF_COOKIE]["max-age"], str(SESSION_TTL_SECONDS))
        self.assertEqual(renewed[SESSION_COOKIE]["max-age"], str(SESSION_TTL_SECONDS))
        self.assertEqual(renewed[SESSION_COOKIE]["path"], "/api/v1")
        self.assertTrue(renewed[SESSION_COOKIE]["httponly"])
        with patch("app.auth.sessions.time.time", return_value=now + 26 * 86400):
            self.assertEqual(
                verify_session(request_for(renewed[SESSION_COOKIE].value, csrf)), user_id
            )
        with patch("app.auth.sessions.time.time", return_value=now + 27 * 86400):
            with self.assertRaises(HTTPException):
                verify_session(request_for(renewed[SESSION_COOKIE].value, csrf))

    def test_invalid_signature_and_csrf_remain_rejected(self):
        token, csrf = create_session(uuid4())
        with self.assertRaises(HTTPException) as error:
            verify_session(request_for(token, csrf, "bad"), require_csrf=True)
        self.assertEqual(error.exception.status_code, 403)
        with self.assertRaises(HTTPException) as error:
            verify_session(request_for(token + "bad", csrf))
        self.assertEqual(error.exception.status_code, 401)
