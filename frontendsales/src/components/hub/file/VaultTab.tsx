import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ArchiveRestore, Copy, Download, Eye, EyeOff, FileText, KeyRound, Link2, Loader2, PenLine, Plus, Trash2, Upload } from 'lucide-react'
import {
  addDocument,
  addLogin,
  errorMessage,
  removeVaultItem,
  restoreVaultItem,
  revealPassword,
  updateVaultItem,
  vaultFile,
  type LoginInput,
  type VaultCategory,
  type VaultData,
  type VaultItem,
  type VaultPlatform,
} from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { useHubMutation, useVault } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { copy } from '../PostSheet'
import { Card, Empty, fmtDate, fmtDay } from '../bits'
import { VaultSecurity } from './VaultSecurity'

// The client's vault: their logins and documents. Only admin and the CEO see
// this tab (the server says so too); the client sees and keeps their own in
// their portal. A password shows for 30 seconds, and every time it is shown —
// here or in the portal — it is noted on the login, for both sides to see.

const CATEGORY_LABEL: Record<VaultCategory, string> = { agreement: 'Agreement', brand: 'Brand kit', access: 'Access', other: 'Other' }
const SHOW_FOR_MS = 30_000
const sizeOf = (n: number) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

export function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="grid gap-1">
      <span className="text-xs font-semibold">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  )
}
const selectClass = 'h-9 rounded-md border border-input bg-background px-2 text-sm'

