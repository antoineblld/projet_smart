// Petit serveur local utilisé par Tableau.app : sert le dossier dist/ sur http://localhost:5199.
// Il ne répond qu'à cet ordinateur (localhost) et s'arrête tout seul quand l'app n'est plus ouverte.

import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const PORT = Number(process.env.PORT || 5199)
const IDLE_EXIT = process.argv.includes('--idle-exit')
const IDLE_MS = 15 * 60 * 1000

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

let lastPing = Date.now()

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname === '/__tableau/ping') {
    lastPing = Date.now()
    res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
    return res.end('ok')
  }
  let file = join(root, normalize(decodeURIComponent(url.pathname)))
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403)
    return res.end()
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html')
  } catch {
    file = join(root, 'index.html')
  }
  try {
    const body = await readFile(file)
    const ext = extname(file)
    res.writeHead(200, {
      'content-type': TYPES[ext] ?? 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    })
    res.end(body)
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Introuvable')
  }
})

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà utilisé.` : e)
  process.exit(1)
})

server.listen(PORT, 'localhost', () => console.log(`Tableau : http://localhost:${PORT}`))

if (IDLE_EXIT) {
  setInterval(() => {
    if (Date.now() - lastPing > IDLE_MS) process.exit(0)
  }, 60_000)
}
