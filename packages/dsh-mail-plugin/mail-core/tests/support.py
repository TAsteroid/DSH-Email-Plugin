"""Test helpers.

Why this exists: inside the DSH sandbox ``tempfile.TemporaryDirectory`` makes
its directory with mode ``0o700``; on Windows that directory then refuses new
files (``PermissionError``) and SQLite cannot even create its database there.
The platform temp root is blocked for child processes as well.

So tests create directories under the workspace with the default mode, and
cleanup failures are swallowed (a leftover directory must never fail a test).

This module also provides a non-Windows test-only crypto stub so business logic
unit tests can run in Linux CI without weakening production ``mail_core.crypto``.
"""

from __future__ import annotations

import atexit
import base64
import os
import shutil
import sqlite3
import sys
import unittest
import uuid
from pathlib import Path
from typing import Callable, Optional
from unittest import mock

from mail_core import crypto
from mail_core.service import Service
from mail_core.store import MIGRATIONS, SCHEMA_VERSION, Store

_WORKSPACE_TMP = Path(__file__).resolve().parents[4] / ".tmp" / "mail-core-tests"
_TEST_TOKEN_PREFIX = "test-dpapi:"
_TEMPLATE_DIR: Optional[Path] = None
_TEMPLATE_DB: Optional[Path] = None


def _cleanup_template_dir() -> None:
    if _TEMPLATE_DIR is not None:
        shutil.rmtree(_TEMPLATE_DIR, ignore_errors=True)


atexit.register(_cleanup_template_dir)


def _get_template_db() -> Path:
    """Build and cache one migrated empty WAL database per test process.

    Copying a pre-migrated WAL database takes ~2ms vs ~54ms for running all
    migrations and WAL initialization from scratch on every test. Fresh-install
    0 -> latest migrations remain covered directly by ``tests/test_store.py``.
    """
    global _TEMPLATE_DIR, _TEMPLATE_DB
    if _TEMPLATE_DB is not None and _TEMPLATE_DB.exists():
        return _TEMPLATE_DB
    _WORKSPACE_TMP.mkdir(parents=True, exist_ok=True)
    tpl_dir = _WORKSPACE_TMP / f"_tpl_v{SCHEMA_VERSION}_{os.getpid()}_{uuid.uuid4().hex[:6]}"
    os.makedirs(tpl_dir, exist_ok=True)
    tpl_db = tpl_dir / "mail.db"
    st = Store(tpl_db)
    st.close()
    _TEMPLATE_DIR = tpl_dir
    _TEMPLATE_DB = tpl_db
    return tpl_db


def seed_template_db(target: Path) -> Path:
    """Copy the cached empty migrated ``mail.db`` into a directory or file path."""
    if target.suffix == ".db":
        db_path = target
        db_path.parent.mkdir(parents=True, exist_ok=True)
    else:
        target.mkdir(parents=True, exist_ok=True)
        db_path = target / "mail.db"
    shutil.copyfile(_get_template_db(), db_path)
    return db_path


def make_schema_at(
    path: Path,
    version: int,
    setup_fn: Optional[Callable[[sqlite3.Connection], None]] = None,
) -> None:
    """Build a real SQLite database stopped at ``version`` without per-step fsyncs."""
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(str(path))
    try:
        connection.execute("PRAGMA synchronous = OFF")
        for target in range(1, version + 1):
            migration = MIGRATIONS[target]
            if callable(migration):
                migration(connection)
            else:
                connection.executescript(migration)
            connection.execute(f"PRAGMA user_version = {target}")
        if setup_fn is not None:
            setup_fn(connection)
        connection.commit()
    finally:
        connection.close()


