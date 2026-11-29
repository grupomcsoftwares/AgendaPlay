import { index, integer, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const adminNotificationsTable = pgTable(
  "admin_notifications",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    type: text("type").notNull().default("appointment_cancelled"),
    appointmentId: integer("appointment_id").notNull(),
    clientName: text("client_name").notNull(),
    serviceName: text("service_name").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    cancelledBy: text("cancelled_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (table) => ({
    userCreatedIdx: index("admin_notifications_user_created_idx").on(table.userId, table.createdAt),
    appointmentTypeUnique: uniqueIndex("admin_notifications_appointment_type_uidx").on(table.appointmentId, table.type),
  }),
);

export type AdminNotification = typeof adminNotificationsTable.$inferSelect;
