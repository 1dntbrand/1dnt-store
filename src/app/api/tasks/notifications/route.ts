import { after } from "next/server";
import {
  reportScheduledFailure,
  type ScheduledPart,
} from "@/server/alerts/failure-alerts";
import {
  isAuthorizedSchedule,
  runScheduledTasks,
} from "@/server/orders/scheduled-tasks";

// The Vercel schedule calls this (vercel.json, "schedules"): it retries due
// notifications, reconciles stale pending orders and forgets old contacts.
// The route is public, so CRON_SECRET is checked before anything else.
export async function GET(request: Request) {
  if (
    !isAuthorizedSchedule(
      request.headers.get("authorization"),
      process.env.CRON_SECRET,
    )
  ) {
    return Response.json(
      { ok: false },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const report = await runScheduledTasks();
  // A failed part answers 500: Vercel does not retry a run, but marks it
  // red in the schedule's history, and the developer's chat hears of it.
  // Every part has run either way; the body holds only counts.
  const parts: ScheduledPart[] = ["reconcile", "deliver", "forget"];
  const failed = parts.filter((part) => !report[part].ok);
  if (failed.length > 0) after(() => reportScheduledFailure(failed));
  return Response.json(report, {
    status: failed.length === 0 ? 200 : 500,
    headers: { "Cache-Control": "no-store" },
  });
}