def add_test_account(
    service: Service,
    *,
    port: Optional[int] = None,
    protocol: str = "imap",
    address: str = "me@example.com",
    display_name: str = "测试邮箱",
    password: Optional[str] = "secret",
    **overrides,
) -> str:
    """Create a test account via ``account.add`` with sensible loopback defaults."""
    params: dict = {
        "address": address,
        "displayName": display_name,
        "protocol": protocol,
        "imapHost": "127.0.0.1" if port is not None else "imap.example.com",
        "username": address,
    }
    if port is not None:
        params["imapPort"] = port
        params["imapSecurity"] = "none"
    if password is not None:
        params["password"] = password
    params.update(overrides)
    return service.dispatch("account.add", params)["id"]


class WorkspaceTempDir:
    """Drop-in subset of ``tempfile.TemporaryDirectory`` with the right permissions."""

    def __init__(self) -> None:
        _WORKSPACE_TMP.mkdir(parents=True, exist_ok=True)
        self.name = str(_WORKSPACE_TMP / f"tmp{uuid.uuid4().hex[:12]}")
        os.makedirs(self.name)

    def cleanup(self) -> None:
        shutil.rmtree(self.name, ignore_errors=True)

    def __enter__(self) -> str:
        return self.name

    def __exit__(self, *exc_info: object) -> bool:
        self.cleanup()
        return False


def workspace_temporary_directory() -> WorkspaceTempDir:
    """A temporary directory a sandboxed child process may actually write to."""
    return WorkspaceTempDir()


def create_seeded_service(
    testcase: unittest.TestCase,
    *,
    subdir: str = "",
) -> tuple[Path, Service]:
    """Create a temp data dir pre-seeded with the template DB and a ``Service``."""
    tmp = workspace_temporary_directory()
    testcase.addCleanup(tmp.cleanup)
    data_dir = Path(tmp.name) / subdir if subdir else Path(tmp.name)
    seed_template_db(data_dir)
    service = Service(data_dir)
    testcase.addCleanup(service.close)
    return data_dir, service


def create_seeded_store(
    testcase: unittest.TestCase,
    *,
    filename: str = "mail.db",
) -> tuple[Path, Store]:
    """Create a temp dir pre-seeded with the template DB and a ``Store``."""
    tmp = workspace_temporary_directory()
    testcase.addCleanup(tmp.cleanup)
    db_path = seed_template_db(Path(tmp.name) / filename)
    store = Store(db_path)
    testcase.addCleanup(store.close)
    return db_path, store


def _test_encrypt_password(password: str) -> str:
    if not isinstance(password, str):
        raise crypto.DpapiError("password must be a string")
    raw = password.encode("utf-8")
    # Obfuscate with a deterministic XOR mask so tests asserting ciphertext != plaintext hold.
    masked = bytes(byte ^ 0x5A for byte in raw)
    return _TEST_TOKEN_PREFIX + base64.b64encode(masked).decode("ascii")


def _test_decrypt_password(token: str) -> str:
    if not isinstance(token, str) or not token.startswith(_TEST_TOKEN_PREFIX):
        raise crypto.DpapiError("stored credential is missing or malformed")
    payload = token[len(_TEST_TOKEN_PREFIX) :]
    try:
        masked = base64.b64decode(payload.encode("ascii"), validate=True)
        return bytes(byte ^ 0x5A for byte in masked).decode("utf-8")
    except Exception:
        raise crypto.DpapiError("stored credential is not valid base64") from None


def install_test_crypto(testcase: unittest.TestCase) -> None:
    """Patch ``mail_core.crypto`` on non-Windows hosts for business-logic tests.

    On Windows this is a no-op so tests always exercise real Windows DPAPI.
    On macOS/Linux business tests use the in-memory stub so 300+ tests never
    pollute the developer's macOS Login Keychain; real macOS Keychain and
    CommonCrypto encryption are covered directly by ``tests/test_crypto.py``.
    """
    if sys.platform == "win32":
        return
    enc = mock.patch.object(crypto, "encrypt_password", side_effect=_test_encrypt_password)
    dec = mock.patch.object(crypto, "decrypt_password", side_effect=_test_decrypt_password)
    enc.start()
    dec.start()
    testcase.addCleanup(dec.stop)
    testcase.addCleanup(enc.stop)
