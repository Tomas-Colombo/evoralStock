import { createClient } from '@supabase/supabase-js'

/**
 * Test-project client factory (task 4.1). Reads ONLY the `_TEST`-suffixed
 * env vars — never the production `NEXT_PUBLIC_SUPABASE_URL` /
 * `SUPABASE_SERVICE_ROLE_KEY` — so `tests/db/*` can never accidentally
 * write to the dev/prod Supabase project (threat matrix: test-project data
 * leakage into dev, design §12/§13/§15).
 *
 * Deviation from design's `import 'server-only'` snippet: the `server-only`
 * package is not an installed dependency and this slice may not add new
 * deps, so server-only-ness is enforced by convention (this file is only
 * ever imported from `tests/db/*`, a server-side Vitest environment) rather
 * than by a build-time guard. Documented in the Slice 4 apply-progress.
 */
function requireTestEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    // Name the variable that is ACTUALLY missing. A fixed message listing only
    // the URL and service-role vars used to be thrown for the anon key too,
    // which sent readers hunting for a variable that was already set.
    throw new Error(
      `Missing ${name} — set the three _TEST vars in .env.local before running ` +
        'tests/db/*. They point at the local `supabase start` stack; run ' +
        '`supabase status -o env` to read the values rather than copying them ' +
        'from a masked field.',
    )
  }
  return value
}

const UPSTREAM_502_MSG = 'An invalid response was received from the upstream server'

function extraerMetodoYRuta(
  input: RequestInfo | URL,
  init?: RequestInit,
): { metodo: string; ruta: string } {
  const metodo = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  const rawUrl =
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  let ruta = rawUrl
  try {
    ruta = new URL(rawUrl, 'http://localhost').pathname
  } catch {
    ruta = rawUrl.split('?')[0] ?? rawUrl
  }
  return { metodo, ruta }
}

/**
 * Envuelve `fetch` para reintentar UNA sola vez (a los 100 ms) cuando Kong
 * devuelve un 502 transitorio con el mensaje de upstream inválido.
 */
export function crearFetchConReintento(
  baseFetch: typeof fetch = (...args) => globalThis.fetch(...args),
): typeof fetch {
  return async (input, init) => {
    const res = await baseFetch(input, init)
    if (res.status !== 502) return res

    let cuerpo = ''
    try {
      cuerpo = await res.clone().text()
    } catch {
      return res
    }
    if (!cuerpo.includes(UPSTREAM_502_MSG)) return res

    const { metodo, ruta } = extraerMetodoYRuta(input, init)
    console.warn(`[supabase-test] 502 upstream en ${metodo} ${ruta}; reintentando en 100 ms`)
    await new Promise((r) => setTimeout(r, 100))
    return baseFetch(input, init)
  }
}

const fetchTestConReintento: typeof fetch = crearFetchConReintento()

/**
 * Vitest runs these suites in the `jsdom` environment, so `localStorage`
 * exists — and supabase-js, which defaults to `persistSession: true`, writes
 * every session it creates into it. A single `signInWithPassword` in one test
 * therefore leaked the USER's token into every client constructed afterwards,
 * including the service_role one: it kept the name but stopped bypassing RLS,
 * and fixtures failed with `42501: new row violates row-level security policy`
 * several tests away from the sign-in that caused it.
 *
 * These clients are short-lived fixtures. They must never share auth state.
 */
const NO_SHARED_SESSION = {
  auth: { persistSession: false, autoRefreshToken: false },
} as const

/**
 * service_role client for the test database. Bypasses RLS — used by
 * `tests/db/*` to seed fixtures.
 */
export function createServiceRoleTestClient() {
  const url = requireTestEnv('NEXT_PUBLIC_SUPABASE_URL_TEST')
  const key = requireTestEnv('SUPABASE_SERVICE_ROLE_KEY_TEST')
  return createClient(url, key, {
    ...NO_SHARED_SESSION,
    global: { fetch: fetchTestConReintento },
  })
}

/**
 * anon-key client for the local test database (`supabase start`), optionally
 * pre-authenticated with a JWT (e.g. from a fixture `signInWithPassword`)
 * so `tests/db/*` can assert `authenticated`-role RLS behavior.
 */
export function createAnonTestClient(jwt?: string) {
  const url = requireTestEnv('NEXT_PUBLIC_SUPABASE_URL_TEST')
  const key = requireTestEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY_TEST')
  return createClient(url, key, {
    ...NO_SHARED_SESSION,
    global: {
      fetch: fetchTestConReintento,
      ...(jwt ? { headers: { Authorization: `Bearer ${jwt}` } } : {}),
    },
  })
}
