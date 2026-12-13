"""Cross-mail entity index (company / project / person) for the Knowledge Base.

Pure standard library implementation.  Entities come from three sources:
1. Structured ``entities`` JSON saved alongside Agent summaries
   (``{"companies": [...], "projects": [...], "people": [...]}`` plus tolerant
   key aliases for legacy summaries).
2. Local address-book ``contacts`` (both person and company entries), matched
   against synced ``messages`` headers (``from_addr`` / ``to_addr`` / ``cc_addr``)
   so existing mailboxes get useful cross-mail entity aggregation immediately
   without extra LLM calls.
3. Manual user edits, aliases, and merges.
"""

from __future__ import annotations

import email.utils
import re
from typing import Any

ENTITY_KINDS = ("company", "project", "person")

_KIND_KEY_MAP: dict[str, str] = {
    # company aliases
    "company": "company",
    "companies": "company",
    "organization": "company",
    "organizations": "company",
    "org": "company",
    "orgs": "company",
    "client": "company",
    "clients": "company",
    "customer": "company",
    "customers": "company",
    "vendor": "company",
    "vendors": "company",
    "公司": "company",
    "企业": "company",
    "客户": "company",
    "供应商": "company",
    # project aliases
    "project": "project",
    "projects": "project",
    "deal": "project",
    "deals": "project",
    "topic": "project",
    "topics": "project",
    "initiative": "project",
    "initiatives": "project",
    "项目": "project",
    "合同": "project",
    # person aliases
    "person": "person",
    "people": "person",
    "persons": "person",
    "contact": "person",
    "contacts": "person",
    "member": "person",
    "members": "person",
    "人物": "person",
    "联系人": "person",
}

_WHITESPACE_RE = re.compile(r"\s+")
_EMAIL_IN_TEXT_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


def normalize_name(value: Any) -> str:
    """Collapse internal whitespace and strip outer quotes/punctuation."""
    text = str(value or "").strip().strip("\"'`<>")
    return _WHITESPACE_RE.sub(" ", text).strip()


def normalize_email(value: Any) -> str:
    raw = str(value or "").strip()
    if not raw:
        return ""
    _name, addr = email.utils.parseaddr(raw)
    candidate = (addr or raw).strip().lower()
    return candidate if "@" in candidate else ""


def normalize_entity_key(kind: str, name: str, email_addr: str = "") -> str:
    """Stable deduplication key within ``(kind, norm_key)``."""
    clean_email = normalize_email(email_addr)
    if kind == "person" and clean_email:
        return clean_email
    clean_name = normalize_name(name).casefold()
    return clean_name


def _coerce_items(raw_value: Any) -> list[dict[str, str]]:
    """Turn a string, dict, or list into normalized entity item dicts."""
    if raw_value is None:
        return []
    entries = raw_value if isinstance(raw_value, list) else [raw_value]
    results: list[dict[str, str]] = []
    for entry in entries:
        if isinstance(entry, str):
            raw = entry.strip()
            if not raw:
                continue
            parsed_name, parsed_addr = email.utils.parseaddr(raw)
            if "@" in parsed_addr and parsed_name:
                name = normalize_name(parsed_name)
                addr = normalize_email(parsed_addr)
            elif "@" in raw and " " not in raw:
                addr = normalize_email(raw)
                name = addr
            else:
                name = normalize_name(raw)
                addr = ""
            if name or addr:
                results.append({"name": name or addr, "email": addr, "company": ""})
        elif isinstance(entry, dict):
            name = normalize_name(
                entry.get("name")
                or entry.get("title")
                or entry.get("label")
                or entry.get("value")
                or ""
            )
            addr = normalize_email(entry.get("email") or entry.get("address") or "")
            company = normalize_name(entry.get("company") or entry.get("org") or "")
            if not name and addr:
                name = addr
            if name:
                results.append({"name": name, "email": addr, "company": company})
    return results


def extract_from_summary_entities(raw_entities: Any) -> list[dict[str, str]]:
    """Extract normalized ``[{kind, name, email, company}]`` from summary JSON."""
    if not isinstance(raw_entities, dict):
        return []
    extracted: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for raw_key, raw_value in raw_entities.items():
        key = str(raw_key or "").strip().lower()
        kind = _KIND_KEY_MAP.get(key)
        if not kind:
            continue
        for item in _coerce_items(raw_value):
            name = item["name"]
            addr = item["email"] if kind == "person" else ""
            company = item["company"] if kind != "company" else ""
            norm_key = normalize_entity_key(kind, name, addr)
            if not norm_key or (kind, norm_key) in seen:
                continue
            seen.add((kind, norm_key))
            extracted.append(
                {
                    "kind": kind,
                    "name": name,
                    "email": addr,
                    "company": company,
                }
            )
            if company and (kind != "company"):
                comp_key = normalize_entity_key("company", company)
                if comp_key and ("company", comp_key) not in seen:
                    seen.add(("company", comp_key))
                    extracted.append(
                        {
                            "kind": "company",
                            "name": company,
                            "email": "",
                            "company": "",
                        }
                    )
    return extracted


