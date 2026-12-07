import { labels } from '../i18n'

/**
 * Synthesized alarm sounds and a scheduler that queues them on the Web Audio clock.
 *
 * Browsers throttle timers in background tabs (to about once a minute), but sounds already queued
 * on a running AudioContext play exactly on time. So the scheduler keeps the next few minutes of
 * alarms queued and tops the queue up from a timer; a late timer only delays the top-up, never a
 * sound.
 *
 * Autoplay policy: an AudioContext only runs after a user gesture on the page. The scheduler can
 * start any time but queues nothing until audio is running (sounds queued on a suspended clock
 * would play late), so callers should `unlockAudio()` from a click and show `audioLocked()`.
 */

export type AlarmSound = 'pulse' | 'chime' | 'bell' | 'horn'
export const ALARM_SOUNDS: Record<AlarmSound, string> = labels({
  pulse: 'sound.pulse',
  chime: 'sound.chime',
  bell: 'sound.bell',
  horn: 'sound.horn',
})

export type AlarmSettings = { sound: AlarmSound; volume: number; repeats: number }

const BASE_GAIN = 0.06
const REPEAT_GAP_S = 0.9
const DURATION_S: Record<AlarmSound, number> = { chime: 0.55, pulse: 0.65, bell: 0.85, horn: 1.15 }

let shared: AudioContext | null = null

function context(): AudioContext | null {
  if (shared && shared.state !== 'closed') return shared
  const Ctx =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  shared = Ctx ? new Ctx() : null
  return shared
}

/** Resume audio; call from a user gesture (click, key press). */
export function unlockAudio(): void {
  void context()?.resume()
}

/** True while the browser holds audio back until the user interacts with the page. */
export function audioLocked(): boolean {
  const ctx = context()
  return !!ctx && ctx.state !== 'running'
}

/** Subscribe to audio running/suspended changes. */
export function onAudioStateChange(fn: () => void): () => void {
  const ctx = context()
  ctx?.addEventListener('statechange', fn)
  return () => ctx?.removeEventListener('statechange', fn)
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
  void ctx.resume()
  playAlarm(ctx, null, s, ctx.currentTime + 0.05)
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
    void ctx.resume()
    if (this.timer == null) {
      this.timer = window.setInterval(() => this.topUp(), TOP_UP_EVERY_MS)
      // Re-queue when audio (re)starts: anything queued on a suspended clock would be late.
      this.unsubscribe = onAudioStateChange(() => {
        this.clearQueue()
        this.topUp()
      })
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
    if (this.timer != null) window.clearInterval(this.timer)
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
    if (ctx.state !== 'running') {
      void ctx.resume()
      return
    }
    const now = Date.now()
    for (const at of this.times()) {
      if (at < now - 500 || at > now + QUEUE_AHEAD_MS || this.queued.has(at)) continue
      this.queued.add(at)
      playAlarm(ctx, this.nodes, this.settings, ctx.currentTime + Math.max(0, (at - now) / 1000))
    }
    for (const at of this.queued) if (at < now - 60_000) this.queued.delete(at)
  }
}
