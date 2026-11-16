import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Eye, Globe, KeyRound, Loader2, LogOut, Monitor, RotateCcw, Smartphone, Upload } from 'lucide-react'
import { createPortal, errorMessage, publishPortal, resetPortalPassword, restorePortal, savePortalDraft, signOutPortal, updatePortal, viewPortal, type PortalInfo, type PortalTheme } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useHubMutation, usePortal } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { Card, fmtDate, fmtWhen } from '../bits'

const COLOR_LABEL: Record<keyof PortalTheme['colors'], string> = { brand: 'Main colour', accent: 'Accent', background: 'Page', surface: 'Cards', text: 'Text' }
const LAYOUT_INFO: Record<PortalTheme['layout'], { title: string; hint: string }> = {
  studio: { title: 'Studio', hint: 'A big cover, then what goes out next' },
  magazine: { title: 'Magazine', hint: 'Their posted work, large' },
  dashboard: { title: 'Dashboard', hint: 'Numbers first' },
}

// A tiny drawing of each layout, in the draft's colours.
function LayoutSketch({ layout, t }: { layout: PortalTheme['layout']; t: PortalTheme }) {
  const block = (cls: string, color: string) => <span className={cn('block rounded-sm', cls)} style={{ background: color }} />
  return (
    <span className="grid h-20 w-full content-start gap-1 overflow-hidden rounded-md p-1.5" style={{ background: t.colors.background }}>
      {layout === 'studio' && (
        <>
          {block('h-8 w-full', t.colors.brand)}
          <span className="grid grid-cols-[2fr_1fr] gap-1">
            {block('h-4', t.colors.surface)}
            {block('h-4', t.colors.surface)}
          </span>
        </>
      )}
      {layout === 'magazine' && (
        <>
          {block('mx-auto h-2 w-2/3', t.colors.text)}
          <span className="grid grid-cols-3 gap-1">
            {block('h-9', t.colors.brand)}
            {block('h-9', t.colors.accent)}
            {block('h-9', t.colors.brand)}
          </span>
        </>
      )}
      {layout === 'dashboard' && (
        <>
          <span className="grid grid-cols-4 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="block h-5 rounded-sm" style={{ background: t.colors.surface }} />
            ))}
          </span>
          <span className="grid grid-cols-2 gap-1">
            {block('h-7', t.colors.surface)}
            {block('h-7', t.colors.surface)}
          </span>
        </>
      )}
    </span>
  )
}

function SetUp({ clientId, info }: { clientId: string; info: PortalInfo }) {
  const [slug, setSlug] = useState(info.suggestedSlug)
  const [password, setPassword] = useState('')
  const create = useHubMutation(() => createPortal(clientId, slug.trim().toLowerCase(), password))
  if (!info.can.setUp)
    return (
      <Card title="The portal">
        <p className="text-sm text-muted-foreground">This client has no portal yet. The CEO, admin or the Team Lead set it up — its address and its password.</p>
      </Card>
    )
  return (
    <Card title="Set up their portal">
      <div className="grid gap-3 sm:max-w-lg">
        <label className="grid gap-1 text-sm font-semibold">
          Address
          <span className="flex items-center gap-1">
            <Input value={slug} onChange={(e) => setSlug(e.target.value)} className="h-9" maxLength={40} />
            <span className="shrink-0 text-sm text-muted-foreground">.{info.domain}</span>
          </span>
        </label>
        <label className="grid gap-1 text-sm font-semibold">
          Password — they share it
          <Input type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8 or more characters" className="h-9" />
        </label>
        <Button
          className="justify-self-start"
          disabled={!slug.trim() || password.length < 8 || create.isPending}
          onClick={() => create.mutateAsync(undefined).then(() => toast.success('Portal ready — send them the address and password')).catch((err) => toast.error(errorMessage(err, 'Could not set it up')))}
        >
          {create.isPending && <Loader2 className="size-4 animate-spin" />}
          Set up the portal
        </Button>
        <p className="text-xs text-muted-foreground">It starts in the client’s own colour; change the look below once it is set up.</p>
      </div>
    </Card>
  )
}

