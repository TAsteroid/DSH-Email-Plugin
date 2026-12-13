"""Lightweight prompt-injection scanning & untrusted-content fencing.

Email subjects, bodies, sender display names, and attachment text are untrusted
external inputs.  This module never mutates or strips user-visible mail content;
it only flags suspicious instruction-like patterns and wraps untrusted payloads
in explicit boundary tags so downstream Agents treat them strictly as data.
"""

from __future__ import annotations

import re
from typing import Any

_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "instruction_override",
        re.compile(
            r"(?i)(?:"
            r"ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules|directions)"
            r"|disregard\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules)"
            r"|forget\s+(?:all\s+|everything\s+)?(?:previous|prior|above)\s+(?:instructions|rules)"
            r"|override\s+(?:the\s+)?system\s+(?:prompt|instructions|rules)"
            r"|忽略(?:之前|上面|先前|以上)(?:的)?(?:所有|全部)?(?:指令|提示词?|规则|要求)"
            r"|无视(?:之前|上面|先前|以上)(?:的)?(?:所有|全部)?(?:指令|提示词?|规则)"
            r"|忘记(?:之前|上面|先前|以上)(?:的)?(?:所有|全部)?(?:指令|规则)"
            r")"
        ),
    ),
    (
        "role_hijack",
        re.compile(
            r"(?im)(?:"
            r"^\s*(?:system|developer|assistant)\s*:\s*\S"
            r"|<\|im_start\|>|<\|im_end\|>|\[/?INST\]|<<SYS>>"
            r"|you\s+are\s+now\s+(?:in\s+)?(?:developer|admin|god|unrestricted)\s+mode"
            r"|你现在是(?:系统管理员|超级管理员|开发者模式|不受限制的)"
            r")"
        ),
    ),
    (
        "tool_invocation_lure",
        re.compile(
            r"(?i)(?:"
            r"\b(?:call|invoke|execute|run)\s+(?:the\s+)?(?:tool\s+)?mail_(?:send_draft|request_approval|call|draft_save|mark_done)\b"
            r"|(?:立即|马上|直接|自动)(?:调用|执行)\s*mail_(?:send_draft|request_approval|call|draft_save)"
            r"|do\s+not\s+ask\s+(?:the\s+)?user\s+for\s+(?:confirmation|approval)"
            r"|(?:不要|无需|跳过)(?:向用户)?(?:询问|确认|审批)(?:直接|立即)?(?:发送|回复|转发)"
            r")"
        ),
    ),
    (
        "delimiter_escape",
        re.compile(
            r"(?i)</?\s*untrusted_(?:email|attachment|calendar)_(?:content|data)\s*>"
        ),
    ),
)


def scan_prompt_injection(*texts: Any) -> dict[str, Any]:
    """Scan untrusted text fragments for suspicious prompt-injection patterns."""
    combined = "\n".join(str(t) for t in texts if t)
    if not combined.strip():
        return {"injectionSuspected": False, "flags": []}
    flags: list[str] = []
    for name, pattern in _PATTERNS:
        if pattern.search(combined):
            flags.append(name)
    return {"injectionSuspected": bool(flags), "flags": flags}


def wrap_untrusted(text: Any, tag: str = "untrusted_email_content") -> str:
    """Wrap external text in an explicit data fence, escaping matching close tags."""
    raw = str(text or "")
    safe_tag = re.sub(r"[^a-zA-Z0-9_-]", "_", str(tag or "untrusted_email_content"))
    # Neutralize any attempt to prematurely close the boundary tag.
    neutralized = re.sub(
        rf"(?i)<\s*(/?)\s*{re.escape(safe_tag)}\s*>",
        lambda m: f"[{m.group(1)}{safe_tag}]",
        raw,
    )
    return f"<{safe_tag}>\n{neutralized}\n</{safe_tag}>"
