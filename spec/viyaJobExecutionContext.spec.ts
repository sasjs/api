/**
 * The default compute context a client asks for when its config names none.
 *
 * On a real estate this is Viya's own `SAS Job Execution compute context`, and
 * `@sasjs/adapter` reaches for it first: its session manager lists the contexts
 * and selects by name. An estate without it answers the client's very first call
 * with "not found", and the client does not report that cleanly - it leaves its
 * context flag set and polls for a context that never arrives, with no request
 * outstanding, so the run hangs. Measured from the CLI's `run` suite, which hung
 * on exactly this for two minutes and then timed out.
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
