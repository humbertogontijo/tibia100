/**
 * The outfit editor: the site's take on the game's "Customise Character" window, laid out like
 * the client's (preview on top, configure + change appearance below it, the filtered list on the
 * right). Pick an outfit, addons, a mount and the colours of each part; Copy / Paste use the
 * game's clipboard code, so a look moves between the site and the game client both ways.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { t, useLang } from '../i18n'
import {
  decodeOutfitCode,
  encodeOutfitCode,
  PALETTE_COLUMNS,
  PALETTE_SIZE,
  paletteCss,
  type OutfitColors,
} from '../lib/outfitCode'
import {
  defaultLook,
  DEFAULT_COLORS,
  lookFor,
  lookForSex,
  lookToPreset,
  outfitOfLook,
  presetToLook,
  type CharacterLook,
} from '../lib/outfitLook'
import { IconPaste, IconSearch } from './icons'
import { Dialog, useToast } from './ui'
import { LookSprite, MountArt, OutfitArt } from './LookSprite'

// ---- the editor --------------------------------------------------------------------------

type Part = keyof OutfitColors
const PARTS: Part[] = ['head', 'torso', 'legs', 'detail']
const PART_LABEL = {
  head: 'look.head',
  torso: 'look.primary',
  legs: 'look.secondary',
  detail: 'look.detail',
} as const

type Target = 'outfit' | 'mount'

const PASTE_KEYS =
  typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform) ? '⌘V' : 'Ctrl+V'

/**
 * Whether a button may read the clipboard without the browser stepping in each time. Chromium
 * asks once and then reads quietly; Safari and Firefox pop a one-item "Paste" menu on every read
 * (they don't support the `clipboard-read` permission, so the query throws), so there we ask for
 * the key press instead, which hands the text over with no menu.
 */
async function canReadClipboardQuietly(): Promise<boolean> {
  if (!navigator.clipboard?.readText || !navigator.permissions?.query) return false
  try {
    const s = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName })
    return s.state !== 'denied'
  } catch {
    return false
  }
}

async function readClipboard(): Promise<string | null> {
  try {
    return await navigator.clipboard.readText()
  } catch {
    return null
  }
}

