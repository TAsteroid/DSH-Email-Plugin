"""TLS context creation tests including macOS empty-CA fallback resilience."""

from __future__ import annotations

import ssl
import subprocess
import sys
import types
import unittest
from unittest import mock

from mail_core import tls


class _FakeSslContext:
    def __init__(self, initial_cas: int = 0) -> None:
        self.verify_mode = ssl.CERT_REQUIRED
        self.check_hostname = True
        self._cas = initial_cas
        self.loaded_cafiles: list[str] = []
        self.loaded_cadata: list[str] = []

    def cert_store_stats(self) -> dict[str, int]:
        return {"x509_ca": self._cas}

    def load_verify_locations(
        self, *, cafile: str | None = None, cadata: str | None = None
    ) -> None:
        if cafile is not None:
            self.loaded_cafiles.append(cafile)
            self._cas += 1
        if cadata is not None:
            self.loaded_cadata.append(cadata)
            self._cas += 1


class TlsContextTests(unittest.TestCase):
    def setUp(self) -> None:
        tls.reset_cache()

    def tearDown(self) -> None:
        tls.reset_cache()

    def test_default_context_is_strictly_verifying(self):
        ctx = tls.create_ssl_context()
        self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(ctx.check_hostname)

    def test_skips_fallbacks_when_default_context_already_has_cas(self):
        fake = _FakeSslContext(initial_cas=100)
        with mock.patch.object(tls.ssl, "create_default_context", return_value=fake), mock.patch.object(
            tls.subprocess, "run", side_effect=AssertionError("should not invoke security")
        ):
            result = tls.create_ssl_context()

        self.assertIs(result, fake)
        self.assertEqual(fake.loaded_cafiles, [])
        self.assertEqual(fake.loaded_cadata, [])

    def test_falls_back_to_certifi_when_empty(self):
        fake = _FakeSslContext(initial_cas=0)
        fake_certifi = types.SimpleNamespace(where=lambda: "/fake/cacert.pem")
        with mock.patch.object(tls.ssl, "create_default_context", return_value=fake), mock.patch.dict(
            sys.modules, {"certifi": fake_certifi}
        ), mock.patch.object(tls.os.path, "isfile", side_effect=lambda p: p == "/fake/cacert.pem"):
            result = tls.create_ssl_context()

        self.assertIs(result, fake)
        self.assertEqual(fake.loaded_cafiles, ["/fake/cacert.pem"])

    def test_macos_falls_back_to_etc_ssl_cert_pem(self):
        fake = _FakeSslContext(initial_cas=0)
        with mock.patch.object(tls.ssl, "create_default_context", return_value=fake), mock.patch.object(
            tls, "_load_certifi_bundle", return_value=False
        ), mock.patch.object(tls.sys, "platform", "darwin"), mock.patch.object(
            tls.os.path, "isfile", side_effect=lambda p: p == "/etc/ssl/cert.pem"
        ):
            result = tls.create_ssl_context()

        self.assertIs(result, fake)
        self.assertEqual(fake.loaded_cafiles, ["/etc/ssl/cert.pem"])

    def test_macos_falls_back_to_system_root_keychain_and_caches(self):
        fake1 = _FakeSslContext(initial_cas=0)
        fake2 = _FakeSslContext(initial_cas=0)
        pem = "-----BEGIN CERTIFICATE-----\nFAKE\n-----END CERTIFICATE-----\n"
        fake_proc = subprocess.CompletedProcess(args=[], returncode=0, stdout=pem, stderr="")

        with mock.patch.object(
            tls.ssl, "create_default_context", side_effect=[fake1, fake2]
        ), mock.patch.object(tls, "_load_certifi_bundle", return_value=False), mock.patch.object(
            tls.sys, "platform", "darwin"
        ), mock.patch.object(
            tls.os.path, "isfile", return_value=False
        ), mock.patch.object(
            tls.subprocess, "run", return_value=fake_proc
        ) as run_mock:
            tls.create_ssl_context()
            tls.create_ssl_context()

        self.assertEqual(fake1.loaded_cadata, [pem])
        self.assertEqual(fake2.loaded_cadata, [pem])
        self.assertEqual(run_mock.call_count, 1)


if __name__ == "__main__":
    unittest.main()
