/**
 * The estate answers the context a client asks for by default.
 *
 * A client that names no `contextName` asks for Viya's own default, so an estate
 * without it answers that client's first call "not found". Why that matters is
 * recorded once, on `JOB_EXECUTION_CONTEXT_NAME` in src/viya/compute.ts; this
 * spec pins the behaviour that comment describes.
 */
import { dispatchViya } from '../src/viya/dispatch.js'
import { createDriveService } from '../src/drive/service.js'
import { MemoryDriveStore } from '../src/drive/memory-store.js'
import {
  JOB_EXECUTION_CONTEXT_ID,
  JOB_EXECUTION_CONTEXT_NAME
} from '../src/viya/compute.js'
import type { Services } from '../src/host/dispatch.js'

const services: Services = {
  drive: createDriveService(new MemoryDriveStore())
}

describe('the context a client asks for by default', () => {
  it('is in the list under the name Viya uses', async () => {
    const response = await dispatchViya(
      services,
      'GET',
      '/compute/contexts?limit=10000'
    )

    const names = (
      response.body as { items: Array<{ name: string }> }
    ).items.map((item) => item.name)

    expect(names).toContain(JOB_EXECUTION_CONTEXT_NAME)
  })

  it('can be read by id, as a client that selected it does next', async () => {
    const response = await dispatchViya(
      services,
      'GET',
      `/compute/contexts/${JOB_EXECUTION_CONTEXT_ID}`
    )

    expect(response.status).toBe(200)
    expect((response.body as { name: string }).name).toBe(
      JOB_EXECUTION_CONTEXT_NAME
    )
  })

  it('can host a session, which is what the selection is for', async () => {
    const response = await dispatchViya(
      services,
      'POST',
      `/compute/contexts/${JOB_EXECUTION_CONTEXT_ID}/sessions`,
      { body: {} }
    )

    expect(response.status).toBe(201)
    expect(typeof (response.body as { id: string }).id).toBe('string')
  })
})
