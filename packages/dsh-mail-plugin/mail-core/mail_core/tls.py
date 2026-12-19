"""Verified TLS context creation with macOS CA bundle resilience.

Every network client in Mail Core routes through :func:`create_ssl_context` so
certificate verification (``CERT_REQUIRED`` + ``check_hostname``) is never
weakened while avoiding empty-CA failures common on some macOS Python builds
(such as python.org installers prior to running ``Install Certificates.command``).
"""

from __future__ import annotations

import os
import ssl
import subprocess
import sys
import threading
from typing import Optional

_MACOS_CA_FILES = (
    "/etc/ssl/cert.pem",
    "/private/etc/ssl/cert.pem",
)
_MACOS_SYSTEM_ROOT_KEYCHAIN = "/System/Library/Keychains/SystemRootCertificates.keychain"
_SECURITY_BIN = "/usr/bin/security"
_SECURITY_TIMEOUT_S = 10.0

_cache_lock = threading.Lock()
_cached_macos_roots_pem: Optional[str] = None
_cached_macos_roots_attempted = False


def reset_cache() -> None:
    """Clear cached macOS system root certificates (primarily for unit tests)."""
    global _cached_macos_roots_pem, _cached_macos_roots_attempted
    with _cache_lock:
        _cached_macos_roots_pem = None
        _cached_macos_roots_attempted = False


def _load_certifi_bundle(context: ssl.SSLContext) -> bool:
    try:
        import certifi  # type: ignore[import-not-found]
    except ImportError:
        return False
    try:
        cafile = certifi.where()
        if cafile and os.path.isfile(cafile):
            context.load_verify_locations(cafile=cafile)
            return context.cert_store_stats().get("x509_ca", 0) > 0
    except (OSError, ssl.SSLError):
        return False
    return False


def _load_macos_system_roots_pem() -> Optional[str]:
    global _cached_macos_roots_pem, _cached_macos_roots_attempted
    with _cache_lock:
        if _cached_macos_roots_attempted:
            return _cached_macos_roots_pem
        _cached_macos_roots_attempted = True
        try:
            proc = subprocess.run(
                [
                    _SECURITY_BIN,
                    "find-certificate",
                    "-a",
                    "-p",
                    _MACOS_SYSTEM_ROOT_KEYCHAIN,
                ],
                capture_output=True,
                text=True,
                timeout=_SECURITY_TIMEOUT_S,
            )
        except (FileNotFoundError, OSError, subprocess.TimeoutExpired):
            return None
        if proc.returncode == 0 and "BEGIN CERTIFICATE" in (proc.stdout or ""):
            _cached_macos_roots_pem = proc.stdout
        return _cached_macos_roots_pem


def create_ssl_context() -> ssl.SSLContext:
    """Return a strictly verifying :class:`ssl.SSLContext`.

    Always preserves ``CERT_REQUIRED`` and ``check_hostname = True``.  When the
    default context contains zero trusted CA certificates (for example on a
    macOS python.org build without ``Install Certificates.command``), falls
    back cleanly to ``certifi``, macOS ``/etc/ssl/cert.pem``, and finally
    macOS ``SystemRootCertificates.keychain``.
    """
    context = ssl.create_default_context()
    if context.cert_store_stats().get("x509_ca", 0) > 0:
        return context

    if _load_certifi_bundle(context):
        return context

    if sys.platform == "darwin":
        for cafile in _MACOS_CA_FILES:
            if not os.path.isfile(cafile):
                continue
            try:
                context.load_verify_locations(cafile=cafile)
            except (OSError, ssl.SSLError):
                continue
            if context.cert_store_stats().get("x509_ca", 0) > 0:
                return context

        pem = _load_macos_system_roots_pem()
        if pem:
            try:
                context.load_verify_locations(cadata=pem)
            except ssl.SSLError:
                pass

    return context