function LoginDialog({ clientId, data, item, onOpenChange }: { clientId: string; data: VaultData; item?: VaultItem; onOpenChange: (v: boolean) => void }) {
  const [f, setF] = useState<LoginInput>(() => ({ platform: item?.platform || 'instagram', username: item?.username || '', url: item?.url || '', codesGoTo: item?.codesGoTo || '', notes: item?.notes || '', label: item?.label || '', password: '' }))
  const set = (k: keyof LoginInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }))
  const save = useHubMutation(() => {
    const body: LoginInput = { ...f, platform: (f.platform || null) as VaultPlatform | null }
    if (!body.password) delete body.password
    if (!item && !body.label) delete body.label
    return item ? updateVaultItem(item._id, body) : addLogin(clientId, body)
  })
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{item ? `Edit — ${item.label}` : 'Add a login'}</DialogTitle>
          <DialogDescription>Kept encrypted. The client sees it in their portal too.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Platform">
            <select className={selectClass} value={f.platform || ''} onChange={set('platform')}>
              {data.platforms.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Username, email or number">
            <Input value={f.username} onChange={set('username')} placeholder="@theirhandle" />
          </Field>
          <Field label={item ? 'New password' : 'Password'} hint={item ? 'Leave empty to keep the one saved' : undefined}>
            <Input type="password" autoComplete="new-password" value={f.password} onChange={set('password')} />
          </Field>
          <Field label="Where the two-step codes go">
            <Input value={f.codesGoTo} onChange={set('codesGoTo')} placeholder="Their shop phone" />
          </Field>
          <Field label="Address (optional)">
            <Input value={f.url} onChange={set('url')} placeholder="https://instagram.com/…" />
          </Field>
          <Field label="Name (optional)" hint="Made from the platform and username if empty">
            <Input value={f.label} onChange={set('label')} />
          </Field>
        </div>
        <Field label="Notes">
          <Textarea rows={2} value={f.notes} onChange={set('notes')} placeholder="Business account, who else has access…" />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={save.isPending || (!item && !f.username && !f.label)}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then(() => {
                  toast.success(item ? 'Saved' : 'Login added')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not save it')))
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DocumentDialog({ clientId, onOpenChange }: { clientId: string; onOpenChange: (v: boolean) => void }) {
  const [label, setLabel] = useState('')
  const [category, setCategory] = useState<VaultCategory>('agreement')
  const [link, setLink] = useState('')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const save = useHubMutation(() => addDocument(clientId, { label: label.trim() || undefined, category, link: link.trim() || undefined, notes: notes.trim() || undefined }, file))
  const valid = Boolean(file) || /^https?:\/\/\S+$/i.test(link.trim())
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a document</DialogTitle>
          <DialogDescription>A PDF or a picture (up to 10 MB), or a link to it — a Drive folder for anything bigger.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Agreement 2026" />
          </Field>
          <Field label="What it is">
            <select className={selectClass} value={category} onChange={(e) => setCategory(e.target.value as VaultCategory)}>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="The file">
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-semibold" />
        </Field>
        <Field label="…or a link">
          <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/…" />
        </Field>
        <Field label="Notes">
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!valid || save.isPending}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then(() => {
                  toast.success('Document added')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not add it')))
            }
          >
            {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Seen({ item }: { item: VaultItem }) {
  if (!item.seen.length) return null
  return (
    <p className="text-[11px] text-muted-foreground">
      Seen: {item.seen.slice(0, 4).map((s, i) => (
        <span key={i}>
          {i > 0 && ' · '}
          {s.byName}
          {s.via === 'portal' ? ' (portal)' : ''} {fmtDay(s.at)}
        </span>
      ))}
    </p>
  )
}

function RemoveButton({ item }: { item: VaultItem }) {
  const [sure, setSure] = useState(false)
  const remove = useHubMutation(() => removeVaultItem(item._id))
  if (!sure)
    return (
      <Button size="icon" variant="ghost" className="size-8 text-muted-foreground" onClick={() => setSure(true)} aria-label={`Remove ${item.label}`}>
        <Trash2 className="size-4" />
      </Button>
    )
  return (
    <span className="inline-flex items-center gap-1">
      <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => remove.mutateAsync(undefined).then(() => toast.success('Removed')).catch((err) => toast.error(errorMessage(err, 'Could not remove it')))}>
        Remove
      </Button>
      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setSure(false)}>
        Keep
      </Button>
    </span>
  )
}

function LoginRow({ item, onEdit }: { item: VaultItem; onEdit: () => void }) {
  const [shown, setShown] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (shown === null) return
    const t = setTimeout(() => setShown(null), SHOW_FOR_MS)
    return () => clearTimeout(t)
  }, [shown])
  const show = async () => {
    setBusy(true)
    try {
      setShown(await revealPassword(item._id))
    } catch (err) {
      toast.error(errorMessage(err, 'Could not show it'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="grid gap-1.5 px-4 py-3" data-vault={item._id}>
      <div className="flex flex-wrap items-center gap-2">
        <KeyRound className="size-4 text-primary" />
        <span className="font-bold">{item.label}</span>
        {item.platformLabel && <span className="rounded-full bg-secondary px-2 py-px text-[10px] font-bold">{item.platformLabel}</span>}
        {item.fromPortal && <span className="rounded-full bg-primary/10 px-2 py-px text-[10px] font-bold text-primary">from the client</span>}
        <span className="ml-auto inline-flex items-center gap-1">
          <Button size="icon" variant="ghost" className="size-8" onClick={onEdit} aria-label={`Edit ${item.label}`}>
            <PenLine className="size-4" />
          </Button>
          <RemoveButton item={item} />
        </span>
      </div>
      <div className="grid gap-1 text-sm sm:grid-cols-2">
        {item.username && (
          <button type="button" onClick={() => copy(item.username, 'Username copied')} className="inline-flex min-w-0 items-center gap-1.5 text-left hover:underline">
            <span className="text-xs text-muted-foreground">User</span> <span className="truncate font-mono">{item.username}</span> <Copy className="size-3 shrink-0 text-muted-foreground" />
          </button>
        )}
        {item.hasPassword && (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Password</span>
            <span className="truncate font-mono" data-password>{shown ?? '••••••••'}</span>
            {shown === null ? (
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={show} disabled={busy}>
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />} Show
              </Button>
            ) : (
              <>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => copy(shown, 'Password copied')}>
                  <Copy className="size-3.5" /> Copy
                </Button>
                <Button size="icon" variant="ghost" className="size-7" onClick={() => setShown(null)} aria-label="Hide">
                  <EyeOff className="size-3.5" />
                </Button>
              </>
            )}
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {item.codesGoTo ? `Codes go to: ${item.codesGoTo} · ` : ''}
        {item.passwordChangedAt ? `Password set ${fmtDate(item.passwordChangedAt)}${item.passwordChangedByName ? ` by ${item.passwordChangedByName}` : ''}` : 'No password saved'}
        {item.url && (
          <>
            {' · '}
            <a href={item.url} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
              open
            </a>
          </>
        )}
      </p>
      {item.notes && <p className="text-xs">{item.notes}</p>}
      <Seen item={item} />
    </li>
  )
}

function RemovedRow({ item }: { item: VaultData['removed'][number] }) {
  const back = useHubMutation(() => restoreVaultItem(item._id))
  return (
    <li className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm" data-vault-removed={item._id}>
      {item.kind === 'login' ? <KeyRound className="size-4 text-muted-foreground" /> : <FileText className="size-4 text-muted-foreground" />}
      <span className="font-semibold">{item.label}</span>
      <span className="text-xs text-muted-foreground">
        removed {fmtDate(item.removedAt)}
        {item.removedByName ? ` by ${item.removedByName}` : ''}
      </span>
      <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" onClick={() => back.mutateAsync(undefined).then(() => toast.success('Put back')).catch((err) => toast.error(errorMessage(err, 'Could not put it back')))} disabled={back.isPending}>
        <ArchiveRestore className="size-3.5" /> Put back
      </Button>
    </li>
  )
}

function DocumentRow({ item }: { item: VaultItem }) {
  const [busy, setBusy] = useState(false)
  const get = async () => {
    setBusy(true)
    try {
      download(await vaultFile(item._id), item.fileName || item.label)
    } catch (err) {
      toast.error(errorMessage(err, 'Could not download it'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="grid gap-1 px-4 py-3" data-vault={item._id}>
      <div className="flex flex-wrap items-center gap-2">
        {item.hasFile ? <FileText className="size-4 text-primary" /> : <Link2 className="size-4 text-primary" />}
        <span className="font-bold">{item.label}</span>
        {item.category && <span className="rounded-full bg-secondary px-2 py-px text-[10px] font-bold">{CATEGORY_LABEL[item.category]}</span>}
        {item.fromPortal && <span className="rounded-full bg-primary/10 px-2 py-px text-[10px] font-bold text-primary">from the client</span>}
        <span className="ml-auto inline-flex items-center gap-1">
          {item.hasFile ? (
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={get} disabled={busy}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />} {item.fileName ? `${item.fileName.slice(0, 28)} · ${sizeOf(item.sizeBytes)}` : 'Download'}
            </Button>
          ) : (
            item.link && (
              <a href={item.link} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs font-semibold hover:bg-secondary">
                <Link2 className="size-3.5" /> Open the link
              </a>
            )
          )}
          <RemoveButton item={item} />
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        Added {fmtDate(item.createdAt)}
        {item.addedByName ? ` by ${item.addedByName}${item.fromPortal ? ' (portal)' : ''}` : ''}
      </p>
      {item.notes && <p className="text-xs">{item.notes}</p>}
      <Seen item={item} />
    </li>
  )
}

export function VaultTab({ clientId }: { clientId: string }) {
  const { data, isLoading } = useVault(clientId)
  const [dlg, setDlg] = useState<null | 'login' | 'document' | VaultItem>(null)
  const [showRemoved, setShowRemoved] = useState(false)
  if (isLoading || !data) return <Skeleton className="h-64 rounded-2xl" />
  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted-foreground">Only admin and the CEO see this. The client sees and keeps theirs in their portal; every password shown — here or there — is noted on it.</p>
      <VaultSecurity status={data.key} />
      <Card
        title={
          <span className="inline-flex items-center gap-2">
            <KeyRound className="size-4" /> Logins
          </span>
        }
        action={
          <Button size="sm" variant="outline" onClick={() => setDlg('login')}>
            <Plus className="size-4" /> Add a login
          </Button>
        }
      >
        {data.logins.length ? <ul className={cn('-mx-4 -mb-4 divide-y divide-border')}>{data.logins.map((i) => <LoginRow key={i._id} item={i} onEdit={() => setDlg(i)} />)}</ul> : <Empty>No logins yet — their Instagram, Facebook, Meta Business Suite…</Empty>}
      </Card>
      <Card
        title={
          <span className="inline-flex items-center gap-2">
            <FileText className="size-4" /> Documents
          </span>
        }
        action={
          <Button size="sm" variant="outline" onClick={() => setDlg('document')}>
            <Plus className="size-4" /> Add a document
          </Button>
        }
      >
        {data.documents.length ? <ul className="-mx-4 -mb-4 divide-y divide-border">{data.documents.map((i) => <DocumentRow key={i._id} item={i} />)}</ul> : <Empty>No documents yet — the agreement, their brand kit…</Empty>}
      </Card>
      {data.removed.length > 0 && (
        <section className="grid gap-2">
          <button type="button" className="w-fit text-xs font-semibold text-muted-foreground hover:text-foreground" onClick={() => setShowRemoved((v) => !v)} aria-expanded={showRemoved}>
            {showRemoved ? 'Hide' : 'Show'} what was removed ({data.removed.length}) — kept, and can be put back
          </button>
          {showRemoved && <ul className="divide-y divide-border rounded-2xl border border-dashed border-border bg-card">{data.removed.map((i) => <RemovedRow key={i._id} item={i} />)}</ul>}
        </section>
      )}
      {dlg === 'login' && <LoginDialog clientId={clientId} data={data} onOpenChange={(v) => !v && setDlg(null)} />}
      {dlg === 'document' && <DocumentDialog clientId={clientId} onOpenChange={(v) => !v && setDlg(null)} />}
      {dlg && typeof dlg === 'object' && <LoginDialog clientId={clientId} data={data} item={dlg} onOpenChange={(v) => !v && setDlg(null)} />}
    </div>
  )
}
