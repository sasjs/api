import * as API from '../src/index.js'
import { EMULATED_CONTEXT_ID } from '../src/viya/compute.js'
import type { Services } from '../src/host/dispatch.js'
import type { ViyaRun } from '../src/viya/seed.js'

const createScope = API.createViyaComputeScope
const drive = () => API.createDriveService(new API.MemoryDriveStore())
const make = (scope?: API.ViyaComputeScope): Services => ({
  drive: drive(),
  viya: {
    serverUrl: 'https://scoped.invalid',
    ...(scope ? { computeScope: scope } : {})
  }
})
const create = async (services: Services) => {
  const response = await API.dispatchViya(
    services,
    'POST',
    `/compute/contexts/${EMULATED_CONTEXT_ID}/sessions`
  )
  expect(response.status).toBe(201)
  return (response.body as { id: string }).id
}
const state = (services: Services, id: string) =>
  API.dispatchViya(services, 'GET', `/compute/sessions/${id}/state`)

it('resets one explicitly isolated host scope without touching another scope or the default shared estate', async () => {
  const scope = createScope()
  const first = make(scope)
  const same = make(scope)
  const other = make(createScope())
  const shared = make()
  const a = await create(first)
  const b = await create(other)
  const c = await create(shared)
  expect((await state(same, a)).status).toBe(200)
  expect((await state(other, a)).status).toBe(404)
  expect((await state(make(), c)).status).toBe(200)
  scope.reset()
  expect((await state(first, a)).status).toBe(404)
  expect((await state(other, b)).status).toBe(200)
  expect((await state(shared, c)).status).toBe(200)
  const fresh = await create(first)
  expect((await state(same, fresh)).status).toBe(200)
})

it('cannot recover a blocked old job or its webout after reset even after it settles', async () => {
  const scope = createScope()
  const services = make(scope)
  let finish!: (run: ViyaRun) => void
  let done!: Promise<void>
  services.viya!.execute = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  services.viya!.onJob = (promise) => {
    done = promise
  }
  const id = await create(services)
  const response = await API.dispatchViya(
    services,
    'POST',
    `/compute/sessions/${id}/jobs`,
    { body: { code: 'old' } }
  )
  const job = (response.body as { id: string }).id
  expect(response.status).toBe(201)
  scope.reset()
  const fresh = await create(services)
  expect((await state(services, id)).status).toBe(404)
  finish({ log: 'old secret', webout: 'old secret' })
  await done
  for (const path of [
    `/compute/sessions/${id}/jobs/${job}`,
    `/compute/sessions/${id}/filerefs/_webout/content`
  ])
    expect((await API.dispatchViya(services, 'GET', path)).status).toBe(404)
  expect((await state(services, fresh)).status).toBe(200)
  expect(
    (
      await API.dispatchViya(
        services,
        'GET',
        `/compute/sessions/${fresh}/filerefs/_webout/content`
      )
    ).status
  ).toBe(404)
})
