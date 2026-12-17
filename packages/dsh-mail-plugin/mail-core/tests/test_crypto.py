"""Credential encryption tests: Windows DPAPI, macOS Keychain + CommonCrypto,
cross-platform state machine, tampering rejection, and unsupported-OS fail-closed.
"""

from __future__ import annotations

import base64
import os
import subprocess
import sys
import unittest
from unittest import mock

from mail_core import crypto


@unittest.skipUnless(sys.platform == "win32", "DPAPI is only available on Windows")
class DpapiTests(unittest.TestCase):
    PASSWORD = "p@ssw0rd-邮件-123"

    def test_roundtrip_and_ciphertext_is_not_plaintext(self):
        token = crypto.encrypt_password(self.PASSWORD)

        self.assertIsInstance(token, str)
        self.assertNotEqual(token, self.PASSWORD)
        self.assertNotIn(self.PASSWORD, token)
        self.assertEqual(crypto.decrypt_password(token), self.PASSWORD)

        raw = base64.b64decode(token)
        self.assertNotIn(self.PASSWORD.encode("utf-8"), raw)
        self.assertGreater(len(raw), len(self.PASSWORD))

    def test_roundtrip_of_raw_bytes(self):
        blob = crypto.protect(b"hello dpapi")
        self.assertNotEqual(blob, b"hello dpapi")
        self.assertEqual(crypto.unprotect(blob), b"hello dpapi")

    def test_tampered_ciphertext_is_rejected(self):
        token = crypto.encrypt_password("hunter2")
        blob = bytearray(base64.b64decode(token))
        self.assertGreater(len(blob), 16)

        blob[len(blob) // 2] ^= 0x01
        tampered = base64.b64encode(bytes(blob)).decode("ascii")

        with self.assertRaises(crypto.DpapiError) as context:
            crypto.decrypt_password(tampered)
        self.assertEqual(context.exception.code, "DPAPI_ERROR")

    def test_garbage_token_is_rejected(self):
        for bad in ("not-base64!!!", "", "%%%%"):
            with self.subTest(token=bad):
                with self.assertRaises(crypto.DpapiError) as context:
                    crypto.decrypt_password(bad)
                self.assertEqual(context.exception.code, "DPAPI_ERROR")


class CrossPlatformCryptoTests(unittest.TestCase):
    """Runs on every OS: error hierarchy, macOS Keychain state machine & envelope checks."""

    def setUp(self) -> None:
        crypto.reset_cache()

    def tearDown(self) -> None:
        crypto.reset_cache()

    def test_error_hierarchy_exports_crypto_error_and_dpapi_error(self):
        err = crypto.DpapiError("boom")
        self.assertIsInstance(err, crypto.CryptoError)
        self.assertIsInstance(err, crypto.DpapiError)
        self.assertEqual(err.code, "DPAPI_ERROR")

    def test_backend_name_matches_platform(self):
        with mock.patch.object(crypto, "IS_WINDOWS", True), mock.patch.object(
            crypto, "IS_MACOS", False
        ):
            self.assertEqual(crypto.backend_name(), "windows-dpapi")
        with mock.patch.object(crypto, "IS_WINDOWS", False), mock.patch.object(
            crypto, "IS_MACOS", True
        ):
            self.assertEqual(crypto.backend_name(), "macos-keychain")
        with mock.patch.object(crypto, "IS_WINDOWS", False), mock.patch.object(
            crypto, "IS_MACOS", False
        ):
            self.assertEqual(crypto.backend_name(), "unavailable")

    def test_macos_keychain_reads_existing_key_and_caches(self):
        key_hex = "ab" * 32
        fake_proc = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=f"{key_hex}\n", stderr=""
        )
        with mock.patch.object(crypto.subprocess, "run", return_value=fake_proc) as run_mock:
            first = crypto._get_macos_master_key()
            second = crypto._get_macos_master_key()

        self.assertEqual(first, bytes.fromhex(key_hex))
        self.assertEqual(second, first)
        self.assertEqual(run_mock.call_count, 1)

    def test_macos_keychain_creates_key_via_stdin_without_argv_secret(self):
        stored = {}

        def fake_run(argv, **kwargs):
            if argv[1] == "find-generic-password":
                if "val" in stored:
                    return subprocess.CompletedProcess(
                        argv, 0, stdout=stored["val"] + "\n", stderr=""
                    )
                return subprocess.CompletedProcess(
                    argv, 44, stdout="", stderr="SecKeychainSearchCopyNext: item not found"
                )
            if argv[1] == "-i":
                # Secret must never be placed in argv.
                self.assertEqual(argv, [crypto.SECURITY_BIN, "-i"])
                stdin_cmd = kwargs.get("input", "")
                self.assertIn("add-generic-password", stdin_cmd)
                self.assertNotIn(" -U ", f" {stdin_cmd} ")
                parts = stdin_cmd.strip().split()
                w_idx = parts.index("-w")
                stored["val"] = parts[w_idx + 1]
                return subprocess.CompletedProcess(argv, 0, stdout="", stderr="")
            raise AssertionError(f"unexpected argv: {argv}")

        with mock.patch.object(crypto.subprocess, "run", side_effect=fake_run):
            key = crypto._get_macos_master_key()

        self.assertEqual(len(key), 32)
        self.assertEqual(key.hex(), stored["val"])

    def test_macos_keychain_handles_concurrent_duplicate_item_race(self):
        winner_hex = "cd" * 32
        find_calls = 0

        def fake_run(argv, **kwargs):
            nonlocal find_calls
            if argv[1] == "find-generic-password":
                find_calls += 1
                if find_calls == 1:
                    return subprocess.CompletedProcess(argv, 44, stdout="", stderr="")
                return subprocess.CompletedProcess(
                    argv, 0, stdout=winner_hex + "\n", stderr=""
                )
            if argv[1] == "-i":
                return subprocess.CompletedProcess(
                    argv,
                    0,
                    stdout="",
                    stderr="security: SecKeychainAddGenericPassword: The specified item already exists in the keychain.",
                )
            raise AssertionError(f"unexpected argv: {argv}")

        with mock.patch.object(crypto.subprocess, "run", side_effect=fake_run):
            key = crypto._get_macos_master_key()

        self.assertEqual(key, bytes.fromhex(winner_hex))
        self.assertEqual(find_calls, 2)

    def test_macos_keychain_locked_fails_closed_without_overwriting(self):
        for locked_rc in (36, 51, 1):
            crypto.reset_cache()
            calls = []

            def fake_run(argv, **kwargs):
                calls.append(argv)
                return subprocess.CompletedProcess(
                    argv, locked_rc, stdout="", stderr="User interaction is not allowed."
                )

            with self.subTest(rc=locked_rc), mock.patch.object(
                crypto.subprocess, "run", side_effect=fake_run
            ):
                with self.assertRaises(crypto.DpapiError) as ctx:
                    crypto._get_macos_master_key()
                self.assertEqual(ctx.exception.code, "DPAPI_ERROR")
                # Must never attempt to write/overwrite an existing key on lookup error.
                self.assertEqual(len(calls), 1)
                self.assertEqual(calls[0][1], "find-generic-password")

    def test_macos_envelope_rejects_foreign_or_tampered_blobs_before_decrypt(self):
        fixed_key = b"\x11" * 32
        with mock.patch.object(crypto, "_get_macos_master_key", return_value=fixed_key):
            # Foreign Windows DPAPI-like blob (does not start with DSHM1\x01)
            with self.assertRaises(crypto.DpapiError) as foreign_ctx:
                crypto._macos_unprotect(b"\x01\x00\x00\x00" + b"x" * 80, None)
            self.assertIn("macOS Keychain envelope", foreign_ctx.exception.message)

            # Truncated blob
            with self.assertRaises(crypto.DpapiError):
                crypto._macos_unprotect(crypto._MACOS_MAGIC + b"\x00" * 10, None)

            # Valid envelope shape with bad MAC must fail before calling CommonCrypto
            fake_iv = b"\x22" * 16
            fake_ct = b"\x33" * 16
            bad_tag = b"\x44" * 32
            with mock.patch.object(
                crypto, "_cccrypt_aes256_cbc", side_effect=AssertionError("must not decrypt")
            ):
                with self.assertRaises(crypto.DpapiError) as mac_ctx:
                    crypto._macos_unprotect(
                        crypto._MACOS_MAGIC + fake_iv + fake_ct + bad_tag, None
                    )
                self.assertIn("integrity check", mac_ctx.exception.message)


