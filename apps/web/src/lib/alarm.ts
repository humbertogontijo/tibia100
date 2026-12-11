import { labels } from '../i18n'

/**
 * Synthesized alarm sounds and a scheduler that queues them on the Web Audio clock.
 *
 * Browsers throttle timers in background tabs (to about once a minute), but sounds already queued
 * on a running AudioContext play exactly on time. So the scheduler keeps the next few minutes of
 * alarms queued and tops the queue up from a timer; a late timer only delays the top-up, never a
 * sound.
 *
 * Keep-alive: a bare AudioContext in a hidden, quiet tab can be suspended (Safari, audio-device
 * changes) or the tab frozen or discarded (Chrome Memory Saver), silencing everything queued. While
 * a scheduler runs, a looping clip plays through the context: a 20 Hz tone at about -55 dBFS, far
 * below hearing at that pitch, but loud enough (Chrome's cutoff is about -72 dBFS) that the browser
 * treats the tab as playing audio and leaves it running. A watchdog resumes the context and the
 * loop when either stops, and `audioLocked()` reports true when it cannot.
 *
 * Autoplay policy: audio only starts after a user gesture on the page. The scheduler can start any
 * time but queues nothing until audio is running (sounds queued on a suspended clock would play
 * late), so callers should `unlockAudio()` from a click and show `audioLocked()`.
 */

export type AlarmSound = 'pulse' | 'chime' | 'bell' | 'horn'
export const ALARM_SOUNDS: Record<AlarmSound, string> = labels({
  pulse: 'sound.pulse',
  chime: 'sound.chime',
  bell: 'sound.bell',
  horn: 'sound.horn',
})

export type AlarmSettings = { sound: AlarmSound; volume: number; repeats: number }

/** The loudness every sound here is scaled from (`cue.ts` too). */
export const BASE_GAIN = 0.06
const REPEAT_GAP_S = 0.9
const DURATION_S: Record<AlarmSound, number> = { chime: 0.55, pulse: 0.65, bell: 0.85, horn: 1.15 }

let shared: AudioContext | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((fn) => fn())

function context(): AudioContext | null {
  if (shared && shared.state !== 'closed') return shared
  const Ctx =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  shared = Ctx ? new Ctx() : null
  shared?.addEventListener('statechange', () => {
    watchdog()
    notify()
  })
  return shared
}

// ---- keep-alive loop ----

const KEEP_ALIVE_HZ = 20
const KEEP_ALIVE_AMPLITUDE = 60 // of 32767: about -55 dBFS peak

let keepAliveWanted = 0
let loop: HTMLAudioElement | null = null
let loopSource: MediaElementAudioSourceNode | null = null
let loopUrl: string | null = null

/** One second of a quiet 20 Hz sine as 16-bit mono WAV; whole cycles, so it loops seamlessly. */
function keepAliveClipUrl(): string {
  if (loopUrl) return loopUrl
  const rate = 8000
  const samples = rate
  const view = new DataView(new ArrayBuffer(44 + samples * 2))
  const text = (at: number, str: string) => [...str].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples * 2, true)
  for (let i = 0; i < samples; i++)
    view.setInt16(44 + i * 2, Math.round(KEEP_ALIVE_AMPLITUDE * Math.sin((2 * Math.PI * KEEP_ALIVE_HZ * i) / rate)), true)
  loopUrl = URL.createObjectURL(new Blob([view.buffer], { type: 'audio/wav' }))
  return loopUrl
}

function startLoop(ctx: AudioContext): void {
  if (loopSource && loopSource.context !== ctx) stopLoop() // a source is bound to one context for life
  if (!loop) {
    loop = new Audio(keepAliveClipUrl())
    loop.loop = true
    loop.preload = 'auto'
    loop.addEventListener('pause', () => {
      watchdog()
      notify()
    })
    loop.addEventListener('playing', notify)
    loopSource = ctx.createMediaElementSource(loop)
    loopSource.connect(ctx.destination)
  }
  if (loop.paused) void loop.play().catch(() => notify())
}

function stopLoop(): void {
  try {
    loopSource?.disconnect()
  } catch {
    /* already disconnected */
  }
  loopSource = null
  if (loop) {
    const el = loop
    loop = null // before pause(), so its pause event doesn't restart it
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
  if (loopUrl) URL.revokeObjectURL(loopUrl)
  loopUrl = null
}

/** Resume whatever stopped: the context, and the keep-alive loop while a scheduler wants it. */
function watchdog(): void {
  const ctx = shared
  if (!ctx || ctx.state === 'closed') return
  if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  if (keepAliveWanted > 0) startLoop(ctx)
}

if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    watchdog()
    notify()
  })

/** Resume audio; call from a user gesture (click, key press). */
export function unlockAudio(): void {
  const ctx = context()
  if (!ctx) return
  void ctx.resume().catch(() => {})
  if (keepAliveWanted > 0) startLoop(ctx)
}

/**
 * True while audio can't play: the browser holds it back until the user interacts with the page,
 * or something stopped it (the OS, a media key pausing the keep-alive loop).
 */
export function audioLocked(): boolean {
  const ctx = context()
  if (!ctx) return false
  return ctx.state !== 'running' || (keepAliveWanted > 0 && (!loop || loop.paused))
}

/** Subscribe to changes in whether audio can play. */
export function onAudioStateChange(fn: () => void): () => void {
  context()
  listeners.add(fn)
  return () => listeners.delete(fn)
}

type Tracked = Set<AudioScheduledSourceNode>

