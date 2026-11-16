import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Copy, Download, Eye, EyeOff, FileText, KeyRound, Link2, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { addVaultDocument, addVaultLogin, changeVaultPassword, getVault, removeVaultItem, revealVaultPassword, vaultFile, type Vault, type VaultItem } from '@/lib/api'
import { errorText } from '@/lib/portal'
import { Empty, Loading, Modal, Section, cn, fmtDay, useWho } from '@/components/ui'

// Their logins and documents, kept with us — encrypted, and seen on our side
// only by our admin and CEO. A password shows for 30 seconds; every time it
// is shown (here or by us) it is noted, and they can see that list.

const SHOW_FOR_MS = 30_000
const CATEGORY: Record<string, string> = { agreement: 'Agreement', brand: 'Brand kit', access: 'Access', other: 'Other' }

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`${what} copied`)
  } catch {
    toast.error('Could not copy — select it instead')
  }
}
function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function Seen({ item }: { item: VaultItem }) {
  const list = item.seen.filter((s) => s.what === (item.kind === 'login' ? 'password' : 'file')).slice(0, 4)
  if (!list.length) return null
  return (
    <p className="text-[11px] text-muted">
      {item.kind === 'login' ? 'Password seen by' : 'Opened by'}{' '}
      {list.map((s, i) => (
        <span key={i}>
          {i > 0 && ' · '}
          {s.via === 'cms' ? 'our team' : s.byName}, {fmtDay(s.at)}
        </span>
      ))}
    </p>
  )
}

function Login({ item }: { item: VaultItem }) {
  const qc = useQueryClient()
  const who = useWho()
  const [shown, setShown] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  const [next, setNext] = useState('')
  useEffect(() => {
    if (shown === null) return
    const t = setTimeout(() => setShown(null), SHOW_FOR_MS)
    return () => clearTimeout(t)
  }, [shown])
  const reveal = () =>
    who((name) =>
      revealVaultPassword(item._id, name)
        .then((p) => {
          setShown(p)
          qc.invalidateQueries({ queryKey: ['vault'] })
        })
        .catch((e) => toast.error(errorText(e, 'Could not show it')))
    )
  const change = useMutation({ mutationFn: (name: string) => changeVaultPassword(item._id, next, name), onSuccess: () => qc.invalidateQueries({ queryKey: ['vault'] }) })
  return (
    <li className="grid gap-2 p-4" data-vault={item._id}>
      <div className="flex flex-wrap items-center gap-2">
        <KeyRound className="size-4 text-brand" />
        <span className="font-bold">{item.label}</span>
        {item.platformLabel && <span className="rounded-full bg-wash px-2 py-0.5 text-[10px] font-bold">{item.platformLabel}</span>}
      </div>
      {item.username && (
        <button type="button" className="inline-flex w-fit items-center gap-1.5 text-sm hover:underline" onClick={() => copyText(item.username, 'Username')}>
          <span className="text-xs text-muted">Username</span> <span className="font-mono">{item.username}</span> <Copy className="size-3 text-muted" />
        </button>
      )}
      {item.hasPassword && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs text-muted">Password</span>
          <span className="font-mono" data-password>
            {shown ?? '••••••••'}
          </span>
          {shown === null ? (
            <button type="button" className="btn btn-ghost h-8 px-3 text-xs" onClick={reveal}>
              <Eye className="size-3.5" /> Show
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-ghost h-8 px-3 text-xs" onClick={() => copyText(shown, 'Password')}>
                <Copy className="size-3.5" /> Copy
              </button>
              <button type="button" className="btn btn-ghost h-8 px-2 text-xs" onClick={() => setShown(null)} aria-label="Hide">
                <EyeOff className="size-3.5" />
              </button>
            </>
          )}
        </div>
      )}
      <p className="text-xs text-muted">
        {item.passwordChangedAt ? `Password set ${fmtDay(item.passwordChangedAt)}${item.passwordChangedByName ? ` by ${item.passwordChangedByName}` : ''}` : 'No password saved'}
        {item.codesGoTo ? ` · codes go to ${item.codesGoTo}` : ''}
      </p>
      {item.notes && <p className="text-xs">{item.notes}</p>}
      <Seen item={item} />
      {changing ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!next) return
            who((name) =>
              change
                .mutateAsync(name)
                .then(() => {
                  toast.success('Saved — your team has the new one')
                  setChanging(false)
                  setNext('')
                  // the one shown before is the old one now
                  setShown(null)
                })
                .catch((err) => toast.error(errorText(err, 'Could not save it')))
            )
          }}
        >
          <input className="field max-w-xs" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="The new password" autoFocus />
          <button type="submit" className="btn btn-brand h-10" disabled={!next || change.isPending}>
            Save
          </button>
          <button type="button" className="btn btn-ghost h-10" onClick={() => setChanging(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="w-fit text-xs font-bold text-brand hover:underline" onClick={() => setChanging(true)}>
          Changed it? Give us the new password
        </button>
      )}
    </li>
  )
}

