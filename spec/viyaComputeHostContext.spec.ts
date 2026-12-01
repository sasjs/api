import { dispatchViya } from '../src/viya/dispatch.js'
import { EMULATED_CONTEXT_ID } from '../src/viya/compute.js'
import { createDriveService } from '../src/drive/service.js'
import { MemoryDriveStore } from '../src/drive/memory-store.js'
import type { Services } from '../src/host/dispatch.js'
import type { Subject } from '../src/identity/types.js'

const alice: Subject = { userId: 'alice', ownerId: 'a', clientId: 'app' }
const bob: Subject = { userId: 'bob', ownerId: 'b', clientId: 'app' }

it('passes only the authorized submitting caller and token to each concurrent job', async () => {
  const seen: Array<Record<string, unknown>> = []
  const services: Services = {
    drive: createDriveService(new MemoryDriveStore()),
    viya: {
      serverUrl: 'https://caller-context.invalid',
      execute: async (request) => {
        const subject: Subject | undefined = request.subject
        const token: string | undefined = request.token
        seen.push({ ...request, subject, token })
        return { log: '' }
      }
    }
  }
  const create = async (subject: Subject) => {
    const answer = await dispatchViya(
      services,
      'POST',
      `/compute/contexts/${EMULATED_CONTEXT_ID}/sessions`,
      { subject }
    )
    expect(answer.status).toBe(201)
    return (answer.body as { id: string }).id
  }
  const [a, b] = await Promise.all([create(alice), create(bob)])
  const submit = (session: string, subject: Subject, token: string) =>
    dispatchViya(services, 'POST', `/compute/sessions/${session}/jobs`, {
      subject,
      token,
      body: { code: '', subject: bob, token: 'forged' }
    })
  expect((await submit(a, bob, 'wrong')).status).toBe(404)
  const results = await Promise.all([
    submit(a, alice, 'alice-token'),
    submit(b, bob, 'bob-token')
  ])
  expect(results.map((answer) => answer.status)).toEqual([201, 201])
  expect(seen).toHaveLength(2)
  expect(seen).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        sessionId: a,
        subject: alice,
        token: 'alice-token'
      }),
      expect.objectContaining({
        sessionId: b,
        subject: bob,
        token: 'bob-token'
      })
    ])
  )
})
