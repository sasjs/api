import { dispatchViya } from '../src/viya/dispatch.js'
import { EMULATED_CONTEXT_ID } from '../src/viya/compute.js'
import { createDriveService } from '../src/drive/service.js'
import { MemoryDriveStore } from '../src/drive/memory-store.js'
import { createViyaComputeScope } from '../src/viya/sessions.js'
import type { Services } from '../src/host/dispatch.js'

const subject = { userId: 'alice', clientId: 'app' }
const token = 'sensitive-token'

const setup = async (viya: NonNullable<Services['viya']>) => {
  const services: Services = {
    drive: createDriveService(new MemoryDriveStore()),
    viya: { computeScope: createViyaComputeScope(), ...viya }
  }
  const session = await dispatchViya(
    services,
    'POST',
    `/compute/contexts/${EMULATED_CONTEXT_ID}/sessions`,
    { subject }
  )
  expect(session.status).toBe(201)
  const path = `/compute/sessions/${(session.body as { id: string }).id}/jobs`
  return { services, path }
}

it.each([
  ['null name', { name: null }],
  ['numeric name', { name: 42 }],
  ['null variables', { variables: null }],
  ['array variables', { variables: [] }],
  ['nested variable', { variables: { x: {} } }]
])(
  'rejects %s before allocating a job or invoking the executor',
  async (_label, body) => {
    const execute = jest.fn(async () => ({ log: '' }))
    const { services, path } = await setup({ execute })
    const response = await dispatchViya(services, 'POST', path, {
      subject,
      body
    })
    expect(response.status).toBe(400)
    expect(execute).not.toHaveBeenCalled()
    const valid = await dispatchViya(services, 'POST', path, {
      subject,
      body: {}
    })
    expect((valid.body as { id: string }).id).toMatch(/-job0000$/)
  }
)

// Viya hands a job its variables as macro variables, which are text. The
// adapter still puts JSON numbers on the wire for Compute (the estate capture
// records `_DEBUG` as a number, answered 201), so scalars are accepted and the
// executor is given strings.
it.each([
  [
    'debug flag',
    { _program: '/app/services/a', _DEBUG: 131 },
    { _program: '/app/services/a', _DEBUG: '131' }
  ],
  [
    'uploaded table count',
    {
      _program: '/app/services/a',
      _webin_file_count: 1,
      _webin_fileuri1: '/files/files/x',
      _webin_name1: 'input'
    },
    {
      _program: '/app/services/a',
      _webin_file_count: '1',
      _webin_fileuri1: '/files/files/x',
      _webin_name1: 'input'
    }
  ],
  [
    'chunked table count',
    { sasjs1data0: 2, sasjs1data1: 'a,', sasjs1data2: 'b' },
    { sasjs1data0: '2', sasjs1data1: 'a,', sasjs1data2: 'b' }
  ],
  // `_DEBUG` is not only a number: Viya takes a keyword or a comma-separated
  // list of them, so the text is delivered exactly as it was sent
  [
    'keyword debug list',
    { _DEBUG: 'log,results', _debug: ' Log ' },
    { _DEBUG: 'log,results', _debug: ' Log ' }
  ],
  ['decimal', { x: 1.5 }, { x: '1.5' }],
  ['boolean flag', { on: true, off: false }, { on: 'true', off: 'false' }],
  ['unset variable', { x: null }, { x: '' }],
  ['empty string', { x: '' }, { x: '' }]
])('hands the executor text for a %s', async (_label, variables, expected) => {
  const execute = jest.fn(async (_request: unknown) => ({ log: '' }))
  const { services, path } = await setup({ execute })
  const sent = JSON.parse(JSON.stringify(variables))
  const response = await dispatchViya(services, 'POST', path, {
    subject,
    body: { code: [''], variables: sent }
  })
  expect(response.status).toBe(201)
  const received = (
    execute.mock.calls[0][0] as { variables: Record<string, unknown> }
  ).variables
  expect(received).toEqual(expected)
  // the caller's own object is left as it was sent
  expect(sent).toEqual(variables)
})