function Document({ item }: { item: VaultItem }) {
  const qc = useQueryClient()
  const who = useWho()
  const [sure, setSure] = useState(false)
  const get = () =>
    who((name) =>
      vaultFile(item._id, name)
        .then((b) => {
          save(b, item.fileName || item.label)
          qc.invalidateQueries({ queryKey: ['vault'] })
        })
        .catch((e) => toast.error(errorText(e, 'Could not download it')))
    )
  const remove = () =>
    who((name) =>
      removeVaultItem(item._id, name)
        .then(() => {
          toast.success('Removed')
          qc.invalidateQueries({ queryKey: ['vault'] })
        })
        .catch((e) => toast.error(errorText(e, 'Could not remove it')))
    )
  return (
    <li className="flex flex-wrap items-center gap-3 p-4" data-vault={item._id}>
      {item.hasFile ? <FileText className="size-5 shrink-0 text-brand" /> : <Link2 className="size-5 shrink-0 text-brand" />}
      {/* wide enough that on a phone the buttons go to their own line */}
      <div className="min-w-[12rem] flex-1">
        <p className="font-semibold">
          {item.label}
          {item.category && <span className="ml-2 rounded-full bg-wash px-2 py-0.5 text-[10px] font-bold">{CATEGORY[item.category]}</span>}
        </p>
        <p className="text-xs text-muted">
          Added {fmtDay(item.createdAt)}
          {item.addedByName ? ` by ${item.addedByName}` : ''}
        </p>
        <Seen item={item} />
      </div>
      {item.hasFile ? (
        <button type="button" className="btn btn-ghost h-9" onClick={get}>
          <Download className="size-4" /> Download
        </button>
      ) : (
        item.link && (
          <a href={item.link} target="_blank" rel="noreferrer" className="btn btn-ghost h-9">
            <Link2 className="size-4" /> Open
          </a>
        )
      )}
      {sure ? (
        <span className="flex gap-1">
          <button type="button" className="btn h-9 bg-red-600 text-white" onClick={remove}>
            Remove
          </button>
          <button type="button" className="btn btn-ghost h-9" onClick={() => setSure(false)}>
            Keep
          </button>
        </span>
      ) : (
        <button type="button" className="btn btn-ghost h-9 px-2" onClick={() => setSure(true)} aria-label={`Remove ${item.label}`}>
          <Trash2 className="size-4" />
        </button>
      )}
    </li>
  )
}

