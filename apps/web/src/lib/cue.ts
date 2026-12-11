/**
 * The Cyclopedia reader's feedback sounds for pages caught live (`ScreenshotImport`), played through
 * the alarms' shared audio context (./alarm), which `holdAudio` keeps running while the tab is hidden.
 */
import { BASE_GAIN, runningAudio } from './alarm'

/**
 * One soft note for a cue: quick attack, then an exponential fade (a struck sound, not a beep),
 * optionally gliding to `to` Hz.
 */
function note(ctx: AudioContext, at: number, freq: number, dur: number, gain: number, type: OscillatorType, to?: number) {
  const osc = ctx.createOscillator()
  const env = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, at)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + dur)
  env.gain.setValueAtTime(0.0001, at)
  env.gain.exponentialRampToValueAtTime(gain, at + 0.012)
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  osc.connect(env)
  env.connect(ctx.destination)
  osc.start(at)
  osc.stop(at + dur + 0.02)
}

/**
 * A short sound for the page reader. `ok`: a rising major arpeggio (C6 E6 G6, the last left to ring),
 * the usual "done" chime. `miss`: two falling low notes with a sag in pitch, the usual "uh-oh".
 * Silent until audio was started from a click (`unlockAudio`, `holdAudio`).
 */
export function cue(kind: 'ok' | 'miss'): void {
  const ctx = runningAudio()
  if (!ctx) return
  const t0 = ctx.currentTime + 0.02
  if (kind === 'ok') {
    const notes = [1046.5, 1318.5, 1568]
    notes.forEach((f, i) => {
      const last = i === notes.length - 1
      note(ctx, t0 + i * 0.075, f, last ? 0.45 : 0.16, BASE_GAIN * 1.4, 'sine')
      // A faint octave above gives the chime a bell-like edge.
      note(ctx, t0 + i * 0.075, f * 2, last ? 0.25 : 0.1, BASE_GAIN * 0.25, 'sine')
    })
  } else {
    note(ctx, t0, 311.1, 0.2, BASE_GAIN * 1.6, 'triangle', 300)
    note(ctx, t0 + 0.2, 233.1, 0.38, BASE_GAIN * 1.6, 'triangle', 210)
  }
}