it('keeps a variable named __proto__ as an ordinary text value', async () => {
  const execute = jest.fn(async (_request: unknown) => ({ log: '' }))
  const { services, path } = await setup({ execute })
  const response = await dispatchViya(services, 'POST', path, {
    subject,
    body: { variables: JSON.parse('{"__proto__": 1, "x": "y"}') }
  })
  expect(response.status).toBe(201)
  const received = (
    execute.mock.calls[0][0] as { variables: Record<string, unknown> }
  ).variables
  expect(Object.keys(received).sort()).toEqual(['__proto__', 'x'])
  expect(Object.getOwnPropertyDescriptor(received, '__proto__')?.value).toBe(
    '1'
  )
  expect(({} as Record<string, unknown>).x).toBeUndefined()
})

it.each([
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['array', ['a']],
  ['nested object', { a: 1 }]
])(
  'rejects a %s variable value before invoking the executor',
  async (_label, value) => {
    const execute = jest.fn(async () => ({ log: '' }))
    const { services, path } = await setup({ execute })
    const response = await dispatchViya(services, 'POST', path, {
      subject,
      body: { variables: { x: value } }
    })
    expect(response.status).toBe(400)
    expect(execute).not.toHaveBeenCalled()
  }
)

it('preserves legacy void-observer callbacks that return a value', async () => {
  const events: Promise<void>[] = []
  const { services, path } = await setup({
    execute: async () => ({ log: 'ok' }),
    onJob: (done) => events.push(done)
  })
  expect((await dispatchViya(services, 'POST', path, { subject })).status).toBe(
    201
  )
  await events[0]
})

it('reset hides the job but does not prevent a late host side effect', async () => {
  let finish!: () => void
  let done!: Promise<void>
  let hostWrites = 0
  const scope = createViyaComputeScope()
  const { services, path } = await setup({
    computeScope: scope,
    execute: () =>
      new Promise((resolve) => {
        finish = () => {
          hostWrites++
          resolve({ log: 'late' })
        }
      }),
    onJob: (promise) => {
      done = promise
    }
  })
  const response = await dispatchViya(services, 'POST', path, { subject })
  const job = (response.body as { id: string }).id
  scope.reset()
  finish()
  await done
  expect(hostWrites).toBe(1)
  expect(
    (await dispatchViya(services, 'GET', `${path}/${job}/state`, { subject }))
      .status
  ).toBe(404)
})

it('still settles the completion promise for a pathological thrown value', async () => {
  let done!: Promise<void>
  const error = Object.defineProperty({}, 'message', {
    get() {
      throw new Error('bad getter')
    }
  })
  const { services, path } = await setup({
    execute: async () => {
      throw error
    },
    onJob: (promise) => {
      done = promise
    }
  })
  const response = await dispatchViya(services, 'POST', path, { subject })
  expect(response.status).toBe(201)
  await expect(done).resolves.toBeUndefined()
  const job = (response.body as { id: string }).id
  expect(
    (await dispatchViya(services, 'GET', `${path}/${job}/state`, { subject }))
      .body
  ).toBe('failed')
})

it('preserves tokenless legacy executor diagnostics', async () => {
  let done!: Promise<void>
  const { services, path } = await setup({
    execute: async () => {
      throw new Error('host unavailable')
    },
    onJob: (promise) => {
      done = promise
    }
  })
  const response = await dispatchViya(services, 'POST', path, { subject })
  await done
  const job = (response.body as { id: string }).id
  const log = await dispatchViya(
    services,
    'GET',
    `${path}/${job}/log/content`,
    { subject }
  )
  expect(log.body).toMatchObject({
    items: [{ line: 'ERROR: host unavailable' }]
  })
})

it('does not trust a subject or token in the body', async () => {
  const execute = jest.fn(async () => ({ log: '' }))
  const { services, path } = await setup({ execute })
  const response = await dispatchViya(services, 'POST', path, {
    token,
    body: { subject, token }
  })
  expect(response.status).toBe(401)
  expect(execute).not.toHaveBeenCalled()
})

