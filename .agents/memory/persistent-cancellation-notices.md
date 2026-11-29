---
name: Persistent cancellation notices
description: Product behavior for durable cancellation alerts in the barber panel.
---

Cancellation alerts must remain in the barber's notification history instead of disappearing as short-lived toasts or push alerts. The bell pulses while there are unread cancellations; opening the history marks them read but does not remove them. Keep the notification until the barber explicitly removes it, and include the client, service, appointment time, and whether the client or barbershop cancelled.

**Why:** The user needs enough time to notice a cancellation and identify who cancelled, even when the panel is not open at that moment.

**How to apply:** Persist cancellation events server-side, scope queries and mutations to the authenticated barbershop, refresh the bell while the panel is open, retain read events until explicit deletion, and preserve the appointment details as a snapshot.
