import { runPiiMigration } from '../server/piiMigration.js'

const APPLY = process.argv.includes('--apply')

async function main() {
  if (!APPLY) {
    console.log('Dry run only. Review counts, take a database backup, then rerun with --apply.')
  }
  const { results } = await runPiiMigration({ apply: APPLY })
  for (const result of results) console.log(JSON.stringify(result))
}

main().catch((error) => {
  console.error('PII migration failed:', error.message)
  process.exitCode = 1
})
