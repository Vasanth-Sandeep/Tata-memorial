import express from 'express'
import { createServer } from 'node:http'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { app } from './app.ts'
import { seed, DEMO } from './seed.ts'
import { startIcu } from './icu.ts'

const root = path.join(import.meta.dirname, '..'), prod = process.argv.includes('--production')
seed(); setInterval(seed, 600_000); startIcu()
const server = createServer(app)
if (prod) {
  const dist = path.join(root, 'dist')
  if (!existsSync(dist)) { console.error('Run "npm run build" first.'); process.exit(1) }
  app.use(express.static(dist)); app.use((_q, r) => r.sendFile(path.join(dist, 'index.html')))
} else {
  const { createServer: vite } = await import('vite')
  app.use((await vite({ root, server: { middlewareMode: true, hmr: { server } }, appType: 'spa' })).middlewares)
}
const port = Number(process.env.PORT ?? 4280)
server.listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`DvAIc is running at http://localhost:${port}${DEMO ? ' (demo mode, sample data)' : ''}`))
