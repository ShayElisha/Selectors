import { getDb, operationalDbTargets } from './db.js'
import { assertPiiEncryptionConfigured, sealWorkerPii } from './piiCrypto.js'

const EMAIL_RE = /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g
const PHONE_RE = /(?<!\w)\+?\d[\d\s().-]{7,}\d(?!\w)/g
const PRIVATE_KEYS = new Set([
  'email',
  'phone',
  'managerNotes',
  'phoneSealed',
  'phoneLookup',
  'emailLookup',
])

const WORKER_FIELDS = [
  'email',
  'phone',
  'managerNotes',
  'city',
  'address',
  'apartment',
  'emailLookup',
  'phoneLookup',
]

export function scrubAuditValue(value) {
  if (Array.isArray(value)) return value.map(scrubAuditValue)
  if (!value || typeof value !== 'object') {
    return typeof value === 'string'
      ? value.replace(EMAIL_RE, '[redacted]').replace(PHONE_RE, '[redacted]')
      : value
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !PRIVATE_KEYS.has(key))
      .map(([key, child]) => [key, scrubAuditValue(child)]),
  )
}

function workerUpdate(worker) {
  const sealed = sealWorkerPii(worker)
  const set = {}
  for (const field of WORKER_FIELDS) {
    if (sealed[field] !== worker[field]) set[field] = sealed[field]
  }
  if (!Object.keys(set).length && !worker.phoneSealed) return null
  return {
    updateOne: {
      filter: { _id: worker._id },
      update: {
        ...(Object.keys(set).length ? { $set: set } : {}),
        ...(worker.phoneSealed ? { $unset: { phoneSealed: '' } } : {}),
      },
    },
  }
}

function auditUpdate(entry) {
  const actor = scrubAuditValue(entry.actor)
  const before = scrubAuditValue(entry.before)
  const after = scrubAuditValue(entry.after)
  const details =
    typeof entry.details === 'string'
      ? entry.details.replace(EMAIL_RE, '[redacted]').replace(PHONE_RE, '[redacted]')
      : entry.details
  const set = {}
  if (JSON.stringify(actor) !== JSON.stringify(entry.actor)) set.actor = actor
  if (JSON.stringify(before) !== JSON.stringify(entry.before)) set.before = before
  if (JSON.stringify(after) !== JSON.stringify(entry.after)) set.after = after
  if (details !== entry.details) set.details = details
  if (!Object.keys(set).length) return null
  return { updateOne: { filter: { _id: entry._id }, update: { $set: set } } }
}

const PHASES = [
  {
    name: 'workers',
    collection: 'workers',
    projection: Object.fromEntries([
      ...WORKER_FIELDS.map((f) => [f, 1]),
      ['phoneSealed', 1],
    ]),
    makeUpdate: workerUpdate,
    scannedKey: 'scannedWorkers',
    changedKey: 'changedWorkers',
  },
  {
    name: 'audit',
    collection: 'audit_logs',
    projection: { actor: 1, before: 1, after: 1, details: 1 },
    makeUpdate: auditUpdate,
    scannedKey: 'scannedAudit',
    changedKey: 'changedAudit',
  },
]

/**
 * Batched, resumable PII migration.
 *
 * A full scan of every worker and audit row does not fit in one serverless
 * invocation (60s on Vercel), so each run works until a time budget, in
 * _id-ordered batches with bulk writes, persisting a cursor per target in
 * `pii_migration_state`. The next run resumes where the previous stopped;
 * when both phases finish, the cursor resets so the next daily run starts
 * a fresh pass (new plaintext can appear any time). Every run is recorded
 * in `pii_migration_runs` with counts only, so completion is verifiable
 * from the database itself, not from runtime logs.
 */
