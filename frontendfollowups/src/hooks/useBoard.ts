import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import * as api from '@/api/board.api'
import { API_BASE } from '@/api/client'
import { getToken } from '@/lib/authStorage'

// My work, the live team board, client progress and the day's report. They
// refresh the moment anything changes (useLiveUpdates below) — and every 15
// seconds anyway, in case the live connection is down.
const KEY = ['board']
const FALLBACK = 15_000

export const useMyWork = () => useQuery({ queryKey: [...KEY, 'me'], queryFn: api.getMyWork, refetchInterval: FALLBACK })
// The menu's count: everything on you (what you are doing included), as My work counts it. Shares
// My work's data; refreshed by the live updates and once a minute.
export function useOnYouCount() {
  const { data } = useQuery({ queryKey: [...KEY, 'me'], queryFn: api.getMyWork, refetchInterval: 60_000 })
  const s = data?.sections
  return s ? s.doing.length + s.changes.length + s.todo.length + s.approve.length + s.client.length : 0
}
export const useLiveBoard = (enabled = true) => useQuery({ queryKey: [...KEY, 'people'], queryFn: api.getLiveBoard, enabled, refetchInterval: FALLBACK, retry: false })
export const useIdleReport = (date: string, enabled = true) => useQuery({ queryKey: [...KEY, 'idle', date], queryFn: () => api.getIdleReport(date), enabled, refetchInterval: 60_000, retry: false })
export const useClientsProgress = (month: string) => useQuery({ queryKey: [...KEY, 'clients', month], queryFn: () => api.getClientsProgress(month), refetchInterval: FALLBACK })
export const useClientBoard = (id: string | undefined, month: string) =>
  useQuery({ queryKey: [...KEY, 'client', id, month], queryFn: () => api.getClientBoard(id!, month), enabled: Boolean(id), refetchInterval: FALLBACK, retry: false })

const errorText = (err: unknown) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'That didn’t work — try again'

// Every change refreshes the board, the tickets and the timer.
export function useBoardMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>, success?: string | ((r: TResult) => string)) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['work'] })
      if (success) toast.success(typeof success === 'function' ? success(r) : success)
    },
    onError: (err) => toast.error(errorText(err)),
  })
}

// Live updates: the server says "something changed" (GET /board/stream) and
// the open screens fetch again. Reconnects on its own; `live` says whether it
// is connected right now.
let liveState = false
const listeners = new Set<(v: boolean) => void>()
const setLive = (v: boolean) => {
  liveState = v
  listeners.forEach((l) => l(v))
}
export function useLiveConnected() {
  const [v, setV] = useState(liveState)
  useEffect(() => {
    listeners.add(setV)
    return () => {
      listeners.delete(setV)
    }
  }, [])
  return v
}

export function useLiveUpdates(enabled: boolean) {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let ctrl: AbortController | null = null
    let wait = 1000
    const refresh = () => {
      if (timer.current) return
      timer.current = setTimeout(() => {
        timer.current = null
        qc.invalidateQueries({ queryKey: KEY })
        qc.invalidateQueries({ queryKey: ['work', 'timer'] })
        qc.invalidateQueries({ queryKey: ['tickets'] })
      }, 250)
    }
    const run = async () => {
      while (!stopped) {
        ctrl = new AbortController()
        try {
          const res = await fetch(`${API_BASE}/board/stream`, { headers: { Authorization: `Bearer ${getToken() || ''}` }, signal: ctrl.signal, cache: 'no-store' })
          if (!res.ok || !res.body) throw new Error('stream')
          setLive(true)
          wait = 1000
          // Catch up on anything missed while it was down.
          refresh()
          const reader = res.body.getReader()
          const dec = new TextDecoder()
          let buf = ''
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            buf += dec.decode(value, { stream: true })
            let i = buf.indexOf('\n\n')
            while (i >= 0) {
              const chunk = buf.slice(0, i)
              buf = buf.slice(i + 2)
              if (/^event: change/m.test(chunk)) refresh()
              i = buf.indexOf('\n\n')
            }
          }
        } catch {
          // reconnect below
        }
        setLive(false)
        if (stopped) break
        await new Promise((r) => setTimeout(r, wait))
        wait = Math.min(wait * 2, 30_000)
      }
    }
    run()
    return () => {
      stopped = true
      ctrl?.abort()
      setLive(false)
    }
  }, [enabled, qc])
}