function AddLogin({ vault, open, onOpenChange }: { vault: Vault; open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient()
  const who = useWho()
  const [platform, setPlatform] = useState('instagram')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [notes, setNotes] = useState('')
  const add = useMutation({ mutationFn: (name: string) => addVaultLogin({ platform, username: username.trim(), password, notes: notes.trim() || undefined, name }), onSuccess: () => qc.invalidateQueries({ queryKey: ['vault'] }) })
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Add a login">
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          who((name) =>
            add
              .mutateAsync(name)
              .then(() => {
                toast.success('Saved — kept safe with us')
                onOpenChange(false)
                setUsername('')
                setPassword('')
                setNotes('')
              })
              .catch((err) => toast.error(errorText(err, 'Could not save it')))
          )
        }}
      >
        <select className="field" value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform">
          {vault.platforms.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        <input className="field" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username, email or number" />
        <input className="field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
        <input className="field" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything we should know (optional)" />
        <button type="submit" className="btn btn-brand" disabled={!username.trim() || add.isPending}>
          Save it
        </button>
      </form>
    </Modal>
  )
}

function AddDocument({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const qc = useQueryClient()
  const who = useWho()
  const [label, setLabel] = useState('')
  const [category, setCategory] = useState('brand')
  const [link, setLink] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const add = useMutation({ mutationFn: (name: string) => addVaultDocument({ label: label.trim() || undefined, category, link: link.trim() || undefined, name }, file), onSuccess: () => qc.invalidateQueries({ queryKey: ['vault'] }) })
  const valid = Boolean(file) || /^https?:\/\/\S+$/i.test(link.trim())
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Add a document">
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          who((name) =>
            add
              .mutateAsync(name)
              .then(() => {
                toast.success('Added')
                onOpenChange(false)
                setLabel('')
                setLink('')
                setFile(null)
              })
              .catch((err) => toast.error(errorText(err, 'Could not add it')))
          )
        }}
      >
        <input className="field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="What it is — e.g. Our logo files" />
        <select className="field" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Kind">
          {Object.entries(CATEGORY).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <label className="grid gap-1 text-sm">
          <span className="text-xs text-muted">A PDF or a picture, up to 10 MB</span>
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </label>
        <input className="field" value={link} onChange={(e) => setLink(e.target.value)} placeholder="…or a link (Google Drive, Dropbox)" />
        <button type="submit" className="btn btn-brand" disabled={!valid || add.isPending}>
          Add it
        </button>
      </form>
    </Modal>
  )
}

export default function VaultPage() {
  const { data, isLoading } = useQuery({ queryKey: ['vault'], queryFn: getVault })
  const [dlg, setDlg] = useState<null | 'login' | 'document'>(null)
  return (
    <>
      <div>
        <h1 className="text-2xl font-black sm:text-3xl">Logins &amp; files</h1>
        <p className="text-sm text-muted">Your logins and documents, kept safe with us.</p>
      </div>
      <p className="card flex items-start gap-3 p-4 text-sm">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand" />
        <span>Passwords are kept encrypted. On our side only our admin and CEO can see them, and every time a password is shown — by you or by us — it is noted here.</span>
      </p>
      {isLoading || !data ? (
        <Loading />
      ) : (
        <>
          <Section
            title="Logins"
            action={
              <button type="button" className="inline-flex items-center gap-1 text-sm font-bold text-brand" onClick={() => setDlg('login')}>
                <Plus className="size-4" /> Add
              </button>
            }
          >
            {data.logins.length ? <ul className={cn('card divide-y divide-line')}>{data.logins.map((i) => <Login key={i._id} item={i} />)}</ul> : <Empty>No logins yet. Add your Instagram and Facebook so we can manage them.</Empty>}
          </Section>
          <Section
            title="Documents"
            action={
              <button type="button" className="inline-flex items-center gap-1 text-sm font-bold text-brand" onClick={() => setDlg('document')}>
                <Plus className="size-4" /> Add
              </button>
            }
          >
            {data.documents.length ? <ul className="card divide-y divide-line">{data.documents.map((i) => <Document key={i._id} item={i} />)}</ul> : <Empty>No documents yet — your agreement, your brand kit.</Empty>}
          </Section>
          <AddLogin vault={data} open={dlg === 'login'} onOpenChange={(v) => setDlg(v ? 'login' : null)} />
          <AddDocument open={dlg === 'document'} onOpenChange={(v) => setDlg(v ? 'document' : null)} />
        </>
      )}
    </>
  )
}
