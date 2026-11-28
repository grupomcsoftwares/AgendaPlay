ALTER TABLE "appointments"
  ADD COLUMN IF NOT EXISTS "customer_rescheduled_at" timestamp with time zone;
