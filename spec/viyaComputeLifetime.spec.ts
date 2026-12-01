import { dispatchViya } from '../src/viya/dispatch.js'
import { EMULATED_CONTEXT_ID } from '../src/viya/compute.js'
import { createDriveService } from '../src/drive/service.js'
import { MemoryDriveStore } from '../src/drive/memory-store.js'
import type { Services } from '../src/host/dispatch.js'
import type { ViyaRun } from '../src/viya/seed.js'

it('observes a rejected executor after its failure is recorded without rejecting the lifetime', async () => {
  let reject!: (error: Error) => void
  let observed!: Promise<void>
  const services: Services = {
    drive: createDriveService(new MemoryDriveStore()),
    viya: {
      serverUrl: 'https://lifetime-failure.invalid',
      execute: () =>
        new Promise((_resolve, fail) => {
          reject = fail
        }),
      onJob: (promise) => {
        observed = promise
      }
    }
  }
  const created = await dispatchViya(
    services,
    'POST',
    `/compute/contexts/${EMULATED_CONTEXT_ID}/sessions`
  )
  const session = (created.body as { id: string }).id
  const response = await dispatchViya(
    services,
    'POST',
    `/compute/sessions/${session}/jobs`
  )
  const job = (response.body as { id: string }).id
  reject(new Error('engine failed'))
  await expect(observed).resolves.toBeUndefined()
  expect(
    (
      await dispatchViya(
        services,
        'GET',
        `/compute/sessions/${session}/jobs/${job}/state`
      )
    ).body
  ).toBe('failed')
})

it('gives the host a per-submission completion promise that settles after the job record', async () => {
  let finish!: (value: ViyaRun) => void
  let observed: Promise<void> | undefined
  const services: Services = {
    drive: createDriveService(new MemoryDriveStore()),
    viya: {
      serverUrl: 'https://lifetime.invalid',
      execute: () =>
        new Promise((resolve) => {
          finish = resolve
        }),
      onJob: (done: Promise<void>) => {
        observed = done
      }
    }
  }
  const created = await dispatchViya(
    services,
    'POST',
    `/compute/contexts/${EMULATED_CONTEXT_ID}/sessions`
  )
  const session = (created.body as { id: string }).id
  const response = await dispatchViya(
    services,
    'POST',
    `/compute/sessions/${session}/jobs`,
    { body: { code: '' } }
  )
  const job = (response.body as { id: string }).id
  expect(response.status).toBe(201)
  expect(observed).toBeDefined()
  let settled = false
  observed!.then(() => {
    settled = true
  })
  await Promise.resolve()
  expect(settled).toBe(false)
  finish({ log: 'finished', webout: 'result' })
  await observed
  expect(
    (
      await dispatchViya(
        services,
        'GET',
        `/compute/sessions/${session}/jobs/${job}/state`
      )
    ).body
  ).toBe('completed')
  expect(
    (
      await dispatchViya(
        services,
        'GET',
        `/compute/sessions/${session}/filerefs/_webout/content`
      )
    ).contents
  ).toBe('result')
})
