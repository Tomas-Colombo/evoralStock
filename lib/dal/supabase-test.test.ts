import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { createClientMock } = vi.hoisted(() => ({
  createClientMock: vi.fn().mockReturnValue({ from: vi.fn() }),
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: createClientMock,
}))

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  vi.clearAllMocks()
  process.env = { ...ORIGINAL_ENV }
})

describe('lib/dal/supabase-test — test-database client factory', () => {
  it('createServiceRoleTestClient reads ONLY the _TEST service-role vars', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL_TEST = 'http://127.0.0.1:54321'
    process.env.SUPABASE_SERVICE_ROLE_KEY_TEST = 'service-role-key-test'

    const { createServiceRoleTestClient } = await import('./supabase-test')
    expect(() => createServiceRoleTestClient()).not.toThrow()
    expect(createClientMock).toHaveBeenCalledWith(
      'http://127.0.0.1:54321',
      'service-role-key-test',
      expect.anything(),
    )
  })

  it('names the variable that is actually missing, not a fixed pair', async () => {
    // A single hard-coded message that always blamed the URL and the
    // service-role key sent readers looking for variables that were already
    // set, when the absent one was the anon key.
    process.env.NEXT_PUBLIC_SUPABASE_URL_TEST = 'http://127.0.0.1:54321'
    process.env.SUPABASE_SERVICE_ROLE_KEY_TEST = 'service-role-key-test'
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_TEST

    const { createAnonTestClient } = await import('./supabase-test')
    expect(() => createAnonTestClient()).toThrow(/Missing NEXT_PUBLIC_SUPABASE_ANON_KEY_TEST/)
  })

  it('createServiceRoleTestClient throws naming the URL when it is absent', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL_TEST
    process.env.SUPABASE_SERVICE_ROLE_KEY_TEST = 'service-role-key-test'

    const { createServiceRoleTestClient } = await import('./supabase-test')
    expect(() => createServiceRoleTestClient()).toThrow(/Missing NEXT_PUBLIC_SUPABASE_URL_TEST/)
  })

  it('createServiceRoleTestClient throws naming the service-role key when it is absent', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL_TEST = 'http://127.0.0.1:54321'
    delete process.env.SUPABASE_SERVICE_ROLE_KEY_TEST

    const { createServiceRoleTestClient } = await import('./supabase-test')
    expect(() => createServiceRoleTestClient()).toThrow(/Missing SUPABASE_SERVICE_ROLE_KEY_TEST/)
  })

  it('every client disables session persistence', async () => {
    // Regression guard. These suites run under jsdom, where supabase-js finds
    // a real `localStorage` and, left at its defaults, persists any session it
    // creates. One `signInWithPassword` then leaked the user's token into
    // every client built afterwards — the service_role client included, which
    // quietly stopped bypassing RLS and failed with 42501 in an unrelated test.
    process.env.NEXT_PUBLIC_SUPABASE_URL_TEST = 'http://127.0.0.1:54321'
    process.env.SUPABASE_SERVICE_ROLE_KEY_TEST = 'service-role-key-test'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_TEST = 'anon-key-test'

    const { createAnonTestClient, createServiceRoleTestClient } = await import('./supabase-test')

    createServiceRoleTestClient()
    createAnonTestClient()
    createAnonTestClient('user-jwt-123')

    expect(createClientMock).toHaveBeenCalledTimes(3)
    for (const call of createClientMock.mock.calls) {
      expect(call[2]).toMatchObject({
        auth: { persistSession: false, autoRefreshToken: false },
      })
    }
  })

  it('createAnonTestClient does not attach an Authorization header without a jwt', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL_TEST = 'http://127.0.0.1:54321'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_TEST = 'anon-key-test'

    const { createAnonTestClient } = await import('./supabase-test')
    createAnonTestClient()

    expect(createClientMock).toHaveBeenCalledWith(
      'http://127.0.0.1:54321',
      'anon-key-test',
      expect.objectContaining({
        global: { fetch: expect.any(Function) },
      }),
    )
  })

  it('createAnonTestClient(jwt) attaches the JWT as a Bearer Authorization header', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL_TEST = 'http://127.0.0.1:54321'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_TEST = 'anon-key-test'

    const { createAnonTestClient } = await import('./supabase-test')
    createAnonTestClient('user-jwt-123')

    expect(createClientMock).toHaveBeenCalledWith(
      'http://127.0.0.1:54321',
      'anon-key-test',
      expect.objectContaining({
        global: {
          fetch: expect.any(Function),
          headers: { Authorization: 'Bearer user-jwt-123' },
        },
      }),
    )
  })

  it('createAnonTestClient throws naming the URL when it is absent', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL_TEST
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_TEST = 'anon-key-test'

    const { createAnonTestClient } = await import('./supabase-test')
    expect(() => createAnonTestClient()).toThrow(/Missing NEXT_PUBLIC_SUPABASE_URL_TEST/)
  })
})