export function OutfitEditor({
  open,
  onClose,
  catalog,
  character,
  onSave,
}: {
  open: boolean
  onClose: () => void
  catalog: Catalog
  character: Character
  /** undefined: back to the automatic look (the rarest outfit). */
  onSave: (look: CharacterLook | undefined) => void
}) {
  useLang()
  const toast = useToast()
  const start = (): CharacterLook =>
    character.look
      ? { ...character.look, outfit: lookForSex(catalog, character.look.outfit, character.sex) }
      : (defaultLook(catalog, character) ?? {
          outfit: character.sex === 'female' ? 136 : 128,
          addons: 0,
          colors: DEFAULT_COLORS,
          mount: 0,
          mountColors: DEFAULT_COLORS,
          mounted: false,
        })
  const [look, setLook] = useState<CharacterLook>(start)
  const [target, setTarget] = useState<Target>('outfit')
  const [part, setPart] = useState<Part>('head')
  const [query, setQuery] = useState('')
  const [movement, setMovement] = useState(true)
  const [pasteBox, setPasteBox] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [lastMount, setLastMount] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const paletteRef = useRef<HTMLDivElement>(null)

  // Fresh state each time it opens.
  useEffect(() => {
    if (!open) return
    const s = start()
    setLook(s)
    setLastMount(s.mount)
    setTarget('outfit')
    setPart('head')
    setQuery('')
    setPasteBox(false)
    setPasteText('')
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps -- resets the editor only as it opens

  // Bring the chosen entry into view when the list (re)appears.
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => {
      const on = listRef.current?.querySelector<HTMLElement>('.look-item.on')
      const list = listRef.current
      if (on && list) list.scrollTop = on.offsetTop - list.clientHeight / 2 + on.clientHeight / 2
    })
    return () => cancelAnimationFrame(id)
  }, [open, target])

  const current = outfitOfLook(catalog, look.outfit)
  const mountKey = String(look.mount)
  const ownedMounts = useMemo(() => new Set(character.mount), [character.mount])

  const outfits = useMemo(() => {
    const q = query.trim().toLowerCase()
    return catalog.outfit
      .filter((o) => lookFor(o, character.sex) != null)
      .filter((o) => o.key in character.outfit)
      .filter((o) => !q || o.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [catalog, character, query])

  const mounts = useMemo(() => {
    const q = query.trim().toLowerCase()
    return catalog.mount
      .filter((m) => ownedMounts.has(m.key))
      .filter((m) => !q || m.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [catalog, ownedMounts, query])

  const colors = target === 'outfit' ? look.colors : look.mountColors
  const setColors = (next: OutfitColors) =>
    setLook((l) => (target === 'outfit' ? { ...l, colors: next } : { ...l, mountColors: next }))

  const addonOwned = current ? (character.outfit[current.key] ?? -1) : -1
  const noAddons = current?.addonRule === 'none'

  async function copy(kind: 'all' | 'colors') {
    const code = encodeOutfitCode(
      kind === 'all' ? { kind: 'preset', preset: lookToPreset(look) } : { kind: 'colors', colors },
    )
    try {
      await navigator.clipboard.writeText(code)
      toast(kind === 'all' ? t('look.copiedAll') : t('look.copiedColors'))
    } catch {
      setPasteBox(true)
      setPasteText(code)
      toast(t('look.copyFailed'))
    }
  }

  /** Applies a code; false when the text isn't one. */
  function applyCode(text: string): boolean {
    const clip = decodeOutfitCode(text)
    if (!clip) return false
    if (clip.kind === 'colors') {
      setColors(clip.colors)
      toast(t('look.pastedColors'))
    } else {
      const next = presetToLook(catalog, clip.preset, look, character.sex)
      setLook(next)
      if (next.mount) setLastMount(next.mount)
      toast(t('look.pastedAll'))
    }
    return true
  }

  async function paste() {
    if (await canReadClipboardQuietly()) {
      const text = await readClipboard()
      if (text != null && applyCode(text)) {
        setPasteBox(false)
        return
      }
      if (text != null && text.trim()) toast(t('look.notACode'))
    }
    // No quiet read: open the field and let the paste key fill it.
    setPasteText('')
    setPasteBox(true)
  }

  // Ctrl/Cmd+V anywhere in the editor (outside text fields) pastes a code.
  useEffect(() => {
    if (!open) return
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      const text = e.clipboardData?.getData('text') ?? ''
      if (applyCode(text)) {
        e.preventDefault()
        setPasteBox(false)
      } else if (text.trim()) toast(t('look.notACode'))
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  })

  /** Arrow keys walk the palette like the game's grid (one roving tab stop). */
  function paletteKeys(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -PALETTE_COLUMNS, ArrowDown: PALETTE_COLUMNS }[e.key]
    if (step == null) return
    e.preventDefault()
    const next = colors[part] + step
    if (next < 0 || next >= PALETTE_SIZE) return
    setColors({ ...colors, [part]: next })
    paletteRef.current?.querySelector<HTMLElement>(`[data-i="${next}"]`)?.focus()
  }

  const outfitName = current?.name ?? t('look.unknownOutfit', { id: look.outfit })
  const mountName = look.mount ? (catalog.index.mount.get(mountKey)?.name ?? t('look.unknownMount', { id: look.mount })) : null
  const shownMount = look.mounted && mountName ? mountName : t('look.noMount')
  const ownsAddon = (bit: 1 | 2) => addonOwned >= 0 && (addonOwned & bit) !== 0
  const mountEntry = catalog.index.mount.get(mountKey)

  // Only a look this character actually has can be saved (a pasted code may carry anything).
  const problem = !current || !(current.key in character.outfit)
    ? t('look.problemOutfit', { name: outfitName })
    : !noAddons && ([1, 2] as const).some((bit) => look.addons & bit && !ownsAddon(bit))
      ? t('look.problemAddons', { name: outfitName })
      : look.mounted && !(mountEntry && ownedMounts.has(mountEntry.key))
        ? t('look.problemMount', { name: shownMount })
        : null

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide={940}
      title={t('look.title')}
      subtitle={t('look.subtitle')}
      footer={
        <>
          {character.look && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                onSave(undefined)
                onClose()
              }}
            >
              {t('look.reset')}
            </button>
          )}
          <span className="grow" />
          {problem && (
            <span className="look-problem" role="status">
              {problem}
            </span>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={problem != null}
            onClick={() => {
              onSave(look)
              onClose()
            }}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      <div className="look-editor">
        {/* ---- preview ---- */}
        <section className="look-panel look-preview" aria-label={t('look.previewCaption')}>
          <h3 className="look-cap">{t('look.previewCaption')}</h3>
          <div className="look-checks">
            <label>
              <input type="checkbox" checked={movement} onChange={(e) => setMovement(e.target.checked)} />
              {t('look.movement')}
            </label>
          </div>
          <div className={`look-stage${movement ? ' moving' : ''}`}>
            <div className="look-figure" key={`${look.outfit}|${look.addons}|${look.mounted ? look.mount : 0}`}>
              <LookSprite look={look} animate={movement} alt={outfitName} />
            </div>
            <div className="look-nameplate">
              <b>{outfitName}</b>
              {look.mounted && mountName && <span>{mountName}</span>}
            </div>
          </div>
        </section>

        {/* ---- configure ---- */}
        <section className="look-panel look-config" aria-label={t('look.configureCaption')}>
          <h3 className="look-cap">{t('look.configureCaption')}</h3>
          <div className="look-checks">
            {([1, 2] as const).map((bit) => {
              const on = (look.addons & bit) !== 0
              // An addon the character lacks can't be turned on, only off (after a paste).
              const locked = noAddons || (!ownsAddon(bit) && !on)
              return (
              <label key={bit} className={locked ? 'disabled' : ''}>
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={(look.addons & bit) !== 0}
                  onChange={(e) =>
                    setLook((l) => ({ ...l, addons: e.target.checked ? l.addons | bit : l.addons & ~bit }))
                  }
                />
                <span>
                  {t('look.addon', { n: bit })}
                  {!noAddons && !ownsAddon(bit) && <span className="look-tag">{t('look.notOwned')}</span>}
                </span>
              </label>
              )
            })}
            <label className={!look.mount && !lastMount ? 'disabled' : ''}>
              <input
                type="checkbox"
                disabled={!look.mount && !lastMount}
                checked={look.mounted}
                onChange={(e) =>
                  setLook((l) =>
                    e.target.checked ? { ...l, mounted: true, mount: l.mount || lastMount } : { ...l, mounted: false },
                  )
                }
              />
              {t('look.mounted')}
            </label>
          </div>
        </section>

        {/* ---- change appearance ---- */}
        <section className="look-panel look-appearance" aria-label={t('look.appearanceCaption')}>
          <h3 className="look-cap">{t('look.appearanceCaption')}</h3>
          <div className="look-targets" role="radiogroup" aria-label={t('look.appearanceCaption')}>
            {(
              [
                ['outfit', t('look.outfitRow'), outfitName],
                ['mount', t('look.mountRow'), shownMount],
              ] as const
            ).map(([value, label, name]) => (
              <label key={value} className={`look-target${target === value ? ' on' : ''}`}>
                <input
                  type="radio"
                  name="look-target"
                  checked={target === value}
                  onChange={() => {
                    setTarget(value)
                    setQuery('')
                  }}
                />
                <span className="look-target-label">{label}</span>
                <span className="look-target-name">{name}</span>
              </label>
            ))}
          </div>

          <div className="look-colorize">
            <div className="look-colors">
              <div className="look-parts" role="tablist">
                {PARTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="tab"
                    aria-selected={part === p}
                    className={part === p ? 'on' : ''}
                    onClick={() => setPart(p)}
                  >
                    <span className="swatch" style={{ background: paletteCss(colors[p]) }} />
                    <span>{t(PART_LABEL[p])}</span>
                  </button>
                ))}
              </div>
              <div
                ref={paletteRef}
                className={`palette${target === 'mount' && !look.mounted ? ' idle' : ''}`}
                role="radiogroup"
                aria-label={t(PART_LABEL[part])}
                style={{ gridTemplateColumns: `repeat(${PALETTE_COLUMNS}, 1fr)` }}
                onKeyDown={paletteKeys}
              >
                {Array.from({ length: PALETTE_SIZE }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    role="radio"
                    data-i={i}
                    tabIndex={colors[part] === i ? 0 : -1}
                    aria-checked={colors[part] === i}
                    aria-label={String(i)}
                    className={colors[part] === i ? 'on' : ''}
                    style={{ background: paletteCss(i) }}
                    onClick={() => setColors({ ...colors, [part]: i })}
                  />
                ))}
              </div>
              {target === 'mount' && !look.mounted && <p className="muted small">{t('look.mountColorsHint')}</p>}
            </div>

            <div className="look-clip">
              <button type="button" className="btn btn-sm" onClick={() => copy('all')}>
                {t('look.copyAll')}
              </button>
              <button type="button" className="btn btn-sm" onClick={() => copy('colors')}>
                {t('look.copyColors')}
              </button>
              <button
                type="button"
                className={`btn btn-sm${pasteBox ? ' on' : ''}`}
                title={t('look.pasteTitle', { keys: PASTE_KEYS })}
                onClick={paste}
              >
                <IconPaste /> {t('look.paste')}
              </button>
            </div>
          </div>

          {pasteBox && (
            <div className="field look-paste">
              <input
                className="input"
                autoFocus
                value={pasteText}
                placeholder={t('look.pasteKeys', { keys: PASTE_KEYS })}
                aria-label={t('look.pastePlaceholder')}
                onChange={(e) => {
                  setPasteText(e.target.value)
                  if (applyCode(e.target.value)) {
                    setPasteBox(false)
                    setPasteText('')
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    setPasteBox(false)
                  }
                }}
                onFocus={(e) => e.target.select()}
              />
              <span className="field-hint">{t('look.pasteHint')}</span>
            </div>
          )}
        </section>

        {/* ---- filter + list ---- */}
        <section className="look-panel look-browse" aria-label={target === 'outfit' ? t('look.filterOutfits') : t('look.filterMounts')}>
          <h3 className="look-cap">{target === 'outfit' ? t('look.filterOutfits') : t('look.filterMounts')}</h3>
          <div className="search">
            <IconSearch />
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={target === 'outfit' ? t('look.searchOutfits') : t('look.searchMounts')}
            />
          </div>

          <div
            ref={listRef}
            className="look-list"
            role="listbox"
            aria-label={target === 'outfit' ? t('metric.outfit') : t('metric.mount')}
          >
            {target === 'outfit'
              ? outfits.map((o) => {
                  const id = lookFor(o, character.sex)!
                  const on = id === look.outfit
                  return (
                    <button
                      key={o.key}
                      type="button"
                      role="option"
                      aria-selected={on}
                      className={`look-item${on ? ' on' : ''}`}
                      onClick={() =>
                        setLook((l) => ({
                          ...l,
                          outfit: id,
                          addons: o.addonRule === 'none' ? 0 : (character.outfit[o.key] ?? l.addons) & 3,
                        }))
                      }
                    >
                      <OutfitArt outfit={o} sex={character.sex} />
                      <span>{o.name}</span>
                    </button>
                  )
                })
              : [
                  <button
                    key="none"
                    type="button"
                    role="option"
                    aria-selected={!look.mounted}
                    className={`look-item${!look.mounted ? ' on' : ''}`}
                    onClick={() => setLook((l) => ({ ...l, mounted: false }))}
                  >
                    <span className="look-none" aria-hidden>
                      —
                    </span>
                    <span>{t('look.noMount')}</span>
                  </button>,
                  ...mounts.map((m) => {
                    const id = Number(m.ids[0] ?? m.key)
                    const on = look.mounted && id === look.mount
                    return (
                      <button
                        key={m.key}
                        type="button"
                        role="option"
                        aria-selected={on}
                        className={`look-item${on ? ' on' : ''}`}
                        onClick={() => {
                          setLook((l) => ({ ...l, mount: id, mounted: true }))
                          setLastMount(id)
                        }}
                      >
                        <MountArt mount={m} />
                        <span>{m.name}</span>
                      </button>
                    )
                  }),
                ]}
            {((target === 'outfit' && !outfits.length) || (target === 'mount' && !mounts.length)) && (
              <p className="muted small look-empty">
                {query.trim() ? t('look.noMatch') : target === 'outfit' ? t('look.noneOwned') : t('look.noMountsOwned')}
              </p>
            )}
          </div>
        </section>
      </div>
    </Dialog>
  )
}
