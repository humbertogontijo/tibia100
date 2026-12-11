/**
 * The live Cyclopedia reading session for `ScreenshotImport`: sharing the game's window, watching it
 * (../lib/liveCapture, loaded only once a window is shared), keeping audio running for the cues and
 * asking before a reload ends the share. Everything is released on `stop`, when the player stops
 * sharing from the browser, or when the component unmounts.
 */
import { useEffect, useRef, useState } from 'react'
import { holdAudio } from '../lib/alarm'
import type { LivePage, LiveState } from '../lib/liveCapture'
import { scanLog } from '../lib/scanDiagnostics'
import { shareWindow } from '../lib/shareWindow'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * `live`: null while not sharing, else whether the Cyclopedia window was found yet. `start` must be
 * called from a click. `onPage` gets each new page; `onError` a reader that couldn't be loaded.
 */
export function useLiveCapture(
  onPage: (p: LivePage) => void,
  onError: (message: string) => void,
): { live: LiveState | null; start: () => Promise<void>; stop: () => void } {
  const [live, setLive] = useState<LiveState | null>(null)
  const stopLive = useRef<(() => void) | null>(null)
  const mounted = useRef(true)
  // The latest callbacks: the session outlives the render that started it.
  const handlers = useRef({ onPage, onError })
  handlers.current = { onPage, onError }

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      stopLive.current?.()
      stopLive.current = null
    }
  }, [])

  function stop() {
    stopLive.current?.()
    stopLive.current = null
    setLive(null)
  }

  async function start() {
    // Held from the click itself: once the picker has been awaited, Safari no longer counts it as one.
    const release = holdAudio()
    let stream: MediaStream
    try {
      stream = await shareWindow()
    } catch (e) {
      // The player closed the picker, or the browser refused.
      release()
      scanLog()?.event('shareFailed', { name: e instanceof Error ? e.name : null, message: message(e) })
      return
    }
    const quit = () => {
      stream.getTracks().forEach((t) => t.stop())
      release()
    }
    let watchWindow: typeof import('../lib/liveCapture').watchWindow
    try {
      ;({ watchWindow } = await import('../lib/liveCapture'))
    } catch (e) {
      quit()
      handlers.current.onError(message(e))
      return
    }
    // Closed while the picker or the reader was loading: nothing to watch for.
    if (!mounted.current) return quit()
    const end = watchWindow(stream, { state: setLive, page: (p) => handlers.current.onPage(p), ended: stop })
    // A reload or a closed tab ends the share for good (and silently): ask first.
    const guard = (e: BeforeUnloadEvent) => {
      scanLog()?.event('leaveAsked', {})
      e.preventDefault()
    }
    window.addEventListener('beforeunload', guard)
    stopLive.current = () => {
      window.removeEventListener('beforeunload', guard)
      end()
      release()
    }
  }

  return { live, start, stop }
}