def index_summary_entities(store: Any, summary_row: dict, message_row: dict) -> int:
    """Index entities attached to one saved summary; returns mention count."""
    items = extract_from_summary_entities(summary_row.get("entities"))
    if not items:
        return 0
    message_id = str(message_row.get("id") or summary_row.get("messageId") or "")
    if not message_id:
        return 0
    summary_id = str(summary_row.get("id") or "")
    snippet = normalize_name(message_row.get("subject") or summary_row.get("summary") or "")[:160]
    created_at = str(summary_row.get("createdAt") or message_row.get("date") or "")
    count = 0
    for item in items:
        entity = store.upsert_entity(
            kind=item["kind"],
            name=item["name"],
            email=item["email"],
            company=item["company"],
            source="summary",
        )
        store.add_entity_mention(
            entity_id=entity["id"],
            message_id=message_id,
            summary_id=summary_id,
            source="summary",
            snippet=snippet,
            created_at=created_at or None,
        )
        count += 1
    return count


def _extract_header_emails(*headers: Any) -> set[str]:
    addresses: set[str] = set()
    for header in headers:
        text = str(header or "")
        if not text:
            continue
        for match in _EMAIL_IN_TEXT_RE.findall(text):
            addresses.add(match.lower())
    return addresses


def rebuild_entity_index(store: Any) -> dict[str, int]:
    """Rebuild automatic entities & mentions from all summaries and contacts.

    Manual entities, user-edited aliases/notes, and manual mentions are preserved.
    """
    store.clear_auto_entity_mentions()

    summaries_scanned = 0
    mentions_written = 0
    all_summaries = store.list_all_summaries_raw()
    for row in all_summaries:
        summaries_scanned += 1
        mentions_written += index_summary_entities(
            store,
            row,
            {"id": row["messageId"], "subject": row.get("subject", ""), "date": row.get("createdAt", "")},
        )

    contacts = store.list_contacts()
    contacts_scanned = len(contacts)
    contact_by_email: dict[str, dict[str, Any]] = {}
    person_entity_by_email: dict[str, str] = {}
    company_entity_by_name: dict[str, str] = {}

    for contact in contacts:
        addr = normalize_email(contact.get("email"))
        name = normalize_name(contact.get("name")) or addr
        company = normalize_name(contact.get("company"))
        if company:
            comp_key = normalize_entity_key("company", company)
            if comp_key and comp_key not in company_entity_by_name:
                comp_ent = store.upsert_entity(
                    kind="company",
                    name=company,
                    source="contact",
                )
                company_entity_by_name[comp_key] = comp_ent["id"]
        if addr and name:
            person_ent = store.upsert_entity(
                kind="person",
                name=name,
                email=addr,
                company=company,
                source="contact",
            )
            person_entity_by_email[addr] = person_ent["id"]
            contact_by_email[addr] = {
                "personId": person_ent["id"],
                "companyId": company_entity_by_name.get(normalize_entity_key("company", company), "")
                if company
                else "",
            }

    if contact_by_email:
        for msg in store.iter_message_headers():
            addrs = _extract_header_emails(
                msg.get("fromAddr"), msg.get("toAddr"), msg.get("ccAddr")
            )
            matched_entities: set[str] = set()
            for addr in addrs:
                info = contact_by_email.get(addr)
                if not info:
                    continue
                if info["personId"]:
                    matched_entities.add(info["personId"])
                if info["companyId"]:
                    matched_entities.add(info["companyId"])
            if not matched_entities:
                continue
            snippet = normalize_name(msg.get("subject") or "")[:160]
            msg_date = str(msg.get("date") or "") or None
            for ent_id in matched_entities:
                store.add_entity_mention(
                    entity_id=ent_id,
                    message_id=msg["id"],
                    summary_id="",
                    source="contact",
                    snippet=snippet,
                    created_at=msg_date,
                )
                mentions_written += 1

    store.prune_orphan_auto_entities()
    entity_total = store.count_entities()
    return {
        "entities": entity_total,
        "mentions": mentions_written,
        "summariesScanned": summaries_scanned,
        "contactsScanned": contacts_scanned,
    }
