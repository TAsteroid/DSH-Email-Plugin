"""OS-backed credential encryption helpers used to protect stored secrets.

Platform backends (zero third-party dependencies, fail-closed everywhere else):

* **Windows (``win32``)** — Windows DPAPI (``CryptProtectData`` /
  ``CryptUnprotectData`` via ``ctypes``); ciphertext is stored in SQLite as
  base64 text.
* **macOS (``darwin``)** — Envelope encryption backed by the user's macOS Login
  Keychain:

  1. A single 256-bit random master key is stored in the Login Keychain via the
     Apple-signed ``/usr/bin/security`` CLI (writes pass secrets over ``stdin``
     via ``security -i`` so nothing sensitive ever appears in process argv).
     Using Apple's system binary keeps Keychain ACLs stable across DSH /
     bundled-Python upgrades with no repeated authorization popups.
  2. Individual secrets are encrypted in-process with Apple's system
     ``CommonCrypto`` (``CCCrypt`` AES-256-CBC + PKCS7 padding, random 128-bit
     IV) and authenticated with HMAC-SHA256 (Encrypt-then-MAC with separate
     HMAC-derived encryption and MAC subkeys).
  3. Envelope layout: ``MAGIC (6B: b"DSHM1\\x01") || IV (16B) || CIPHERTEXT ||
     TAG (32B)``.

* **Other platforms** — Refuse to operate (``DPAPI_ERROR``) rather than
  degrading to plaintext.

Nothing in this module ever returns or logs the plaintext next to its
ciphertext, and error messages contain neither.
"""

from __future__ import annotations

import base64
import binascii
import ctypes
import hashlib
import hmac
import os
import re
import secrets
import subprocess
import sys
import threading
from typing import Optional

from .protocol import DPAPI_ERROR, MailCoreError

IS_WINDOWS = sys.platform == "win32"
IS_MACOS = sys.platform == "darwin"

# Do not show a UI prompt; Mail Core runs headless under the DSH plugin.
CRYPTPROTECT_UI_FORBIDDEN = 0x01

# macOS Keychain & CommonCrypto constants.
SECURITY_BIN = "/usr/bin/security"
MACOS_KEYCHAIN_SERVICE = "com.tasteroid.dsh-mail-plugin"
MACOS_KEYCHAIN_ACCOUNT = "master-key-v1"
MACOS_KEYCHAIN_LABEL = "DSH-Mail-Plugin-Master-Key"
_SECURITY_TIMEOUT_S = 15.0
_ERR_SEC_ITEM_NOT_FOUND = 44
_ERR_SEC_DUPLICATE_ITEM = 45
_SAFE_KEYCHAIN_TOKEN_RE = re.compile(r"^[A-Za-z0-9._:/-]+$")

_MACOS_MAGIC = b"DSHM1\x01"
_AES_KEY_SIZE = 32
_AES_BLOCK_SIZE = 16
_IV_SIZE = 16
_TAG_SIZE = 32
_MIN_MACOS_ENVELOPE_SIZE = len(_MACOS_MAGIC) + _IV_SIZE + _AES_BLOCK_SIZE + _TAG_SIZE

# CommonCrypto constants (<CommonCrypto/CommonCryptor.h>)
_K_CC_ENCRYPT = 0
_K_CC_DECRYPT = 1
_K_CC_ALGORITHM_AES = 0
_K_CC_OPTION_PKCS7_PADDING = 0x0001
_K_CC_SUCCESS = 0


class CryptoError(MailCoreError):
    """Credential encryption unavailable / failed; maps to ``DPAPI_ERROR``."""

    def __init__(self, message: str) -> None:
        super().__init__(DPAPI_ERROR, message)


class DpapiError(CryptoError):
    """Backward-compatible error class; maps to the ``DPAPI_ERROR`` code."""


def backend_name() -> str:
    """Return the active OS credential-protection backend identifier."""
    if IS_WINDOWS:
        return "windows-dpapi"
    if IS_MACOS:
        return "macos-keychain"
    return "unavailable"


# -- Windows DPAPI backend -------------------------------------------------


