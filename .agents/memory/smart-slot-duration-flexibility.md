---
name: Smart-slot duration flexibility
description: Conditional five-minute service shortening in smart appointment scheduling.
---

In smart-slot mode, keep the configured service duration whenever any full-duration opening exists that day. Only when none exists may a selected slot use up to five minutes less, and only if the shorter interval fits without overlap or crossing lunch. Persist the actual shortened duration so queue timing matches. Never apply this flexibility outside smart-slot mode.

**Why:** The owner wants to reduce unusable gaps without shortening service time when a normal appointment slot is available.

**How to apply:** Keep availability choices and server-side booking validation aligned; recheck the full-day availability condition when saving, and use the saved actual duration for queue and completion timing.