function Access({ clientId, info }: { clientId: string; info: PortalInfo }) {
  const p = info.portal!
  const [password, setPassword] = useState('')
  const [slug, setSlug] = useState(p.slug)
  const run = useHubMutation((fn: () => Promise<unknown>) => fn())
  const go = (fn: () => Promise<unknown>, ok: string) => run.mutateAsync(fn).then(() => toast.success(ok)).catch((err) => toast.error(errorMessage(err, 'Could not do that')))
  const view = useHubMutation(() => viewPortal(clientId, false))
  return (
    <Card
      title="Their portal"
      action={
        <Button size="sm" variant="outline" disabled={!p.active || view.isPending} onClick={() => view.mutateAsync(undefined).then((r) => window.open(r.url, '_blank', 'noopener')).catch((err) => toast.error(errorMessage(err, 'Could not open it')))}>
          <Eye className="size-4" /> View as client
        </Button>
      }
    >
      <div className="grid gap-3 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <Globe className="size-4 text-muted-foreground" />
          <a href={p.url} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
            {p.url.replace(/^https?:\/\//, '')}
          </a>
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-bold', p.active ? 'bg-emerald-500/12 text-emerald-700' : 'bg-slate-500/12 text-slate-600')}>{p.active ? 'On' : 'Off'}</span>
          {p.lockedUntil && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800">Locked till {fmtWhen(p.lockedUntil)} — too many wrong tries</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          {p.lastLoginAt ? `Last signed in ${fmtWhen(p.lastLoginAt)}` : 'Not signed in yet'}
          {p.passwordSetAt ? ` · password set ${fmtDate(p.passwordSetAt)}` : ''}
        </p>
        {info.can.setUp && (
          <div className="grid gap-3 border-t border-border pt-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs font-semibold">
                New password
                <Input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8 or more characters" className="h-8 w-56" />
              </label>
              <Button size="sm" variant="outline" disabled={password.length < 8 || run.isPending} onClick={() => go(() => resetPortalPassword(clientId, password), 'Password reset — everyone signs in again').then(() => setPassword(''))}>
                <KeyRound className="size-4" /> Reset password
              </Button>
              <Button size="sm" variant="ghost" disabled={run.isPending} onClick={() => go(() => signOutPortal(clientId), 'Every device signed out')}>
                <LogOut className="size-4" /> Sign everyone out
              </Button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs font-semibold">
                Address
                <span className="flex items-center gap-1">
                  <Input value={slug} onChange={(e) => setSlug(e.target.value)} className="h-8 w-40" />
                  <span className="text-xs text-muted-foreground">.{info.domain}</span>
                </span>
              </label>
              <Button size="sm" variant="ghost" disabled={slug === p.slug || run.isPending} onClick={() => go(() => updatePortal(clientId, { slug }), 'Address changed')}>
                Change address
              </Button>
              <Button size="sm" variant="ghost" className={p.active ? 'text-red-600' : ''} disabled={run.isPending} onClick={() => go(() => updatePortal(clientId, { active: !p.active }), p.active ? 'Portal switched off' : 'Portal switched on')}>
                {p.active ? 'Switch it off' : 'Switch it on'}
              </Button>
            </div>
          </div>
        )}
        {p.logins.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer font-semibold text-muted-foreground">Recent sign-ins</summary>
            <ul className="mt-2 grid gap-1">
              {p.logins.map((l, i) => (
                <li key={i} className={cn(!l.ok && 'text-red-600')}>
                  {fmtWhen(l.at)} — {l.ok ? 'signed in' : 'wrong password'}
                  <span className="text-muted-foreground"> · {l.agent.slice(0, 70)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Card>
  )
}

// The theme studio: edit the draft, see the real portal in it, publish.
function Studio({ clientId, info }: { clientId: string; info: PortalInfo }) {
  const p = info.portal!
  const [t, setT] = useState<PortalTheme>(p.draft)
  const [device, setDevice] = useState<'phone' | 'desktop'>('phone')
  const [preview, setPreview] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const first = useRef(true)
  const save = useHubMutation((theme: PortalTheme) => savePortalDraft(clientId, theme))
  const publish = useHubMutation(() => publishPortal(clientId))
  const restore = useHubMutation((i: number) => restorePortal(clientId, i))
  const view = useHubMutation(() => viewPortal(clientId, true))
  const refresh = () => view.mutateAsync(undefined).then((r) => setPreview(`${r.url}${r.url.includes('?') ? '&' : '?'}t=${Date.now()}`)).catch(() => setPreview(null))
  // Saved as it is edited (a moment after the last change), then the preview reloads.
  useEffect(() => {
    if (first.current) {
      first.current = false
      refresh()
      return
    }
    const h = setTimeout(() => {
      save
        .mutateAsync(t)
        .then((r) => {
          setWarnings(r.warnings || [])
          refresh()
        })
        .catch((err) => toast.error(errorMessage(err, 'Could not save the look')))
    }, 700)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t])
  const set = (patch: Partial<PortalTheme>) => setT((x) => ({ ...x, ...patch }))
  const changed = useMemo(() => JSON.stringify(t) !== JSON.stringify(p.theme), [t, p.theme])

  return (
    <Card
      title="Their look"
      action={
        <div className="flex items-center gap-2">
          {save.isPending && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          <Button size="sm" disabled={!changed && !p.draftChanged ? true : publish.isPending} onClick={() => publish.mutateAsync(undefined).then(() => toast.success('Published — the client sees it now')).catch((err) => toast.error(errorMessage(err, 'Could not publish it')))}>
            <Upload className="size-4" /> Publish
          </Button>
        </div>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid content-start gap-4">
          <section className="grid gap-2">
            <h3 className="text-xs font-bold">Colours</h3>
            <div className="grid grid-cols-5 gap-2">
              {(Object.keys(COLOR_LABEL) as (keyof PortalTheme['colors'])[]).map((k) => (
                <label key={k} className="grid justify-items-center gap-1 text-[11px] font-semibold">
                  <input type="color" value={t.colors[k]} onChange={(e) => set({ colors: { ...t.colors, [k]: e.target.value } })} className="size-11 cursor-pointer rounded-lg border border-border bg-card p-0.5" aria-label={COLOR_LABEL[k]} />
                  {COLOR_LABEL[k]}
                </label>
              ))}
            </div>
            {warnings.map((w) => (
              <p key={w} className="rounded-lg bg-amber-500/12 px-2 py-1 text-xs text-amber-900">
                {w}
              </p>
            ))}
          </section>
          <section className="grid gap-2">
            <h3 className="text-xs font-bold">Layout</h3>
            <div className="grid grid-cols-3 gap-2">
              {info.layouts.map((l) => (
                <button key={l} type="button" onClick={() => set({ layout: l })} className={cn('grid gap-1 rounded-xl border p-1.5 text-left', t.layout === l ? 'border-primary ring-2 ring-primary/30' : 'border-border')}>
                  <LayoutSketch layout={l} t={t} />
                  <span className="px-1 text-xs font-bold">{LAYOUT_INFO[l].title}</span>
                  <span className="px-1 text-[10px] leading-tight text-muted-foreground">{LAYOUT_INFO[l].hint}</span>
                </button>
              ))}
            </div>
          </section>
          <section className="grid grid-cols-2 gap-2">
            {(['heading', 'body'] as const).map((k) => (
              <label key={k} className="grid gap-1 text-xs font-bold">
                {k === 'heading' ? 'Headings' : 'Text'}
                <select value={t.fonts[k]} onChange={(e) => set({ fonts: { ...t.fonts, [k]: e.target.value } })} className="h-9 rounded-lg border border-border bg-background px-2 text-sm">
                  {info.fonts.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </section>
          <section className="grid gap-1">
            <h3 className="text-xs font-bold">Corners</h3>
            <div className="inline-flex w-fit rounded-lg bg-secondary/70 p-0.5">
              {info.radii.map((r) => (
                <button key={r} type="button" onClick={() => set({ radius: r })} className={cn('rounded-md px-3 py-1 text-xs font-bold capitalize', t.radius === r ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
                  {r}
                </button>
              ))}
            </div>
          </section>
          <label className="grid gap-1 text-xs font-bold">
            Greeting
            <Input value={t.greeting} onChange={(e) => set({ greeting: e.target.value })} maxLength={120} className="h-9" />
          </label>
          <label className="grid gap-1 text-xs font-bold">
            Cover image (https link)
            <Input value={t.heroUrl} onChange={(e) => set({ heroUrl: e.target.value })} placeholder="https://…" className="h-9" />
          </label>
          <label className="grid gap-1 text-xs font-bold">
            Logo (https link — their logo on file if empty)
            <Input value={t.logoUrl} onChange={(e) => set({ logoUrl: e.target.value })} placeholder="https://…" className="h-9" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => setT(info.defaults)}>
              <RotateCcw className="size-4" /> Start from their colour
            </Button>
          </div>
          {p.history.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer font-semibold text-muted-foreground">Published before · {p.history.length}</summary>
              <ul className="mt-2 grid gap-1">
                {p.history.map((h) => (
                  <li key={h.index} className="flex items-center gap-2">
                    <span className="size-3 rounded-full" style={{ background: h.brand || '#ccc' }} />
                    <span className="flex-1">
                      {fmtWhen(h.at)} · {h.layout}
                      {h.by ? ` · ${h.by}` : ''}
                    </span>
                    <button type="button" className="font-semibold text-primary hover:underline" onClick={() => restore.mutateAsync(h.index).then((r) => r.portal && setT(r.portal.draft))}>
                      Use again
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="grid content-start gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{changed || p.draftChanged ? 'The draft — the client still sees the published look' : 'What the client sees'}</p>
            <div className="inline-flex rounded-lg bg-secondary/70 p-0.5">
              {(
                [
                  ['phone', Smartphone],
                  ['desktop', Monitor],
                ] as const
              ).map(([k, Icon]) => (
                <button key={k} type="button" onClick={() => setDevice(k)} className={cn('rounded-md p-1.5', device === k ? 'bg-card shadow-sm' : 'text-muted-foreground')} aria-label={k}>
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
          </div>
          <div className={cn('mx-auto overflow-hidden rounded-[28px] border-[6px] border-zinc-900 bg-white shadow-lg', device === 'phone' ? 'h-[640px] w-[340px]' : 'h-[520px] w-full rounded-xl border-4')}>
            {preview ? <iframe key={preview} src={preview} title="Portal preview" className="size-full" /> : <div className="grid size-full place-items-center text-sm text-muted-foreground">Loading the preview…</div>}
          </div>
        </div>
      </div>
    </Card>
  )
}

// A client's portal in the CMS: its address and login, and its look.
export function PortalTab({ clientId }: { clientId: string }) {
  const { data, isLoading } = usePortal(clientId)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-2xl" />
  if (!data.portal) return <SetUp clientId={clientId} info={data} />
  return (
    <div className="grid gap-4">
      <Access clientId={clientId} info={data} />
      <Studio key={data.portal.publishedAt || 'x'} clientId={clientId} info={data} />
    </div>
  )
}