export async function runPiiMigration({
  apply = true,
  maxMs = 40_000,
  batchSize = 200,
  now = () => Date.now(),
} = {}) {
  if (!assertPiiEncryptionConfigured()) {
    throw new Error('Configure a 32+ character active PII encryption key before migration')
  }
  const startedAt = now()
  const deadline = startedAt + maxMs
  const results = []
  let allComplete = true

  for (const target of operationalDbTargets()) {
    const db = await getDb(target)
    const stateCol = db.collection('pii_migration_state')
    const state =
      (await stateCol.findOne({ _id: target })) ||
      { _id: target, phase: 'workers', lastId: null }
    const counts = {
      target,
      scannedWorkers: 0,
      changedWorkers: 0,
      scannedAudit: 0,
      changedAudit: 0,
      complete: false,
    }

    let phaseIndex = PHASES.findIndex((p) => p.name === state.phase)
    if (phaseIndex < 0) phaseIndex = 0
    let lastId = state.lastId ?? null

    while (phaseIndex < PHASES.length) {
      const phase = PHASES[phaseIndex]
      const col = db.collection(phase.collection)
      let phaseDone = false
      while (!phaseDone) {
        const filter = lastId == null ? {} : { _id: { $gt: lastId } }
        const rows = await col
          .find(filter, { projection: phase.projection })
          .sort({ _id: 1 })
          .limit(batchSize)
          .toArray()
        if (!rows.length) {
          phaseDone = true
          break
        }
        const updates = []
        for (const row of rows) {
          counts[phase.scannedKey] += 1
          const update = phase.makeUpdate(row)
          if (update) {
            counts[phase.changedKey] += 1
            updates.push(update)
          }
        }
        if (apply && updates.length) {
          await col.bulkWrite(updates, { ordered: false })
        }
        lastId = rows[rows.length - 1]._id
        if (rows.length < batchSize) phaseDone = true
        if (apply) {
          await stateCol.updateOne(
            { _id: target },
            {
              $set: {
                phase: phase.name,
                lastId,
                updatedAt: new Date(now()),
              },
            },
            { upsert: true },
          )
        }
        if (!phaseDone && now() >= deadline) break
      }
      if (!phaseDone) break
      phaseIndex += 1
      lastId = null
      if (apply && phaseIndex < PHASES.length) {
        await stateCol.updateOne(
          { _id: target },
          {
            $set: {
              phase: PHASES[phaseIndex].name,
              lastId: null,
              updatedAt: new Date(now()),
            },
          },
          { upsert: true },
        )
      }
      if (now() >= deadline && phaseIndex < PHASES.length) break
    }

    counts.complete = phaseIndex >= PHASES.length
    if (!counts.complete) allComplete = false
    if (apply && counts.complete) {
      // Fresh pass next run.
      await stateCol.updateOne(
        { _id: target },
        {
          $set: {
            phase: 'workers',
            lastId: null,
            lastCompleteAt: new Date(now()),
            updatedAt: new Date(now()),
          },
        },
        { upsert: true },
      )
    }
    results.push(counts)

    if (apply) {
      await db.collection('pii_migration_runs').insertOne({
        startedAt: new Date(startedAt),
        finishedAt: new Date(now()),
        durationMs: now() - startedAt,
        ...counts,
      })
    }
    if (now() >= deadline) {
      // Remaining targets wait for the next run; mark the run incomplete.
      const remaining = operationalDbTargets().slice(results.length)
      for (const rest of remaining) {
        results.push({
          target: rest,
          scannedWorkers: 0,
          changedWorkers: 0,
          scannedAudit: 0,
          changedAudit: 0,
          complete: false,
          skipped: true,
        })
      }
      if (remaining.length) allComplete = false
      break
    }
  }

  return { apply, complete: allComplete, durationMs: now() - startedAt, results }
}

/** Latest recorded migration run per target, counts only. */
export async function lastPiiMigrationRuns() {
  const out = []
  for (const target of operationalDbTargets()) {
    try {
      const db = await getDb(target)
      const run = await db
        .collection('pii_migration_runs')
        .find({})
        .sort({ finishedAt: -1 })
        .limit(1)
        .toArray()
      out.push({ target, lastRun: run[0] || null })
    } catch {
      out.push({ target, lastRun: null, error: true })
    }
  }
  return out
}
