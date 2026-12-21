"""Cross-mail Knowledge Base entity index tests (Schema v21)."""

from __future__ import annotations

import sqlite3
import unittest
from pathlib import Path

from mail_core.protocol import MailCoreError
from mail_core.service import Service
from mail_core.store import MIGRATIONS, SCHEMA_VERSION, Store
from tests.support import install_test_crypto, seed_template_db, workspace_temporary_directory


class EntityIndexTests(unittest.TestCase):
    def setUp(self):
        install_test_crypto(self)
        self._tmp = workspace_temporary_directory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = Path(self._tmp.name)
        seed_template_db(self.tmp)
        self.service = Service(self.tmp)
        self.addCleanup(self.service.close)
        self.acc_a = self.service.dispatch(
            "account.add",
            {
                "address": "me@corp.example",
                "imapHost": "imap.corp.example",
                "username": "me@corp.example",
            },
        )["id"]
        self.acc_b = self.service.dispatch(
            "account.add",
            {
                "address": "other@corp.example",
                "imapHost": "imap.corp.example",
                "username": "other@corp.example",
            },
        )["id"]

    def _insert_message(
        self,
        *,
        account_id: str,
        uid: int,
        subject: str,
        from_addr: str,
        to_addr: str = "me@corp.example",
        date: str = "2026-12-10T10:00:00Z",
    ) -> str:
        self.service.store.insert_message(
            account_id=account_id,
            folder="INBOX",
            uidvalidity=1,
            uid=uid,
            message_id=f"<msg-{account_id}-{uid}@example.com>",
            subject=subject,
            from_addr=from_addr,
            to_addr=to_addr,
            date=date,
            snippet=subject,
            body_text=f"Body of {subject}",
        )
        row = self.service.store._conn.execute(
            "SELECT id FROM messages WHERE account_id = ? AND uid = ?",
            (account_id, uid),
        ).fetchone()
        return str(row["id"])

    def test_schema_v20_to_v21_migration_creates_entity_tables(self):
        self.assertGreaterEqual(SCHEMA_VERSION, 21)
        db_path = self.tmp / "v20.db"
        conn = sqlite3.connect(str(db_path))
        try:
            conn.execute("PRAGMA synchronous = OFF")
            for ver in range(1, 21):
                step = MIGRATIONS[ver]
                if callable(step):
                    step(conn)
                else:
                    conn.executescript(step)
            conn.execute("PRAGMA user_version = 20")
            conn.commit()
        finally:
            conn.close()

        store = Store(db_path)
        self.addCleanup(store.close)
        store.migrate()
        tables = {
            row[0]
            for row in store._conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        self.assertIn("entities", tables)
        self.assertIn("entity_mentions", tables)

    def test_summary_save_indexes_canonical_and_alias_entity_keys(self):
        m1 = self._insert_message(
            account_id=self.acc_a,
            uid=1,
            subject="Alpha 项目 Q4 报价",
            from_addr="Alice <alice@acme.example>",
        )
        m2 = self._insert_message(
            account_id=self.acc_a,
            uid=2,
            subject="Alpha 项目合同评审",
            from_addr="Bob <bob@acme.example>",
            date="2026-12-11T10:00:00Z",
        )

        # Canonical keys
        self.service.dispatch(
            "summary.save",
            {
                "messageId": m1,
                "category": "报价询价",
                "summary": "Acme 提交 Alpha 项目报价",
                "entities": {
                    "companies": ["Acme Corp"],
                    "projects": ["Project Alpha"],
                    "people": [{"name": "Alice Chen", "email": "alice@acme.example", "company": "Acme Corp"}],
                },
            },
        )
        # Legacy/alias keys (case-insensitive company merge)
        self.service.dispatch(
            "summary.save",
            {
                "messageId": m2,
                "category": "合同协议",
                "summary": "Acme 合同条款更新",
                "entities": {
                    "客户": ["acme corp"],
                    "项目": ["Project Alpha"],
                    "联系人": ["Bob <bob@acme.example>"],
                },
            },
        )

        listed = self.service.dispatch("entity.list", {})["entities"]
        companies = [e for e in listed if e["kind"] == "company"]
        projects = [e for e in listed if e["kind"] == "project"]
        people = [e for e in listed if e["kind"] == "person"]

        self.assertEqual(len(companies), 1)
        self.assertEqual(companies[0]["name"], "Acme Corp")
        self.assertEqual(companies[0]["messageCount"], 2)
        self.assertEqual(companies[0]["summaryCount"], 2)

        self.assertEqual(len(projects), 1)
        self.assertEqual(projects[0]["name"], "Project Alpha")
        self.assertEqual(projects[0]["messageCount"], 2)

        self.assertEqual(len(people), 2)

        # Detail endpoint aggregates messages & summaries
        detail = self.service.dispatch("entity.get", {"id": companies[0]["id"]})
        self.assertEqual(detail["entity"]["name"], "Acme Corp")
        self.assertEqual(len(detail["messages"]), 2)
        self.assertEqual(len(detail["summaries"]), 2)

    def test_rebuild_aggregates_contacts_and_preserves_manual_entities(self):
        m1 = self._insert_message(
            account_id=self.acc_a,
            uid=10,
            subject="合作推进",
            from_addr="Carol <carol@nova.example>",
        )
        m_other = self._insert_message(
            account_id=self.acc_b,
            uid=11,
            subject="另一账号往来",
            from_addr="Carol <carol@nova.example>",
        )
        self.service.dispatch(
            "contact.add",
            {
                "name": "Carol Lin",
                "email": "carol@nova.example",
                "company": "Nova Tech",
                "role": "VP",
            },
        )
        manual = self.service.dispatch(
            "entity.save",
            {
                "kind": "project",
                "name": "2027 战略合作",
                "aliases": ["Strategy 2027"],
                "notes": "重点跟进",
            },
        )["entity"]

        stats = self.service.dispatch("entity.rebuild", {})
        self.assertGreaterEqual(stats["entities"], 3)
        self.assertGreaterEqual(stats["contactsScanned"], 1)

        # Nova Tech should aggregate both messages across accounts, and accountId filters cleanly
        all_companies = self.service.dispatch("entity.list", {"kind": "company"})["entities"]
        nova = next(e for e in all_companies if e["name"] == "Nova Tech")
        self.assertEqual(nova["messageCount"], 2)

        acc_a_detail = self.service.dispatch(
            "entity.get", {"id": nova["id"], "accountId": self.acc_a}
        )
        self.assertEqual([m["id"] for m in acc_a_detail["messages"]], [m1])
        self.assertEqual(len(acc_a_detail["contacts"]), 1)
        self.assertEqual(acc_a_detail["contacts"][0]["email"], "carol@nova.example")

        # Manual entity survived rebuild intact
        reloaded_manual = self.service.dispatch("entity.get", {"id": manual["id"]})["entity"]
        self.assertEqual(reloaded_manual["aliases"], ["Strategy 2027"])
        self.assertEqual(reloaded_manual["notes"], "重点跟进")
        self.assertNotEqual(m_other, m1)

    def test_merge_update_and_remove_entity(self):
        m1 = self._insert_message(
            account_id=self.acc_a,
            uid=21,
            subject="报价 1",
            from_addr="a@x.example",
        )
        m2 = self._insert_message(
            account_id=self.acc_a,
            uid=22,
            subject="报价 2",
            from_addr="b@x.example",
        )
        self.service.dispatch(
            "summary.save",
            {
                "messageId": m1,
                "category": "报价询价",
                "summary": "s1",
                "entities": {"companies": ["星辰科技"]},
            },
        )
        self.service.dispatch(
            "summary.save",
            {
                "messageId": m2,
                "category": "报价询价",
                "summary": "s2",
                "entities": {"companies": ["星辰科技有限公司"]},
            },
        )
        companies = self.service.dispatch("entity.list", {"kind": "company"})["entities"]
        short_ent = next(e for e in companies if e["name"] == "星辰科技")
        full_ent = next(e for e in companies if e["name"] == "星辰科技有限公司")

        merged = self.service.dispatch(
            "entity.merge", {"sourceId": short_ent["id"], "targetId": full_ent["id"]}
        )["entity"]
        self.assertEqual(merged["id"], full_ent["id"])
        self.assertIn("星辰科技", merged["aliases"])

        detail = self.service.dispatch("entity.get", {"id": full_ent["id"]})
        self.assertEqual(len(detail["messages"]), 2)

        # Updating notes & deleting works
        updated = self.service.dispatch(
            "entity.save",
            {
                "id": full_ent["id"],
                "kind": "company",
                "name": "星辰科技有限公司",
                "notes": "核心供应商",
            },
        )["entity"]
        self.assertEqual(updated["notes"], "核心供应商")

        removed = self.service.dispatch("entity.remove", {"id": full_ent["id"]})
        self.assertEqual(removed, {"removed": True})
        with self.assertRaises(MailCoreError) as ctx:
            self.service.dispatch("entity.get", {"id": full_ent["id"]})
        self.assertEqual(ctx.exception.code, "NOT_FOUND")


if __name__ == "__main__":
    unittest.main()
