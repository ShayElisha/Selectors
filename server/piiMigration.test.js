import { beforeEach, describe, expect, it, vi } from 'vitest'

process.env.PII_ENCRYPTION_ENABLED = 'true'
process.env.PII_ENCRYPTION_KEYS = JSON.stringify({
  main: 'test-secret-key-with-at-least-32-characters',
})
process.env.PII_ENCRYPTION_ACTIVE_KEY_ID = 'main'

function fakeCollection(rows = []) {
  const col = {
    rows,
    find(filter = {}) {
      let out = rows.filter(
        (r) => !filter._id?.$gt || r._id > filter._id.$gt,
      )
      const cursor = {
        sort() {
          out = [...out].sort((a, b) => (a._id < b._id ? -1 : 1))
          return cursor
        },
        limit(n) {
          out = out.slice(0, n)
          return cursor
        },
        async toArray() {
          return out
        },
      }
      return cursor
    },
    async findOne(filter) {
      return rows.find((r) => r._id === filter._id) || null
    },
    async updateOne(filter, update, opts = {}) {
      let row = rows.find((r) => r._id === filter._id)
      if (!row && opts.upsert) {
        row = { _id: filter._id }
        rows.push(row)
      }
      if (row && update.$set) Object.assign(row, update.$set)
      return { acknowledged: true }
    },
    async insertOne(doc) {
      rows.push(doc)
      return { acknowledged: true }
    },
    async bulkWrite(ops) {
      for (const op of ops) {
        const row = rows.find((r) => r._id === op.updateOne.filter._id)
        if (!row) continue
        if (op.updateOne.update.$set) Object.assign(row, op.updateOne.update.$set)
        for (const key of Object.keys(op.updateOne.update.$unset || {})) {
          delete row[key]
        }
      }
      return { acknowledged: true }
    },
  }
  return col
}

let dbs
vi.mock('./db.js', () => ({
  operationalDbTargets: () => ['selectors'],
  getDb: async (target) => dbs[target],
}))

const { runPiiMigration, lastPiiMigrationRuns } = await import(
  './piiMigration.js'
)

describe('batched PII migration', () => {
  beforeEach(() => {
    dbs = {
      selectors: {
        collection(name) {
          this.cols ||= {}
          this.cols[name] ||= fakeCollection(
            name === 'workers'
              ? [
                  { _id: 1, email: 'a@example.com', phone: '0501234567' },
                  { _id: 2, email: 'b@example.com', phoneSealed: 'legacy' },
                  { _id: 3 },
                ]
              : name === 'audit_logs'
                ? [
                    {
                      _id: 1,
                      actor: { email: 'x@example.com', name: 'x' },
                      details: 'call 050-1234567 now',
                    },
                    { _id: 2, actor: { name: 'clean' }, details: 'ok' },
                  ]
                : [],
          )
          return this.cols[name]
        },
      },
    }
  })

  it('migrates in batches, records the run, and completes', async () => {
    const result = await runPiiMigration({ batchSize: 2 })
    expect(result.complete).toBe(true)
    expect(result.results[0]).toMatchObject({
      scannedWorkers: 3,
      changedWorkers: 2,
      scannedAudit: 2,
      changedAudit: 1,
      complete: true,
    })
    const workers = dbs.selectors.cols.workers.rows
    expect(workers[0].email).toMatch(/^enc:v2:main\./)
    expect(workers[0].emailLookup).toBeTruthy()
    expect(workers[1].phoneSealed).toBeUndefined()
    const audit = dbs.selectors.cols.audit_logs.rows
    expect(audit[0].actor.email).toBeUndefined()
    expect(audit[0].details).toContain('[redacted]')
    const runs = await lastPiiMigrationRuns()
    expect(runs[0].lastRun.complete).toBe(true)
    expect(runs[0].lastRun.changedWorkers).toBe(2)
  })

  it('is idempotent: a second pass changes nothing', async () => {
    await runPiiMigration({ batchSize: 2 })
    const second = await runPiiMigration({ batchSize: 2 })
    expect(second.complete).toBe(true)
    expect(second.results[0].changedWorkers).toBe(0)
    expect(second.results[0].changedAudit).toBe(0)
  })

  it('resumes from the cursor when the time budget runs out', async () => {
    let t = 0
    const first = await runPiiMigration({
      batchSize: 1,
      maxMs: 10,
      now: () => (t += 10),
    })
    expect(first.complete).toBe(false)
    const second = await runPiiMigration({ batchSize: 10 })
    expect(second.complete).toBe(true)
    const totalChanged =
      first.results[0].changedWorkers + second.results[0].changedWorkers
    expect(totalChanged).toBe(2)
  })
})
