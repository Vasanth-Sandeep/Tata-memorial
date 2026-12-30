// Puts the sample data back to the start. Stop the app first. The old database is moved to data/backups, not deleted.
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
if (process.env.DEMO === 'off') { console.error('Refusing to reset: DEMO is off.'); process.exit(1) }
const f = path.join(import.meta.dirname, '..', 'data', 'hospital.db'), dir = path.join(path.dirname(f), 'backups')
if (existsSync(f)) try {
  const d = new DatabaseSync(f); d.exec('PRAGMA journal_mode = DELETE'); d.close()
  mkdirSync(dir, { recursive: true }); const to = path.join(dir, `hospital-${new Date().toISOString().replace(/[:.]/g, '-')}.db`)
  renameSync(f, to); for (const s of ['-wal', '-shm']) rmSync(f + s, { force: true })
  console.log(`Old data moved to ${to}`)
} catch { console.error('The database is in use. Stop the app, then run this again.'); process.exit(1) }
console.log('Start the app to create fresh sample data.')
