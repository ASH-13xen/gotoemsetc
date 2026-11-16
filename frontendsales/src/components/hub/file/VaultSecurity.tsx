import { useState } from 'react'
import { toast } from 'sonner'
import { Copy, Download, KeyRound, Loader2, LockKeyhole, ShieldAlert, ShieldCheck } from 'lucide-react'
import { errorMessage, makeRecoveryCode, unlockVault, type VaultKeyStatus } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { copy } from '../PostSheet'
import { fmtDate } from '../bits'

// The vault's key, for admin and the CEO. Client passwords are encrypted with
// the vault's own key; a recovery code unlocks it if the server's key ever
// changes — so admin never loses access to a client's password. The code is
// shown once: save it somewhere safe (a password manager, or printed).

function CodeDialog({ code, onClose }: { code: string; onClose: () => void }) {
  const [saved, setSaved] = useState(false)
  const download = () => {
    const text = `GoToFriend EMS — client vault recovery code\n\n${code}\n\nMade ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}.\nIt unlocks the client vault if the server's key ever changes (CMS → a client → Vault → Unlock).\nKeep it somewhere safe. Anyone with it and the database can read the vault.\n`
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'client-vault-recovery-code.txt'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  return (
    <Dialog open onOpenChange={(v) => !v && saved && onClose()}>
      <DialogContent className="max-w-lg" onInteractOutside={(e) => !saved && e.preventDefault()} onEscapeKeyDown={(e) => !saved && e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Save this recovery code now</DialogTitle>
          <DialogDescription>It is shown only once. If the server’s key ever changes, an admin types it here to unlock the vault — every client password opens again.</DialogDescription>
        </DialogHeader>
        <p className="rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 px-4 py-4 text-center font-mono text-lg font-bold tracking-wider break-all select-all" data-recovery-code>
          {code}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => copy(code, 'Recovery code copied')}>
            <Copy className="size-4" /> Copy
          </Button>
          <Button variant="outline" size="sm" onClick={download}>
            <Download className="size-4" /> Download as a file
          </Button>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4" />
          I’ve saved it somewhere safe
        </label>
        <DialogFooter>
          <Button disabled={!saved} onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function VaultSecurity({ status }: { status: VaultKeyStatus }) {
  const [code, setCode] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const [typed, setTyped] = useState('')
  const make = useHubMutation(() => makeRecoveryCode())
  const unlock = useHubMutation(() => unlockVault(typed))
  const newCode = () =>
    make
      .mutateAsync(undefined)
      .then(setCode)
      .catch((err) => toast.error(errorMessage(err, 'Could not make a recovery code')))

  if (status.locked)
    return (
      <section className="grid gap-3 rounded-2xl border-2 border-red-300 bg-red-50 p-4 text-red-950" data-vault-locked>
        <p className="flex items-start gap-2 text-sm">
          <LockKeyhole className="mt-0.5 size-5 shrink-0" />
          <span>
            <b>The vault is locked.</b> The server’s key has changed, so client passwords can’t be opened until an admin types the recovery code. Nothing is lost.
          </span>
        </p>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            unlock
              .mutateAsync(undefined)
              .then(() => {
                toast.success('Unlocked — every password opens again')
                setTyped('')
              })
              .catch((err) => toast.error(errorMessage(err, 'Could not unlock it')))
          }}
        >
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" className="h-9 max-w-sm bg-white font-mono" autoComplete="off" />
          <Button type="submit" size="sm" className="h-9" disabled={typed.replace(/[^a-z0-9]/gi, '').length < 8 || unlock.isPending}>
            {unlock.isPending ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />} Unlock
          </Button>
        </form>
      </section>
    )

  return (
    <>
      <section className={cn('flex flex-wrap items-center gap-3 rounded-2xl border p-3.5', status.recoverySet ? 'border-border bg-card' : 'border-amber-300 bg-amber-50 text-amber-950')} data-vault-security>
        {status.recoverySet ? <ShieldCheck className="size-5 shrink-0 text-emerald-600" /> : <ShieldAlert className="size-5 shrink-0" />}
        <p className="min-w-0 flex-1 text-sm">
          {status.recoverySet ? (
            <>
              Protected by a recovery code{status.recoverySetAt ? `, made ${fmtDate(status.recoverySetAt)}` : ''}
              {status.recoverySetByName ? ` by ${status.recoverySetByName}` : ''}. If the server’s key ever changes, it unlocks the vault.
            </>
          ) : (
            <>
              <b>Make a recovery code.</b> It lets admin unlock the vault if the server’s key ever changes — without one, client passwords could be lost.
            </>
          )}
        </p>
        {status.recoverySet && sure ? (
          <span className="flex flex-wrap items-center gap-2 text-xs">
            The code saved now stops working.
            <Button size="sm" variant="destructive" className="h-8" onClick={() => newCode().finally(() => setSure(false))} disabled={make.isPending}>
              {make.isPending && <Loader2 className="size-4 animate-spin" />}
              Make a new one
            </Button>
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setSure(false)}>
              Keep it
            </Button>
          </span>
        ) : (
          <Button size="sm" variant={status.recoverySet ? 'outline' : 'default'} onClick={() => (status.recoverySet ? setSure(true) : newCode())} disabled={make.isPending}>
            {make.isPending && <Loader2 className="size-4 animate-spin" />}
            {status.recoverySet ? 'Make a new code' : 'Make the recovery code'}
          </Button>
        )}
      </section>
      {code && <CodeDialog code={code} onClose={() => setCode(null)} />}
    </>
  )
}