it('handles an actual asynchronous observer rejection', async () => {
  const { services, path } = await setup({
    execute: async () => ({ log: 'ok' }),
    onJob: async () => {
      throw new Error('async observer failure')
    }
  })
  expect((await dispatchViya(services, 'POST', path, { subject })).status).toBe(
    201
  )
  await new Promise((resolve) => setImmediate(resolve))
})

it('observes a rejecting asynchronous completion hook without unhandled rejection', async () => {
  let observed = false
  const { services, path } = await setup({
    execute: async () => ({ log: 'ok' }),
    onJob: () =>
      ({
        then: (_resolve: unknown, reject: (reason: Error) => void) => {
          observed = true
          reject(new Error('observer rejection'))
        }
      }) as unknown as Promise<void>
  })
  const response = await dispatchViya(services, 'POST', path, {
    subject,
    token
  })
  expect(response.status).toBe(201)
  await new Promise((resolve) => setImmediate(resolve))
  expect(observed).toBe(true)
})

it('contains a synchronous observer throw without losing the accepted job', async () => {
  let finish!: (value: { log: string }) => void
  const { services, path } = await setup({
    execute: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
    onJob: () => {
      throw new Error('observer failed')
    }
  })
  const response = await dispatchViya(services, 'POST', path, {
    subject,
    token
  })
  expect(response.status).toBe(201)
  const job = (response.body as { id: string }).id
  finish({ log: 'ok' })
  await Promise.resolve()
  expect(
    (await dispatchViya(services, 'GET', `${path}/${job}/state`, { subject }))
      .body
  ).toBe('completed')
})

it('retains credential safety if the host mutates the request while executing', async () => {
  let done!: Promise<void>
  const request: { subject: typeof subject; token?: string } = {
    subject,
    token
  }
  const { services, path } = await setup({
    execute: async () => {
      delete request.token
      throw new Error(`credential ${token}`)
    },
    onJob: (promise) => {
      done = promise
    }
  })
  const response = await dispatchViya(services, 'POST', path, request)
  await done
  const job = (response.body as { id: string }).id
  const log = await dispatchViya(
    services,
    'GET',
    `${path}/${job}/log/content`,
    { subject }
  )
  expect(JSON.stringify(log)).not.toContain(token)
})

it('does not expose executor rejection details to credentialed requests', async () => {
  let done!: Promise<void>
  const { services, path } = await setup({
    execute: async () => {
      throw new Error(
        `encoded credential ${Buffer.from(token).toString('base64')}`
      )
    },
    onJob: (promise) => {
      done = promise
    }
  })
  const response = await dispatchViya(services, 'POST', path, {
    subject,
    token
  })
  expect(response.status).toBe(201)
  await done
  const job = (response.body as { id: string }).id
  const log = await dispatchViya(
    services,
    'GET',
    `${path}/${job}/log/content`,
    { subject }
  )
  expect(log.body).toMatchObject({
    items: [{ line: 'ERROR: Compute execution failed.' }]
  })
})

it('records a synchronous executor throw as a failed job without exposing credentials', async () => {
  let done!: Promise<void>
  const { services, path } = await setup({
    execute: () => {
      throw new Error(`host failure: ${token}`)
    },
    onJob: (promise) => {
      done = promise
    }
  })
  const response = await dispatchViya(services, 'POST', path, {
    subject,
    token
  })
  expect(response.status).toBe(201)
  expect(JSON.stringify(response)).not.toContain(token)
  await done
  const job = (response.body as { id: string }).id
  const state = await dispatchViya(services, 'GET', `${path}/${job}/state`, {
    subject
  })
  const log = await dispatchViya(
    services,
    'GET',
    `${path}/${job}/log/content`,
    { subject }
  )
  expect(state.body).toBe('failed')
  expect(JSON.stringify(log)).not.toContain(token)
  expect(log.body).toMatchObject({
    items: [{ line: 'ERROR: Compute execution failed.' }]
  })
})