class DATA_BLOB(ctypes.Structure):
    """WIN32 ``DATA_BLOB``.  ``pbData`` stays as a pointer so ``LocalFree`` works."""

    _fields_ = [
        ("cbData", ctypes.c_uint32),
        ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
    ]


_crypt32 = None
_kernel32 = None


def _libraries():
    """Load and bind crypt32/kernel32 lazily (Windows only)."""
    global _crypt32, _kernel32
    if _crypt32 is not None:
        return _crypt32, _kernel32

    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    crypt32.CryptProtectData.argtypes = [
        ctypes.POINTER(DATA_BLOB),  # pDataIn
        ctypes.c_wchar_p,  # szDataDescr
        ctypes.POINTER(DATA_BLOB),  # pOptionalEntropy
        ctypes.c_void_p,  # pvReserved
        ctypes.c_void_p,  # pPromptStruct
        ctypes.c_uint32,  # dwFlags
        ctypes.POINTER(DATA_BLOB),  # pDataOut
    ]
    crypt32.CryptProtectData.restype = ctypes.c_bool

    crypt32.CryptUnprotectData.argtypes = [
        ctypes.POINTER(DATA_BLOB),  # pDataIn
        ctypes.c_void_p,  # ppszDataDescr (LPWSTR*), optional
        ctypes.POINTER(DATA_BLOB),  # pOptionalEntropy
        ctypes.c_void_p,  # pvReserved
        ctypes.c_void_p,  # pPromptStruct
        ctypes.c_uint32,  # dwFlags
        ctypes.POINTER(DATA_BLOB),  # pDataOut
    ]
    crypt32.CryptUnprotectData.restype = ctypes.c_bool

    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p

    _crypt32, _kernel32 = crypt32, kernel32
    return _crypt32, _kernel32


