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
  // red in the schedule's history, which is where a failure gets noticed.
  // Every part has run either way; the body holds only counts.
  const ok = report.reconcile.ok && report.deliver.ok && report.forget.ok;
  return Response.json(report, {
    status: ok ? 200 : 500,
    headers: { "Cache-Control": "no-store" },
  });
}
