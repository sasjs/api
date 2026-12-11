/**
 * The compute job-state long poll.
 *
 * `GET /compute/sessions/{}/jobs/{}/state` takes `_action=wait` and `wait` as
 * query parameters in the captured contract, and a client uses them as a cheap
 * long poll: hold the answer until the job leaves `running`, or the wait runs
 * out. Answering at once is a 200 saying "running", which a caller that trusts
 * the contract reads as a job that never finishes. The CLI's `run` suite waits
 * on this route, so the shape is not academic.
 */
import { dispatchViya } from '../src/viya/dispatch.js'
import { EMULATED_CONTEXT_ID } from '../src/viya/compute.js'
import { createDriveService } from '../src/drive/service.js'
import { MemoryDriveStore } from '../src/drive/memory-store.js'
import type { Services } from '../src/host/dispatch.js'
import type { ViyaRun } from '../src/viya/seed.js'

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Services whose engine finishes after `delayMs`, with `state` as its outcome. */
const servicesFinishing = (
  delayMs: number,
  state: ViyaRun['state'] = 'completed'
): Services => ({
  drive: createDriveService(new MemoryDriveStore()),
  viya: {
    serverUrl: `http://state-wait-${delayMs}-${state}.invalid`,
    execute: async () => {
      await sleep(delayMs)
      return { state, log: 'author', webout: '{}' }
    }
  }
})

/** Submits a job and returns the identifiers its state route needs. */
const submitted = async (services: Services) => {
  const session = await dispatchViya(
    services,
    'POST',
    `/compute/contexts/${EMULATED_CONTEXT_ID}/sessions`,
    { body: { environment: { autoExecLines: [] } } }
  )
  const sessionId = (session.body as { id: string }).id

  const job = await dispatchViya(
    services,
    'POST',
    `/compute/sessions/${sessionId}/jobs`,
    { body: { code: 'data work.a; x = 1; run;', name: 'wait', version: 2 } }
  )

  return { sessionId, jobId: (job.body as { id: string }).id }
}

const stateOf = (
  services: Services,
  ids: { sessionId: string; jobId: string },
  query?: Record<string, string>
) =>
  dispatchViya(
    services,
    'GET',
    `/compute/sessions/${ids.sessionId}/jobs/${ids.jobId}/state`,
    query ? { query } : {}
  )

const timed = async <T>(run: () => Promise<T>): Promise<[T, number]> => {
  const started = Date.now()
  const value = await run()

  return [value, Date.now() - started]
}

describe('a job state read without a wait', () => {
  it('answers the current state at once', async () => {
    const services = servicesFinishing(200)
    const ids = await submitted(services)

    const [answer, elapsed] = await timed(() => stateOf(services, ids))

    expect(answer.status).toBe(200)
    expect(answer.body).toBe('running')
    expect(elapsed).toBeLessThan(100)
  })

  it('ignores an `_action` that is not `wait`', async () => {
    const services = servicesFinishing(200)
    const ids = await submitted(services)

    const [answer, elapsed] = await timed(() =>
      stateOf(services, ids, { _action: 'execute', wait: '5' })
    )

    expect(answer.body).toBe('running')
    expect(elapsed).toBeLessThan(100)
  })

  it('ignores a wait that is not a positive number', async () => {
    const services = servicesFinishing(200)
    const ids = await submitted(services)

    for (const wait of ['0', '-1', 'soon', '']) {
      const [answer, elapsed] = await timed(() =>
        stateOf(services, ids, { _action: 'wait', wait })
      )

      expect(answer.body).toBe('running')
      expect(elapsed).toBeLessThan(100)
    }
  })
})

describe('a job state read with a wait', () => {
  it('holds the answer until the run finishes, and answers what it finished as', async () => {
    const services = servicesFinishing(150)
    const ids = await submitted(services)

    const [answer, elapsed] = await timed(() =>
      stateOf(services, ids, { _action: 'wait', wait: '5' })
    )

    expect(answer.status).toBe(200)
    expect(answer.body).toBe('completed')
    // held for the run, not for the whole wait
    expect(elapsed).toBeGreaterThanOrEqual(140)
    expect(elapsed).toBeLessThan(1000)
  })

  it('answers a failure as one, rather than holding for the full wait', async () => {
    const services = servicesFinishing(100, 'failed')
    const ids = await submitted(services)

    const [answer, elapsed] = await timed(() =>
      stateOf(services, ids, { _action: 'wait', wait: '30' })
    )

    expect(answer.body).toBe('failed')
    expect(elapsed).toBeLessThan(1000)
  })

  it('answers immediately when the job has already left `running`', async () => {
    const services = servicesFinishing(20)
    const ids = await submitted(services)
    await sleep(200)

    const [answer, elapsed] = await timed(() =>
      stateOf(services, ids, { _action: 'wait', wait: '5' })
    )

    expect(answer.body).toBe('completed')
    expect(elapsed).toBeLessThan(100)
  })

  it('accepts a wait larger than its own ceiling and still answers when the run ends', async () => {
    const services = servicesFinishing(80)
    const ids = await submitted(services)

    const [answer, elapsed] = await timed(() =>
      // Viya's ceiling is 300s; a request asking for more is capped, not refused
      stateOf(services, ids, { _action: 'wait', wait: '100000' })
    )

    expect(answer.body).toBe('completed')
    expect(elapsed).toBeLessThan(1000)
  })
})
