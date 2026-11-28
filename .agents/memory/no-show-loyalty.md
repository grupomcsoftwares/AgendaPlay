---
name: Appointment loyalty handling
description: Product rules for points when appointments are cancelled, completed, or missed.
---

Points earned from a booking stay pending until the service is completed. Cancelling an appointment discards only that booking's pending earned points and returns its redeemed points, preserving the client's balance from other valid or completed bookings. An explicit barber action marks an in-progress appointment as `no_show` and zeros the client's aggregate loyalty balance.

**Why:** Points should reward a service that was actually completed. A client cancellation should not erase points from separate appointments, while a no-show explicitly resets the shared balance.

**How to apply:** Store earned points as pending at booking and credit them only in the transaction that changes the appointment to `completed`. On cancellation, restore points redeemed for that appointment and discard its pending earnings. Keep `no_show` terminal and unavailable to public cancel/reschedule flows; perform its status change, queue removal, and full balance reset in one transaction.