const UPSTREAM_502 = 'An invalid response was received from the upstream server'

describe('crearFetchConReintento', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('reintenta una vez a los 100 ms ante 502 con mensaje de upstream y devuelve 200', async () => {
    const baseFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(UPSTREAM_502, { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { crearFetchConReintento } = await import('./supabase-test')
    const fetchConReintento = crearFetchConReintento(baseFetch)
    const init: RequestInit = {
      method: 'POST',
      headers: {
        Authorization: 'Bearer secreto-jwt',
        apikey: 'clave-secreta',
      },
      body: JSON.stringify({ p_id: 1 }),
    }

    const promesa = fetchConReintento(
      'http://127.0.0.1:54321/rest/v1/rpc/sp_test?apikey=clave-query',
      init,
    )

    await vi.advanceTimersByTimeAsync(100)
    const res = await promesa

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(baseFetch).toHaveBeenCalledTimes(2)
    expect(baseFetch.mock.calls[0]).toEqual(baseFetch.mock.calls[1])
    expect(warnSpy).toHaveBeenCalledTimes(1)
    const aviso = String(warnSpy.mock.calls[0]?.[0] ?? '')
    expect(aviso).toContain('POST')
    expect(aviso).toContain('/rest/v1/rpc/sp_test')
    expect(aviso).not.toContain('apikey')
    expect(aviso).not.toContain('clave-query')
    expect(aviso).not.toContain('clave-secreta')
    expect(aviso).not.toContain('secreto-jwt')
  })

  it('si el reintento también devuelve 502, lo devuelve tal cual sin un tercer intento', async () => {
    const baseFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(UPSTREAM_502, { status: 502 }))
      .mockResolvedValueOnce(new Response(UPSTREAM_502, { status: 502 }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { crearFetchConReintento } = await import('./supabase-test')
    const fetchConReintento = crearFetchConReintento(baseFetch)
    const promesa = fetchConReintento('http://127.0.0.1:54321/rest/v1/venta', { method: 'GET' })

    await vi.advanceTimersByTimeAsync(100)
    const res = await promesa

    expect(res.status).toBe(502)
    expect(await res.text()).toBe(UPSTREAM_502)
    expect(baseFetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['500', 500, UPSTREAM_502],
    ['409', 409, 'conflict'],
    ['502 con otro cuerpo', 502, 'Bad Gateway'],
  ])('no reintenta ante %s', async (_label, status, body) => {
    const baseFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body, { status }))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const { crearFetchConReintento } = await import('./supabase-test')
    const fetchConReintento = crearFetchConReintento(baseFetch)
    const res = await fetchConReintento('http://127.0.0.1:54321/rest/v1/venta')

    expect(res.status).toBe(status)
    expect(await res.text()).toBe(body)
    expect(baseFetch).toHaveBeenCalledTimes(1)
    expect(warnSpy).not.toHaveBeenCalled()
  })
})
