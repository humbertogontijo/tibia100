/**
 * Sharing the game's window, for reading the Cyclopedia live (./liveCapture). Kept apart so the
 * picker opens straight from the click, before the reader loads.
 */

export function canShareWindow(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
}

/** Ask the player to pick the game's window. Call from a click. */
export function shareWindow(): Promise<MediaStream> {
  return navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'window', frameRate: 5 },
    audio: false,
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
  } as DisplayMediaStreamOptions)
}
