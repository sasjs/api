import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dispatchViya } from '../src/viya/dispatch.js'
import { createDriveService } from '../src/drive/service.js'
import { MemoryDriveStore } from '../src/drive/memory-store.js'

it.each([
  'SASjs Mock context',
  'sasjs cli compute context',
  'Compute Reusable'
])(
  'creates a real adapter session for the named context %s over loopback HTTP',
  async (contextName) => {
    const SASjs = require('@sasjs/adapter/node').default
    const services = { drive: createDriveService(new MemoryDriveStore()) }
    const requests: string[] = []
    const server = createServer(async (req, res) => {
      const url = new URL(req.url!, 'http://127.0.0.1')
      requests.push(`${req.method} ${url.pathname}${url.search}`)
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(Buffer.from(chunk))
      const raw = Buffer.concat(chunks).toString()
      const answer = await dispatchViya(services, req.method!, url.pathname, {
        query: Object.fromEntries(url.searchParams),
        body: raw ? JSON.parse(raw) : undefined
      })
      res.writeHead(answer.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(answer.body))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const port = (server.address() as AddressInfo).port
      const adapter = new SASjs({
        serverUrl: `http://127.0.0.1:${port}`,
        serverType: 'SASVIYA',
        contextName
      })
      const found = await adapter.getComputeContextByName(contextName)
      expect(found.name).toBe(contextName)
      const session =
        await adapter.sasViyaApiClient.sessionManager.createAndWaitForSession()
      expect(session.state).toBe('idle')
      expect(session.id).toMatch(/^[0-9a-f-]{36}$/)
      expect(requests).toContain('GET /compute/contexts?limit=10000')
      expect(requests).toContain(`POST /compute/contexts/${found.id}/sessions`)
      const state = await fetch(
        `http://127.0.0.1:${port}/compute/sessions/${session.id}/state`
      )
      expect(state.status).toBe(200)
      expect(await state.json()).toBe('idle')
      await adapter.sasViyaApiClient.sessionManager.clearSession(session.id)
      const deleted = await fetch(
        `http://127.0.0.1:${port}/compute/sessions/${session.id}/state`
      )
      expect(deleted.status).toBe(404)
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      )
    }
  }
)
