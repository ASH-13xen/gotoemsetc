import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { getLook, login } from '@/lib/api'
import { errorText, keepClient, setToken, slug } from '@/lib/portal'
import { applyTheme } from '@/lib/theme'
import { Logo } from '@/components/Shell'

// The client's own sign-in page — in their look before anyone signs in.
export default function Login() {
  const navigate = useNavigate()
  const look = useQuery({ queryKey: ['look'], queryFn: getLook, enabled: Boolean(slug), retry: false })
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (look.data) {
      applyTheme(look.data.theme)
      document.title = `${look.data.name} · portal`
    }
  }, [look.data])

  if (!slug || look.isError)
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="grid gap-2">
          <h1 className="text-xl font-black">There’s no portal at this address</h1>
          <p className="text-sm text-muted">Check the link your team sent you.</p>
        </div>
      </div>
    )
  if (!look.data) return <div className="min-h-dvh" />
  const me = { client: { name: look.data.name, brandName: look.data.brandName, logoUrl: '', instagramHandle: '', website: '' }, theme: look.data.theme }
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div
        className="hidden flex-col justify-end bg-brand p-10 text-brand-ink lg:flex"
        style={look.data.theme.heroUrl ? { backgroundImage: `linear-gradient(to top, rgba(0,0,0,.6), rgba(0,0,0,.1)), url(${look.data.theme.heroUrl})`, backgroundSize: 'cover', color: '#fff' } : { backgroundImage: 'linear-gradient(135deg, var(--brand), color-mix(in srgb, var(--brand) 55%, var(--accent)))' }}
      >
        <p className="font-heading text-5xl leading-tight font-black">{look.data.name}</p>
        <p className="mt-2 opacity-90">Your posts, meetings and everything we’re doing for you — in one place.</p>
      </div>
      <div className="grid place-items-center p-6">
        <form
          className="grid w-full max-w-sm gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setBusy(true)
            setError('')
            login(password)
              .then((r) => {
                setToken(r.token)
                navigate(keepClient('/'), { replace: true })
              })
              .catch((err) => setError(errorText(err, 'Could not sign in')))
              .finally(() => setBusy(false))
          }}
        >
          <Logo me={me} size="lg" />
          <div>
            <h1 className="text-2xl font-black">{look.data.name}</h1>
            <p className="text-sm text-muted">Sign in with your portal password.</p>
          </div>
          <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete="current-password" autoFocus />
          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
          <button type="submit" className="btn btn-brand" disabled={!password || busy}>
            <Lock className="size-4" /> Sign in
          </button>
          <p className="text-xs text-muted">Forgot it? Ask your contact at the agency to reset it.</p>
        </form>
      </div>
    </div>
  )
}