def _to_blob(data: bytes):
    """Copy ``data`` into an in/out-capable ``DATA_BLOB`` plus its backing buffer."""
    if not isinstance(data, (bytes, bytearray)):
        raise DpapiError("DPAPI input must be bytes")
    payload = bytes(data)
    buffer = ctypes.create_string_buffer(payload, max(len(payload), 1))
    blob = DATA_BLOB(len(payload), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    return blob, buffer


def _call_dpapi(name: str, data: bytes, entropy: Optional[bytes]) -> bytes:
    """Invoke one DPAPI function and copy + free its output blob."""
    crypt32, kernel32 = _libraries()

    in_blob, _in_buffer = _to_blob(data)
    entropy_ref = None
    _entropy_buffer = None
    if entropy is not None:
        entropy_blob, _entropy_buffer = _to_blob(entropy)
        entropy_ref = ctypes.byref(entropy_blob)

    out_blob = DATA_BLOB()
    ctypes.set_last_error(0)

    if name == "CryptProtectData":
        ok = crypt32.CryptProtectData(
            ctypes.byref(in_blob),
            None,
            entropy_ref,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            ctypes.byref(out_blob),
        )
    else:
        ok = crypt32.CryptUnprotectData(
            ctypes.byref(in_blob),
            None,
            entropy_ref,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            ctypes.byref(out_blob),
        )

    if not ok:
        error = ctypes.get_last_error()
        detail = ctypes.FormatError(error).strip() if error else "unknown error"
        raise DpapiError(f"{name} failed (WinError {error}): {detail}")

    try:
        if not out_blob.pbData or not out_blob.cbData:
            return b""
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        if out_blob.pbData:
            kernel32.LocalFree(ctypes.cast(out_blob.pbData, ctypes.c_void_p))


# -- macOS Keychain + CommonCrypto backend ---------------------------------

_macos_key_lock = threading.Lock()
_macos_master_key: Optional[bytes] = None
_libsystem = None


def reset_cache() -> None:
    """Clear the cached macOS master key (primarily for unit tests)."""
    global _macos_master_key
    with _macos_key_lock:
        _macos_master_key = None


def _common_crypto():
    """Load and bind Apple's ``CommonCrypto`` ``CCCrypt`` lazily (macOS only)."""
    global _libsystem
    if _libsystem is not None:
        return _libsystem

    try:
        lib = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
    except OSError as exc:
        raise DpapiError(f"failed to load macOS CommonCrypto: {exc}") from None

    lib.CCCrypt.argtypes = [
        ctypes.c_uint32,  # op
        ctypes.c_uint32,  # alg
        ctypes.c_uint32,  # options
        ctypes.c_void_p,  # key
        ctypes.c_size_t,  # keyLength
        ctypes.c_void_p,  # iv
        ctypes.c_void_p,  # dataIn
        ctypes.c_size_t,  # dataInLength
        ctypes.c_void_p,  # dataOut
        ctypes.c_size_t,  # dataOutAvailable
        ctypes.POINTER(ctypes.c_size_t),  # dataOutMoved
    ]
    lib.CCCrypt.restype = ctypes.c_int32

    _libsystem = lib
    return _libsystem


def _cccrypt_aes256_cbc(op: int, key: bytes, iv: bytes, data: bytes) -> bytes:
    """Run AES-256-CBC with PKCS7 padding through macOS CommonCrypto."""
    if len(key) != _AES_KEY_SIZE:
        raise DpapiError("invalid AES key length")
    if len(iv) != _IV_SIZE:
        raise DpapiError("invalid AES IV length")
    lib = _common_crypto()

    key_buf = ctypes.create_string_buffer(key, len(key))
    iv_buf = ctypes.create_string_buffer(iv, len(iv))
    in_buf = ctypes.create_string_buffer(data, max(len(data), 1))
    out_capacity = len(data) + _AES_BLOCK_SIZE
    out_buf = ctypes.create_string_buffer(max(out_capacity, _AES_BLOCK_SIZE))
    out_moved = ctypes.c_size_t(0)

    status = lib.CCCrypt(
        op,
        _K_CC_ALGORITHM_AES,
        _K_CC_OPTION_PKCS7_PADDING,
        ctypes.byref(key_buf),
        len(key),
        ctypes.byref(iv_buf),
        ctypes.byref(in_buf),
        len(data),
        ctypes.byref(out_buf),
        len(out_buf),
        ctypes.byref(out_moved),
    )
    if status != _K_CC_SUCCESS:
        raise DpapiError(f"macOS CommonCrypto CCCrypt failed (status {status})")
    return out_buf.raw[: out_moved.value]


def _validate_keychain_token(name: str, value: str) -> str:
    text = str(value or "").strip()
    if not text or not _SAFE_KEYCHAIN_TOKEN_RE.match(text):
        raise DpapiError(f"invalid macOS Keychain {name}")
    return text


def _parse_hex_master_key(raw: str) -> bytes:
    text = str(raw or "").strip()
    if len(text) != _AES_KEY_SIZE * 2:
        raise DpapiError("macOS Keychain master key has invalid length")
    try:
        key = bytes.fromhex(text)
    except ValueError:
        raise DpapiError("macOS Keychain master key is malformed") from None
    if len(key) != _AES_KEY_SIZE:
        raise DpapiError("macOS Keychain master key has invalid length")
    return key


def _macos_keychain_find(service: str, account: str) -> Optional[bytes]:
    """Read the master key from macOS Keychain; returns ``None`` if absent."""
    svc = _validate_keychain_token("service", service)
    acc = _validate_keychain_token("account", account)
    try:
        proc = subprocess.run(
            [SECURITY_BIN, "find-generic-password", "-s", svc, "-a", acc, "-w"],
            capture_output=True,
            text=True,
            timeout=_SECURITY_TIMEOUT_S,
        )
    except FileNotFoundError:
        raise DpapiError("macOS /usr/bin/security tool is unavailable") from None
    except subprocess.TimeoutExpired:
        raise DpapiError("macOS Keychain lookup timed out") from None
    except OSError as exc:
        raise DpapiError(f"macOS Keychain lookup failed: {exc}") from None

    if proc.returncode == 0:
        return _parse_hex_master_key(proc.stdout)
    if proc.returncode == _ERR_SEC_ITEM_NOT_FOUND:
        return None
    if proc.returncode in (36, 51):
        raise DpapiError(
            f"macOS Keychain is locked or non-interactive (status {proc.returncode}); "
            "unlock your login keychain and retry"
        )
    raise DpapiError(
        f"macOS Keychain lookup failed (status {proc.returncode}); "
        "ensure the login keychain is unlocked"
    )


def _macos_keychain_add(service: str, account: str, label: str, key: bytes) -> None:
    """Insert a new master key into macOS Keychain via ``security -i`` stdin pipe.

    Never passes the secret in process arguments and never uses ``-U`` so an
    existing master key can never be accidentally clobbered.
    """
    svc = _validate_keychain_token("service", service)
    acc = _validate_keychain_token("account", account)
    lbl = _validate_keychain_token("label", label)
    command = f"add-generic-password -s {svc} -a {acc} -l {lbl} -w {key.hex()}\n"
    try:
        proc = subprocess.run(
            [SECURITY_BIN, "-i"],
            input=command,
            capture_output=True,
            text=True,
            timeout=_SECURITY_TIMEOUT_S,
        )
    except FileNotFoundError:
        raise DpapiError("macOS /usr/bin/security tool is unavailable") from None
    except subprocess.TimeoutExpired:
        raise DpapiError("macOS Keychain write timed out") from None
    except OSError as exc:
        raise DpapiError(f"macOS Keychain write failed: {exc}") from None

    stderr = (proc.stderr or "").strip()
    if proc.returncode == _ERR_SEC_DUPLICATE_ITEM or "already exists" in stderr.lower():
        return
    if proc.returncode != 0:
        raise DpapiError(
            f"macOS Keychain write failed (status {proc.returncode}); "
            "ensure the login keychain is unlocked"
        )
    if stderr and "security:" in stderr.lower():
        raise DpapiError(
            "macOS Keychain rejected master key creation; "
            "ensure the login keychain is unlocked"
        )


def _get_macos_master_key() -> bytes:
    """Fetch (or atomically initialize) the 256-bit Keychain master key."""
    global _macos_master_key
    with _macos_key_lock:
        if _macos_master_key is not None:
            return _macos_master_key

        existing = _macos_keychain_find(MACOS_KEYCHAIN_SERVICE, MACOS_KEYCHAIN_ACCOUNT)
        if existing is not None:
            _macos_master_key = existing
            return existing

        candidate = secrets.token_bytes(_AES_KEY_SIZE)
        _macos_keychain_add(
            MACOS_KEYCHAIN_SERVICE,
            MACOS_KEYCHAIN_ACCOUNT,
            MACOS_KEYCHAIN_LABEL,
            candidate,
        )
        # Always read back from Keychain: confirms persistence (since ``security -i``
        # can exit 0 on subcommand failure) and resolves any startup race cleanly.
        verified = _macos_keychain_find(MACOS_KEYCHAIN_SERVICE, MACOS_KEYCHAIN_ACCOUNT)
        if verified is None:
            raise DpapiError(
                "macOS Keychain master key could not be verified after creation"
            )
        _macos_master_key = verified
        return verified


def _derive_macos_subkeys(master_key: bytes) -> tuple[bytes, bytes]:
    enc_key = hmac.new(master_key, b"dsh-mail-v1:enc", hashlib.sha256).digest()
    mac_key = hmac.new(master_key, b"dsh-mail-v1:mac", hashlib.sha256).digest()
    return enc_key, mac_key


def _compute_macos_tag(
    mac_key: bytes, iv: bytes, ciphertext: bytes, entropy: Optional[bytes]
) -> bytes:
    mac = hmac.new(mac_key, _MACOS_MAGIC, hashlib.sha256)
    mac.update(iv)
    if entropy is not None:
        mac.update(b"\x01")
        mac.update(hashlib.sha256(entropy).digest())
    else:
        mac.update(b"\x00")
    mac.update(ciphertext)
    return mac.digest()


def _macos_protect(data: bytes, entropy: Optional[bytes]) -> bytes:
    if not isinstance(data, (bytes, bytearray)):
        raise DpapiError("credential input must be bytes")
    if entropy is not None and not isinstance(entropy, (bytes, bytearray)):
        raise DpapiError("entropy must be bytes")
    payload = bytes(data)
    entropy_bytes = bytes(entropy) if entropy is not None else None
    master_key = _get_macos_master_key()
    enc_key, mac_key = _derive_macos_subkeys(master_key)
    iv = os.urandom(_IV_SIZE)
    ciphertext = _cccrypt_aes256_cbc(_K_CC_ENCRYPT, enc_key, iv, payload)
    tag = _compute_macos_tag(mac_key, iv, ciphertext, entropy_bytes)
    return _MACOS_MAGIC + iv + ciphertext + tag


def _macos_unprotect(blob: bytes, entropy: Optional[bytes]) -> bytes:
    if not isinstance(blob, (bytes, bytearray)):
        raise DpapiError("stored credential must be bytes")
    if entropy is not None and not isinstance(entropy, (bytes, bytearray)):
        raise DpapiError("entropy must be bytes")
    raw = bytes(blob)
    if not raw.startswith(_MACOS_MAGIC):
        raise DpapiError(
            "stored credential is not a macOS Keychain envelope "
            "(if migrated from another OS, please re-enter the credential)"
        )
    if len(raw) < _MIN_MACOS_ENVELOPE_SIZE:
        raise DpapiError("stored credential envelope is truncated")

    iv_start = len(_MACOS_MAGIC)
    ct_start = iv_start + _IV_SIZE
    tag_start = len(raw) - _TAG_SIZE
    iv = raw[iv_start:ct_start]
    ciphertext = raw[ct_start:tag_start]
    tag = raw[tag_start:]
    if not ciphertext or (len(ciphertext) % _AES_BLOCK_SIZE) != 0:
        raise DpapiError("stored credential ciphertext is malformed")

    entropy_bytes = bytes(entropy) if entropy is not None else None
    master_key = _get_macos_master_key()
    enc_key, mac_key = _derive_macos_subkeys(master_key)
    expected_tag = _compute_macos_tag(mac_key, iv, ciphertext, entropy_bytes)
    if not hmac.compare_digest(expected_tag, tag):
        raise DpapiError(
            "stored credential failed integrity check "
            "(tampered ciphertext, wrong entropy, or different macOS Keychain key)"
        )
    return _cccrypt_aes256_cbc(_K_CC_DECRYPT, enc_key, iv, ciphertext)


# -- Public cross-platform API ---------------------------------------------


def _ensure_supported_platform() -> None:
    if not (IS_WINDOWS or IS_MACOS):
        raise DpapiError("OS credential protection is only available on Windows and macOS")


def protect(data: bytes, entropy: Optional[bytes] = None) -> bytes:
    """Encrypt ``data`` using the current OS user's credential store."""
    _ensure_supported_platform()
    if IS_WINDOWS:
        return _call_dpapi("CryptProtectData", data, entropy)
    return _macos_protect(data, entropy)


def unprotect(blob: bytes, entropy: Optional[bytes] = None) -> bytes:
    """Decrypt a protected blob for the current OS user."""
    _ensure_supported_platform()
    if IS_WINDOWS:
        return _call_dpapi("CryptUnprotectData", blob, entropy)
    return _macos_unprotect(blob, entropy)


def encrypt_password(password: str) -> str:
    """Return base64-encoded encrypted bytes for storage in SQLite."""
    _ensure_supported_platform()
    if not isinstance(password, str):
        raise DpapiError("password must be a string")
    return base64.b64encode(protect(password.encode("utf-8"))).decode("ascii")


def decrypt_password(token: str) -> str:
    """Decrypt a stored ``password_blob`` back into the plaintext password."""
    _ensure_supported_platform()
    if not isinstance(token, str) or not token:
        raise DpapiError("stored credential is missing or malformed")
    try:
        blob = base64.b64decode(token.encode("ascii"), validate=True)
    except (binascii.Error, ValueError, UnicodeEncodeError):
        raise DpapiError("stored credential is not valid base64") from None
    plaintext = unprotect(blob)
    try:
        return plaintext.decode("utf-8")
    except UnicodeDecodeError:
        raise DpapiError("decrypted credential is not valid UTF-8") from None
