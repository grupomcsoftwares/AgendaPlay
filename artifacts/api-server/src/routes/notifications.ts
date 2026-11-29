import { Router, type IRouter } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, adminNotificationsTable } from "@workspace/db";
import { requireActiveAuth } from "../middleware/accountActive.js";
import {
  DeleteAdminNotificationParams,
  ListAdminNotificationsResponse,
  MarkAdminNotificationsReadBody,
  MarkAdminNotificationsReadResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/notifications", requireActiveAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId!;
  const notifications = await db
    .select()
    .from(adminNotificationsTable)
    .where(eq(adminNotificationsTable.userId, userId))
    .orderBy(desc(adminNotificationsTable.createdAt), desc(adminNotificationsTable.id));

  res.json(ListAdminNotificationsResponse.parse(notifications.map((notification) => ({
    ...notification,
    scheduledAt: notification.scheduledAt.toISOString(),
    createdAt: notification.createdAt.toISOString(),
    readAt: notification.readAt?.toISOString() ?? null,
  }))));
});

router.post("/notifications/read", requireActiveAuth, async (req, res): Promise<void> => {
  const parsed = MarkAdminNotificationsReadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const updated = await db
    .update(adminNotificationsTable)
    .set({ readAt: new Date() })
    .where(and(
      eq(adminNotificationsTable.userId, req.session.userId!),
      isNull(adminNotificationsTable.readAt),
    ))
    .returning({ id: adminNotificationsTable.id });

  res.json(MarkAdminNotificationsReadResponse.parse({ updated: updated.length }));
});

router.delete("/notifications/:id", requireActiveAuth, async (req, res): Promise<void> => {
  const params = DeleteAdminNotificationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [deleted] = await db
    .delete(adminNotificationsTable)
    .where(and(
      eq(adminNotificationsTable.id, params.data.id),
      eq(adminNotificationsTable.userId, req.session.userId!),
    ))
    .returning({ id: adminNotificationsTable.id });

  if (!deleted) {
    res.status(404).json({ error: "Aviso não encontrado." });
    return;
  }

  res.sendStatus(204);
});

export default router;
