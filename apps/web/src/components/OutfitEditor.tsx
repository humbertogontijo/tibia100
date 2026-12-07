/**
 * The outfit editor: the site's take on the game's "Customise Character" window. Pick an outfit,
 * addons, a mount and the colours of each part; Copy / Paste use the game's clipboard code, so a
 * look moves between the site and the game client both ways.
 */
import { useEffect, useMemo, useState } from 'react'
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
import { Dialog, Segmented, useToast } from './ui'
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
  const [onlyMine, setOnlyMine] = useState(true)
  const [query, setQuery] = useState('')
  const [movement, setMovement] = useState(true)
  const [pasteBox, setPasteBox] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [lastMount, setLastMount] = useState(0)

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
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const current = outfitOfLook(catalog, look.outfit)
  const mountKey = String(look.mount)
  const ownedMounts = useMemo(() => new Set(character.mount), [character.mount])

  const outfits = useMemo(() => {
    const q = query.trim().toLowerCase()
    return catalog.outfit
      .filter((o) => lookFor(o, character.sex) != null)
      .filter((o) => !onlyMine || o.key in character.outfit || o.key === current?.key)
      .filter((o) => !q || o.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [catalog, character, onlyMine, query, current?.key])

  const mounts = useMemo(() => {
    const q = query.trim().toLowerCase()
    return catalog.mount
      .filter((m) => !onlyMine || ownedMounts.has(m.key) || m.key === mountKey)
      .filter((m) => !q || m.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [catalog, ownedMounts, onlyMine, query, mountKey])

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
    const text = await readClipboard()
    if (text != null && applyCode(text)) {
      setPasteBox(false)
      return
    }
    if (text != null && text.trim()) toast(t('look.notACode'))
    setPasteBox(true)
  }

  // Ctrl/Cmd+V anywhere in the editor (outside text fields) pastes a code.
  useEffect(() => {
    if (!open) return
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      const text = e.clipboardData?.getData('text') ?? ''
      if (applyCode(text)) e.preventDefault()
      else if (text.trim()) toast(t('look.notACode'))
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  })

  const outfitName = current?.name ?? t('look.unknownOutfit', { id: look.outfit })
  const mountName = look.mount ? (catalog.index.mount.get(mountKey)?.name ?? t('look.unknownMount', { id: look.mount })) : null

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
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
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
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
        <div className="look-preview">
          <div className="look-stage">
            <LookSprite look={look} animate={movement} alt={outfitName} />
          </div>
          <div className="look-caption">
            <b>{outfitName}</b>
            {look.mounted && mountName && <span className="muted small">{mountName}</span>}
          </div>
          <div className="look-toggles">
            <label className={noAddons ? 'disabled' : ''}>
              <input
                type="checkbox"
                disabled={noAddons}
                checked={(look.addons & 1) !== 0}
                onChange={(e) => setLook((l) => ({ ...l, addons: e.target.checked ? l.addons | 1 : l.addons & ~1 }))}
              />
              {t('look.addon', { n: 1 })}
              {addonOwned >= 0 && !(addonOwned & 1) && !noAddons && <span className="muted small"> · {t('look.notOwned')}</span>}
            </label>
            <label className={noAddons ? 'disabled' : ''}>
              <input
                type="checkbox"
                disabled={noAddons}
                checked={(look.addons & 2) !== 0}
                onChange={(e) => setLook((l) => ({ ...l, addons: e.target.checked ? l.addons | 2 : l.addons & ~2 }))}
              />
              {t('look.addon', { n: 2 })}
              {addonOwned >= 0 && !(addonOwned & 2) && !noAddons && <span className="muted small"> · {t('look.notOwned')}</span>}
            </label>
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
            <label>
              <input type="checkbox" checked={movement} onChange={(e) => setMovement(e.target.checked)} />
              {t('look.movement')}
            </label>
          </div>
          <div className="look-clip">
            <button type="button" className="btn btn-sm" onClick={() => copy('all')}>
              {t('look.copyAll')}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => copy('colors')}>
              {t('look.copyColors')}
            </button>
            <button type="button" className="btn btn-sm" onClick={paste}>
              <IconPaste /> {t('look.paste')}
            </button>
          </div>
          {pasteBox && (
            <div className="field look-paste">
              <input
                className="input"
                autoFocus
                value={pasteText}
                placeholder={t('look.pastePlaceholder')}
                onChange={(e) => {
                  setPasteText(e.target.value)
                  if (applyCode(e.target.value)) {
                    setPasteBox(false)
                    setPasteText('')
                  }
                }}
                onFocus={(e) => e.target.select()}
              />
              <span className="field-hint">{t('look.pasteHint')}</span>
            </div>
          )}
        </div>

        <div className="look-side">
          <Segmented<Target>
            label={t('look.title')}
            value={target}
            onChange={(v) => {
              setTarget(v)
              setQuery('')
            }}
            options={[
              { value: 'outfit', label: t('metric1.outfit') },
              { value: 'mount', label: t('metric1.mount') },
            ]}
          />
          <div className="look-list-head">
            <div className="search">
              <IconSearch />
              <input
                className="input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={target === 'outfit' ? t('look.searchOutfits') : t('look.searchMounts')}
              />
            </div>
            <label className="look-only">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
              {t('look.onlyMine')}
            </label>
          </div>

          <div className="look-list" role="listbox" aria-label={target === 'outfit' ? t('metric.outfit') : t('metric.mount')}>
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
                      className={`look-item${on ? ' on' : ''}${o.key in character.outfit ? '' : ' unowned'}`}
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
                        className={`look-item${on ? ' on' : ''}${ownedMounts.has(m.key) ? '' : ' unowned'}`}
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
            {((target === 'outfit' && !outfits.length) || (target === 'mount' && !mounts.length && onlyMine)) && (
              <p className="muted small look-empty">{onlyMine ? t('look.noneOwned') : t('look.noMatch')}</p>
            )}
          </div>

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
                  {t(PART_LABEL[p])}
                </button>
              ))}
            </div>
            <div
              className="palette"
              role="radiogroup"
              aria-label={t(PART_LABEL[part])}
              style={{ gridTemplateColumns: `repeat(${PALETTE_COLUMNS}, 1fr)` }}
            >
              {Array.from({ length: PALETTE_SIZE }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  role="radio"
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
        </div>
      </div>
    </Dialog>
  )
}
