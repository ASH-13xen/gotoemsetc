import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2, MessageSquarePlus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useCreateAttendanceRequest } from '@/hooks/useAttendanceRequests'
import type { CreateAttendanceRequestInput } from '@/api/attendanceRequests.api'

function dayValue(daysAgo = 0) {
  return new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10)
}

// What the day should be. The employee picks it here and approving marks
// exactly that — nobody changes it along the way. An evening Short Leave is
// the early-departure flag, as in frontendall's ApplyLeaveDialog.
const CORRECTIONS: { key: string; label: string; ask: Pick<CreateAttendanceRequestInput, 'requestedStatus' | 'requestedHalfDayPeriod' | 'requestedEarlyDeparture'> }[] = [
  { key: 'P', label: 'Present', ask: { requestedStatus: 'P' } },
  { key: 'L', label: 'Late', ask: { requestedStatus: 'L' } },
  { key: 'SL_morning', label: 'Short Leave — morning (before 11:30 AM)', ask: { requestedStatus: 'SL' } },
  { key: 'SL_evening', label: 'Short Leave — evening (left early)', ask: { requestedEarlyDeparture: true } },
  { key: 'H_first', label: 'Half Day — first half', ask: { requestedStatus: 'H', requestedHalfDayPeriod: 'first_half' } },
  { key: 'H_second', label: 'Half Day — second half', ask: { requestedStatus: 'H', requestedHalfDayPeriod: 'second_half' } },
  { key: 'W', label: 'Work From Home', ask: { requestedStatus: 'W' } },
]

// Worker-facing — lets them ask for a specific day's attendance to be
// corrected rather than editing it themselves (they only have read access).
export function RequestModificationDialog() {
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(dayValue())
  const [correction, setCorrection] = useState('')
  const [reason, setReason] = useState('')
  // Overtime worked on the same day, sent in one go.
  const [addOvertime, setAddOvertime] = useState(false)
  const [overtimeMinutes, setOvertimeMinutes] = useState('')
  const [overtimeReason, setOvertimeReason] = useState('')
  const createRequest = useCreateAttendanceRequest()

  const onSubmit = () => {
    const chosen = CORRECTIONS.find((c) => c.key === correction)
    if (!chosen) {
      toast.error('Choose what this day should be')
      return
    }
    if (!reason.trim()) {
      toast.error('Please say why')
      return
    }
    const minutes = Number(overtimeMinutes)
    if (addOvertime && (!Number.isInteger(minutes) || minutes < 1)) {
      toast.error('Enter the overtime in whole minutes')
      return
    }
    createRequest.mutate(
      { date, reason, ...chosen.ask, ...(addOvertime ? { overtime: { minutes, reason: overtimeReason.trim() || undefined } } : {}) },
      {
        onSuccess: ({ overtimeError }) => {
          if (overtimeError) toast.warning(`Correction sent, but not the overtime: ${overtimeError}`)
          else toast.success(addOvertime ? 'Correction and overtime sent for approval' : 'Request sent for approval')
          setOpen(false)
          setCorrection('')
          setReason('')
          setAddOvertime(false)
          setOvertimeMinutes('')
          setOvertimeReason('')
        },
        onError: (err) =>
          toast.error((err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Could not send request'),
      }
    )
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="rounded-xl">
          <MessageSquarePlus className="size-4" />
          Request Modification
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request an attendance correction</DialogTitle>
          <DialogDescription>
            Pick the day and what it should be. Approving marks exactly that — it can't be changed later, only approved or
            rejected. One correction per day — overtime for the same day can go with it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="requestDate">Date</Label>
            <Input
              id="requestDate"
              type="date"
              min={dayValue(2)}
              max={dayValue()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>What should this day be?</Label>
            <Select value={correction} onValueChange={setCorrection}>
              <SelectTrigger>
                <SelectValue placeholder="Choose…" />
              </SelectTrigger>
              <SelectContent>
                {CORRECTIONS.map((c) => (
                  <SelectItem key={c.key} value={c.key}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 rounded-xl border border-border bg-secondary/30 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="size-4 accent-primary" checked={addOvertime} onChange={(e) => setAddOvertime(e.target.checked)} />
              I also worked overtime that day
            </label>
            {addOvertime ? (
              <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <div className="grid gap-1.5">
                  <Label htmlFor="requestOvertime">Minutes</Label>
                  <Input id="requestOvertime" type="number" min={1} step={1} inputMode="numeric" placeholder="e.g. 90" value={overtimeMinutes} onChange={(e) => setOvertimeMinutes(e.target.value)} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="requestOvertimeReason">What was it for?</Label>
                  <Input id="requestOvertimeReason" maxLength={1000} placeholder="Leave empty to use the reason below" value={overtimeReason} onChange={(e) => setOvertimeReason(e.target.value)} />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Sent together, decided separately — the correction first, then the overtime. It counts only once HR approves it.
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Only overtime? Use "Apply for leave / overtime" on your dashboard.</p>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="requestReason">Why?</Label>
            <Textarea
              id="requestReason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="I scanned in but it's showing as absent…"
            />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={onSubmit} disabled={createRequest.isPending}>
            {createRequest.isPending && <Loader2 className="size-4 animate-spin" />}
            {addOvertime ? 'Send both' : 'Send request'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
