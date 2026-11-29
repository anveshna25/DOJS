import type { PrismaClient } from "@prisma/client";
import type { DispatchFn } from "../dispatch/redisDispatch";

export async function reconcilePendingTasks(
  prisma: PrismaClient,
  dispatch: DispatchFn,
): Promise<number> {
  const now = new Date();
  const dueTasks = await prisma.taskRun.findMany({
    where: {
      status: { in: ["READY", "RETRYING"] },
      OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }],
    },
    orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
    take: 200,
  });

  let reconciled = 0;
  for (const tr of dueTasks) {
    const ok = await dispatch({
      taskRunId: tr.id,
      queueName: tr.queueName,
      priority: tr.priority,
      attemptCount: tr.attemptCount,
    });
    if (ok) reconciled++;
  }
  return reconciled;
}
