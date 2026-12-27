import { getDb, operationalDbTargets } from './db.js'
import { notifyOpsAlert } from './alerts.js'
import { lastPiiMigrationRuns } from './piiMigration.js'

/**
 * Daily self-check run by cron: verifies every operational database answers
 * and counts background jobs that died in the last day. Problems are logged
 * with an ALERT prefix so they stand out in Vercel runtime logs, and the
 * summary is returned to the cron caller. Counts only, no personal data.
 */
export async function runHealthCheck() {
  const targets = []
  let ok = true
  for (const target of operationalDbTargets()) {
    try {
      const db = await getDb(target)
      await db.command({ ping: 1 })
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
      const deadJobs = await db
        .collection('background_jobs')
        .countDocuments({ status: 'dead', failedAt: { $gte: since } })
      if (deadJobs > 0) {
        ok = false
        console.error(
          `ALERT [health-check] ${deadJobs} background job(s) died in ${target} in the last 24h`,
        )
      }
      targets.push({ target, db: 'ok', deadJobs })
    } catch (error) {
      ok = false
      console.error(
        `ALERT [health-check] database ${target} unreachable:`,
        String(error?.message || error).slice(0, 300),
      )
      targets.push({ target, db: 'error', deadJobs: null })
    }
  }
  // PII migration must record a run at least every 48h; a missing or stale
  // record means the cron is not running or not finishing.
  const piiMigration = await lastPiiMigrationRuns().catch(() => [])
  for (const { target, lastRun } of piiMigration) {
    const ageMs = lastRun?.finishedAt
      ? Date.now() - new Date(lastRun.finishedAt).getTime()
      : Infinity
    if (ageMs > 48 * 60 * 60 * 1000) {
      ok = false
      console.error(
        `ALERT [health-check] no PII migration run recorded for ${target} in 48h`,
      )
    }
  }
  const piiSummary = piiMigration.map(({ target, lastRun }) => ({
    target,
    lastRunAt: lastRun?.finishedAt || null,
    complete: Boolean(lastRun?.complete),
    changedWorkers: lastRun?.changedWorkers ?? null,
    changedAudit: lastRun?.changedAudit ?? null,
  }))
  console.log(`[health-check] piiMigration ${JSON.stringify(piiSummary)}`)
  if (ok) {
    console.log('[health-check] all databases ok, no dead jobs')
  } else {
    await notifyOpsAlert(
      'health-check',
      'בדיקת הבריאות היומית נכשלה',
      targets.map(
        (t) => `${t.target}: db=${t.db}, deadJobs=${t.deadJobs ?? 'unknown'}`,
      ),
    )
  }
  return { ok, targets, piiMigration: piiSummary }
}
