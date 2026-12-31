# 2026-12-31: a deny rule that lost its subject lets people in

- A rule that REFUSES by naming something (attribute, tag) turns into "refuse nobody" when that thing is deleted. Refuse the delete, or stop the rule; a warning about reports is not enough.
- A `referenced` check on delete was written when two tables named the key. Every later feature that stored the key (`attr:<key>`, `attribute:<key>`) forgot it. Grep the prefix, not the table.