function tone(
  ctx: AudioContext,
  dest: AudioNode,
  nodes: Tracked | null,
  at: number,
  freq: number,
  dur: number,
  gain: number,
  type: OscillatorType = 'square',
) {
  const osc = ctx.createOscillator()
  const env = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, at)
  env.gain.setValueAtTime(0, at)
  env.gain.linearRampToValueAtTime(gain, at + 0.006)
  env.gain.linearRampToValueAtTime(0, at + dur)
  osc.connect(env)
  env.connect(dest)
  osc.start(at)
  osc.stop(at + dur + 0.04)
  if (nodes) {
    nodes.add(osc)
    osc.addEventListener('ended', () => nodes.delete(osc), { once: true })
  }
}

function playOnce(ctx: AudioContext, nodes: Tracked | null, sound: AlarmSound, t0: number, gain: number) {
  const dest = ctx.destination
  switch (sound) {
    case 'chime':
      tone(ctx, dest, nodes, t0, 1318.5, 0.32, gain, 'sine')
      tone(ctx, dest, nodes, t0, 2637, 0.18, gain * 0.25, 'sine')
      tone(ctx, dest, nodes, t0 + 0.04, 987.8, 0.22, gain * 0.2, 'sine')
      break
    case 'pulse':
      for (let i = 0; i < 3; i++) tone(ctx, dest, nodes, t0 + i * 0.2, 880, 0.11, gain)
      break
    case 'bell':
      ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ctx, dest, nodes, t0 + i * 0.17, f, 0.14, gain * 0.9))
      break
    case 'horn':
      ;[440, 554.37, 440, 554.37, 440, 554.37].forEach((f, i) =>
        tone(ctx, dest, nodes, t0 + i * 0.17, f, 0.14, gain * 0.85),
      )
      break
  }
}

function playAlarm(ctx: AudioContext, nodes: Tracked | null, s: AlarmSettings, t0: number) {
  const gain = BASE_GAIN * (Math.max(0, Math.min(100, s.volume)) / 100)
  if (gain <= 0) return
  const step = DURATION_S[s.sound] + REPEAT_GAP_S
  for (let r = 0; r < Math.max(1, s.repeats); r++) playOnce(ctx, nodes, s.sound, t0 + r * step, gain)
}

/** Play an alarm right now (call from a click handler). */
export function previewAlarm(s: AlarmSettings): void {
  const ctx = context()
  if (!ctx) return
  void ctx.resume().catch(() => {})
  playAlarm(ctx, null, s, ctx.currentTime + 0.05)
}

/** The shared audio context when it's running (started from a click), else null. */
export function runningAudio(): AudioContext | null {
  const ctx = context()
  return ctx?.state === 'running' ? ctx : null
}

/**
 * Keep audio running in a hidden tab (see the keep-alive notes above) until the returned function
 * is called. Call from a user gesture.
 */
export function holdAudio(): () => void {
  const ctx = context()
  if (!ctx) return () => {}
  void ctx.resume().catch(() => {})
  keepAliveWanted++
  startLoop(ctx)
  let held = true
  return () => {
    if (held && --keepAliveWanted === 0) stopLoop()
    held = false
  }
}

const QUEUE_AHEAD_MS = 10 * 60_000
const TOP_UP_EVERY_MS = 20_000

/** Keeps the next few minutes of alarms queued on the audio clock. */
export class AlarmScheduler {
  private nodes: Tracked = new Set()
  private queued = new Set<number>()
  private timer: number | null = null
  private times: () => number[] = () => []
  private settings: AlarmSettings = { sound: 'pulse', volume: 70, repeats: 1 }

  private unsubscribe: (() => void) | null = null

  /**
   * Start (or update) the schedule. Sounds are queued once audio runs: right away when it already
   * does, else as soon as the page gets a user gesture. Returns false when audio is unavailable.
   */
  start(times: () => number[], settings: AlarmSettings): boolean {
    const ctx = context()
    if (!ctx) return false
    void ctx.resume().catch(() => {})
    if (this.timer == null) {
      keepAliveWanted++
      startLoop(ctx)
      this.timer = window.setInterval(() => this.topUp(), TOP_UP_EVERY_MS)
      // Re-queue when the audio clock (re)starts: anything queued on a suspended clock would be late.
      const requeue = () => {
        this.clearQueue()
        this.topUp()
      }
      ctx.addEventListener('statechange', requeue)
      this.unsubscribe = () => ctx.removeEventListener('statechange', requeue)
    }
    this.update(times, settings)
    return true
  }

  /** Replace the schedule/settings (drops everything already queued). */
  update(times: () => number[], settings: AlarmSettings): void {
    this.times = times
    this.settings = settings
    this.clearQueue()
    if (this.running) this.topUp()
  }

  get running(): boolean {
    return this.timer != null
  }

  stop(): void {
    if (this.timer != null) {
      window.clearInterval(this.timer)
      if (--keepAliveWanted === 0) stopLoop()
    }
    this.timer = null
    this.unsubscribe?.()
    this.unsubscribe = null
    this.clearQueue()
  }

  private clearQueue(): void {
    for (const n of this.nodes) {
      try {
        n.stop()
      } catch {
        /* already stopped */
      }
    }
    this.nodes.clear()
    this.queued.clear()
  }

  private topUp(): void {
    const ctx = context()
    if (!ctx) return
    watchdog()
    if (ctx.state !== 'running') return
    const now = Date.now()
    for (const at of this.times()) {
      if (at < now - 500 || at > now + QUEUE_AHEAD_MS || this.queued.has(at)) continue
      this.queued.add(at)
      playAlarm(ctx, this.nodes, this.settings, ctx.currentTime + Math.max(0, (at - now) / 1000))
    }
    for (const at of this.queued) if (at < now - 60_000) this.queued.delete(at)
  }
}