@unittest.skipUnless(sys.platform == "darwin", "macOS CommonCrypto/Keychain tests run on macOS")
class MacOsCryptoTests(unittest.TestCase):
    PASSWORD = "p@ssw0rd-邮件-123"

    def setUp(self) -> None:
        crypto.reset_cache()

    def tearDown(self) -> None:
        crypto.reset_cache()

    def test_commoncrypto_envelope_roundtrip_random_iv_and_tamper_rejection(self):
        fixed_key = b"\x55" * 32
        with mock.patch.object(crypto, "_get_macos_master_key", return_value=fixed_key):
            t1 = crypto.encrypt_password(self.PASSWORD)
            t2 = crypto.encrypt_password(self.PASSWORD)

            self.assertNotEqual(t1, t2)
            self.assertNotIn(self.PASSWORD, t1)
            self.assertEqual(crypto.decrypt_password(t1), self.PASSWORD)
            self.assertEqual(crypto.decrypt_password(t2), self.PASSWORD)

            # Empty plaintext and raw bytes with entropy
            self.assertEqual(crypto.unprotect(crypto.protect(b"")), b"")
            blob_e = crypto.protect(b"hello macos", entropy=b"ctx-1")
            self.assertEqual(crypto.unprotect(blob_e, entropy=b"ctx-1"), b"hello macos")
            with self.assertRaises(crypto.DpapiError):
                crypto.unprotect(blob_e, entropy=b"ctx-2")
            with self.assertRaises(crypto.DpapiError):
                crypto.unprotect(blob_e, entropy=None)

            # Single-bit tamper in ciphertext or tag is rejected
            raw = bytearray(base64.b64decode(t1))
            raw[len(raw) // 2] ^= 0x01
            tampered = base64.b64encode(bytes(raw)).decode("ascii")
            with self.assertRaises(crypto.DpapiError) as ctx:
                crypto.decrypt_password(tampered)
            self.assertEqual(ctx.exception.code, "DPAPI_ERROR")

            # Garbage tokens rejected
            for bad in ("not-base64!!!", "", "%%%%"):
                with self.subTest(token=bad):
                    with self.assertRaises(crypto.DpapiError) as gctx:
                        crypto.decrypt_password(bad)
                    self.assertEqual(gctx.exception.code, "DPAPI_ERROR")

    def test_real_keychain_isolated_roundtrip(self):
        """End-to-end check against the real macOS Login Keychain using an isolated service name."""
        test_service = f"com.tasteroid.dsh-mail-plugin.test.{os.getpid()}"
        test_account = "master-key-test"
        try:
            with mock.patch.object(crypto, "MACOS_KEYCHAIN_SERVICE", test_service), mock.patch.object(
                crypto, "MACOS_KEYCHAIN_ACCOUNT", test_account
            ):
                crypto.reset_cache()
                try:
                    token = crypto.encrypt_password(self.PASSWORD)
                except crypto.DpapiError as exc:
                    if "locked" in exc.message.lower() or "non-interactive" in exc.message.lower():
                        self.skipTest(f"headless macOS Keychain unavailable: {exc.message}")
                    raise
                crypto.reset_cache()
                self.assertEqual(crypto.decrypt_password(token), self.PASSWORD)
        finally:
            crypto.reset_cache()
            subprocess.run(
                [
                    crypto.SECURITY_BIN,
                    "delete-generic-password",
                    "-s",
                    test_service,
                    "-a",
                    test_account,
                ],
                capture_output=True,
                text=True,
                timeout=10,
            )


@unittest.skipIf(
    sys.platform in ("win32", "darwin"),
    "unsupported-platform fail-closed check",
)
class UnsupportedPlatformCryptoTests(unittest.TestCase):
    def test_refuses_outside_windows_and_macos(self):
        with self.assertRaises(crypto.DpapiError) as context:
            crypto.encrypt_password("secret")
        self.assertEqual(context.exception.code, "DPAPI_ERROR")

        with self.assertRaises(crypto.DpapiError) as context:
            crypto.decrypt_password("c2VjcmV0")
        self.assertEqual(context.exception.code, "DPAPI_ERROR")


if __name__ == "__main__":
    unittest.main()
