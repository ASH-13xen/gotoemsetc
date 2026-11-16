import axios, { isAxiosError } from 'axios'

// Which client this is, who is signed in, and the API.
//
// The client is the address: countryrolls.gotofriend.in → "countryrolls".
// Elsewhere (development) it is ?c=countryrolls. A staff "view as client"
// arrives with ?view=<pass>: kept for this tab only, and nothing can be
// changed with it.

const DOMAIN = (import.meta.env.VITE_PORTAL_DOMAIN || 'gotofriend.in').toLowerCase()

function readSlug() {
  const host = window.location.hostname.toLowerCase()
  if (host.endsWith(`.${DOMAIN}`)) return host.slice(0, -(DOMAIN.length + 1))
  const fromUrl = new URLSearchParams(window.location.search).get('c')
  if (fromUrl) {
    try {
      sessionStorage.setItem('portal.slug', fromUrl)
    } catch {
      /* private mode */
    }
    return fromUrl.toLowerCase()
  }
  try {
    return sessionStorage.getItem('portal.slug') || ''
  } catch {
    return ''
  }
}
export const slug = readSlug()

const store = {
  get(key: string, session = false) {
    try {
      return (session ? sessionStorage : localStorage).getItem(key)
    } catch {
      return null
    }
  },
  set(key: string, value: string | null, session = false) {
    try {
      const s = session ? sessionStorage : localStorage
      if (value === null) s.removeItem(key)
      else s.setItem(key, value)
    } catch {
      /* private mode */
    }
  },
}

// A staff view pass in the address: kept for this tab, then taken out of the address.
;(() => {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view')
  if (!view) return
  store.set(`portal.view.${slug}`, view, true)
  params.delete('view')
  const q = params.toString()
  window.history.replaceState({}, '', `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`)
})()

const TOKEN = `portal.token.${slug}`
export const viewing = () => Boolean(store.get(`portal.view.${slug}`, true))
export const getToken = () => store.get(`portal.view.${slug}`, true) || store.get(TOKEN)
export const setToken = (t: string | null) => store.set(TOKEN, t)
export const signOut = () => {
  store.set(TOKEN, null)
  store.set(`portal.view.${slug}`, null, true)
}

// Who is using the shared login on this device.
const NAME = `portal.name.${slug}`
export const getName = () => store.get(NAME) || ''
export const setName = (n: string) => store.set(NAME, n.trim() || null)

function apiBase() {
  const raw = import.meta.env.VITE_API_URL || '/api'
  const trimmed = raw.replace(/\/+$/, '')
  return trimmed.endsWith('/api') ? `${trimmed}/portal` : `${trimmed}/api/portal`
}
export const api = axios.create({ baseURL: apiBase() })
api.interceptors.request.use((config) => {
  const t = getToken()
  if (t) config.headers.Authorization = `Bearer ${t}`
  return config
})
api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401 && !String(err.config?.url || '').includes('/auth/login')) {
      signOut()
      if (!window.location.pathname.endsWith('/login')) window.location.assign(`/login${window.location.search}`)
    }
    return Promise.reject(err)
  }
)

export const errorText = (err: unknown, fallback = 'Something went wrong') => (isAxiosError(err) && (err.response?.data as { message?: string } | undefined)?.message) || fallback

// Keeps ?c= on links in development, so the client stays chosen.
export const keepClient = (path: string) => (window.location.hostname.endsWith(`.${DOMAIN}`) || !slug ? path : `${path}${path.includes('?') ? '&' : '?'}c=${slug}`)
