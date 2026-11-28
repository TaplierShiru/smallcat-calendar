from app.security import (
    hash_password,
    hash_session_token,
    new_session_token,
    verify_password,
)


def test_password_hash_roundtrip() -> None:
    stored = hash_password("correct horse battery staple")

    assert stored.startswith("$argon2")
    assert verify_password("correct horse battery staple", stored) is True
    assert verify_password("wrong password", stored) is False


def test_password_hashes_are_salted() -> None:
    first = hash_password("same password")
    second = hash_password("same password")

    assert first != second
    assert verify_password("same password", first) is True
    assert verify_password("same password", second) is True


def test_malformed_password_hash_returns_false() -> None:
    assert verify_password("password", "not-a-valid-hash") is False


def test_session_token_hash_is_sha256_hex() -> None:
    token = new_session_token()
    digest = hash_session_token(token)

    assert len(digest) == 64
    int(digest, 16)
    assert digest == hash_session_token(token)
    assert digest != hash_session_token(f"{token}x")


def test_session_tokens_are_unique() -> None:
    tokens = {new_session_token() for _ in range(100)}

    assert len(tokens) == 100
