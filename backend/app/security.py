import secrets
from datetime import timedelta
from hashlib import sha256

import pwdlib
from pwdlib.exceptions import UnknownHashError

SESSION_TTL = timedelta(days=14)

_password_hasher = pwdlib.PasswordHash.recommended()


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _password_hasher.verify(password, password_hash)
    except UnknownHashError:
        return False

def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_session_token(token: str) -> str:
    return sha256(token.encode("utf-8")).hexdigest()

