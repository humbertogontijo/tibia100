/**
 * The living styleguide (/styleguide): every token and shared component, drawn with the real
 * classes and components, in the theme you're on. The written rules are docs/design-system.md.
 * It's a reference for people working on the site, so it isn't translated or linked from the nav.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { IconAlert, IconCheck, IconEdit, IconExport, IconInfo, IconMore, IconPlus, IconSearch, IconSliders, IconTrash, IconTrophy } from '../components/icons'
import { InfoTip } from '../components/InfoTip'
import { ListRow } from '../components/ListRow'
import { Slot } from '../components/Slot'
import { VariantGuessNote } from '../components/VariantPicker'
import { Check, CheckButton, Combobox, Dialog, Menu, Segmented, StepBar, TierBadge, useToast } from '../components/ui'
import type { Tier } from '../lib/rarity'
import './styleguide.css'

const TIERS: Tier[] = ['mythic', 'legendary', 'epic', 'rare', 'uncommon', 'common']

const COLOURS: { title: string; note: string; tokens: [name: string, use: string][] }[] = [
  {
    title: 'Surfaces',
    note: 'Layers from the page up. Depth comes from the step in tone and a 1px border, not from shadows.',
    tokens: [
      ['--bg', 'The page'],
      ['--surface', 'Cards, dialogs, inputs'],
      ['--surface-2', 'Insets, hovers, default buttons'],
      ['--surface-3', 'Pressed, selected rows, meter tracks'],
      ['--border', 'Hairlines, card edges'],
      ['--border-strong', 'Control edges, floating layers'],
    ],
  },
  {
    title: 'Text',
    note: 'Three steps. Muted is for captions and placeholders, never for something you must read to act.',
    tokens: [
      ['--text', 'Primary'],
      ['--text-2', 'Secondary, descriptions'],
      ['--muted', 'Captions, hints, placeholders'],
    ],
  },
  {
    title: 'Accent',
    note: 'One accent. It marks the primary action, the current selection, progress and links.',
    tokens: [
      ['--accent', 'Primary buttons, links, progress'],
      ['--accent-strong', 'Its hover'],
      ['--accent-ink', 'Text on the accent'],
      ['--accent-soft', 'Selected chip or tile, soft tags'],
      ['--accent-border', 'The edge of something accent-tinted'],
    ],
  },
  {
    title: 'Status',
    note: 'Each has a -soft fill and a -border edge. Use them for state, not decoration.',
    tokens: [
      ['--ok', 'Done, owned, up to date'],
      ['--warn', 'Needs attention, to do, expiring'],
      ['--danger', 'Errors, destructive actions'],
      ['--info', 'The second character in a comparison'],
    ],
  },
  {
    title: 'Rarity',
    note: 'How few characters have something. Only for rarity: never as a status or a decoration.',
    tokens: TIERS.map((t) => [`--t-${t}`, t[0]!.toUpperCase() + t.slice(1)]),
  },
]

const TYPE: [token: string, use: string][] = [
  ['--fs-display', 'The score'],
  ['--fs-hero', "A character's name"],
  ['--fs-4xl', 'Page titles'],
  ['--fs-3xl', 'Stat numerals, titles inside a card'],
  ['--fs-2xl', 'Prose headings'],
  ['--fs-xl', 'Section titles'],
  ['--fs-lg', 'Card titles'],
  ['--fs-base', 'Body'],
  ['--fs-md', 'Controls, row titles'],
  ['--fs-sm', 'Secondary text, small controls'],
  ['--fs-xs', 'Captions, hints'],
  ['--fs-2xs', 'Tags, counters, uppercase labels'],
]

const SPACE = ['0-5', '1', '1-5', '2', '2-5', '3', '4', '5', '6', '8', '10', '14']
const RADII: [string, string][] = [
  ['--radius-xs', 'Meters, swatches'],
  ['--radius-sm', 'Tags, menu rows'],
  ['--radius', 'Controls, tiles'],
  ['--radius-lg', 'Cards, dialogs'],
  ['--radius-pill', 'Chips, counters'],
  ['--radius-round', 'Dots, portraits'],
]
const CONTROLS: [string, string][] = [
  ['--control-xs', 'Chips'],
  ['--control-sm', 'Dense: top bar, side panels'],
  ['--control-md', 'Default'],
  ['--control-lg', "A page's one call to action"],
]
const LAYERS: [string, string][] = [
  ['--z-float', 'Cards floating inside a view'],
  ['--z-sticky', 'Pinned headers'],
  ['--z-dropdown', 'Menus, popovers, suggestions'],
  ['--z-bar', 'Top bar, edit bar'],
  ['--z-nav', "The phone's bottom nav"],
  ['--z-toast', 'Toasts'],
]

/** Token values as the browser resolves them, re-read when the theme flips. */
function useTokenValues() {
  const [, bump] = useState(0)
  useEffect(() => {
    const o = new MutationObserver(() => bump((n) => n + 1))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => o.disconnect()
  }, [])
  const style = getComputedStyle(document.documentElement)
  return (name: string) => style.getPropertyValue(name).trim()
}

function Section({ id, title, lead, children }: { id: string; title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="sg-section">
      <h2 className="section-title">{title}</h2>
      {lead && <p className="sg-lead">{lead}</p>}
      {children}
    </section>
  )
}

/** One specimen: what it is, the thing itself, and the classes that make it. */
function Demo({ title, code, note, children }: { title: string; code?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="sg-demo card">
      <div className="sg-demo-head">
        <h3>{title}</h3>
        {code && <code className="code">{code}</code>}
      </div>
      <div className="sg-demo-body">{children}</div>
      {note && <p className="sg-demo-note">{note}</p>}
    </div>
  )
}

const NAV: [id: string, label: string][] = [
  ['principles', 'Principles'],
  ['colour', 'Colour'],
  ['type', 'Type'],
  ['space', 'Space & shape'],
  ['actions', 'Buttons'],
  ['forms', 'Forms'],
  ['choice', 'Choices'],
  ['labels', 'Tags & rarity'],
  ['surfaces', 'Surfaces'],
  ['lists', 'Lists'],
  ['progress', 'Progress'],
  ['overlays', 'Overlays'],
  ['feedback', 'Feedback'],
]

export function StyleguidePage() {
  const value = useTokenValues()
  const toast = useToast()
  const [seg, setSeg] = useState<'all' | 'mine' | 'missing'>('missing')
  const [chips, setChips] = useState<Record<string, boolean>>({ Knight: true })
  const [checked, setChecked] = useState(true)
  const [step, setStep] = useState(2)
  const [combo, setCombo] = useState('')
  const [dialog, setDialog] = useState(false)
  const [tab, setTab] = useState('Achievements')

  return (
    <div className="sg">
      <header className="page-head">
        <div>
          <span className="eyebrow">Design system</span>
          <h1>Styleguide</h1>
          <p>
            Every token and shared component, drawn with the real classes in the theme you're on. The rules behind them are in{' '}
            <code className="code">docs/design-system.md</code>; <code className="code">src/styles.test.ts</code> fails when a rule leaves the tokens.
          </p>
        </div>
      </header>

      <nav className="sg-nav chips" aria-label="Sections">
        {NAV.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="chip">
            {label}
          </a>
        ))}
      </nav>

      <Section id="principles" title="Principles">
        <ol className="howto sg-principles">
          <li>
            <div>
              <b>Tokens, not numbers</b>
              <p>A colour, size, space, radius or duration is always a token. If none fits, the design is off-system or the system needs a new token: decide which.</p>
            </div>
          </li>
          <li>
            <div>
              <b>Flat, layered, bordered</b>
              <p>Surfaces step in tone and carry a 1px border. Only things that float over the page (dialogs, menus, toasts) cast a shadow.</p>
            </div>
          </li>
          <li>
            <div>
              <b>One accent, used sparingly</b>
              <p>Orange means "the action", "selected" or "progress". Status colours mean state; rarity colours mean rarity. Nothing is coloured to look nice.</p>
            </div>
          </li>
          <li>
            <div>
              <b>Square is static, round is a toggle</b>
              <p>Tags, badges and tiles have small square corners. Pills are chips: filters you can switch on, off or remove.</p>
            </div>
          </li>
          <li>
            <div>
              <b>One row, one height</b>
              <p>Controls that share a row share a size: 40px by default, 32px in dense places, 48px for the one call to action.</p>
            </div>
          </li>
          <li>
            <div>
              <b>The game's art stays the game's</b>
              <p>Sprites are pixel art at whole multiples, in slots like the game's containers. The brand serif is for the logo and the score, nothing else.</p>
            </div>
          </li>
        </ol>
      </Section>

      <Section id="colour" title="Colour" lead="Semantic tokens only. Both themes define the same names; derived tokens (-soft, -border) follow by themselves.">
        {COLOURS.map((g) => (
          <div key={g.title} className="sg-group">
            <h3>{g.title}</h3>
            <p className="muted small">{g.note}</p>
            <ul className="sg-swatches">
              {g.tokens.map(([name, use]) => (
                <li key={name}>
                  <span className="sg-swatch" style={{ background: `var(${name})` }} />
                  <span className="sg-swatch-text">
                    <code className="code">{name}</code>
                    <span className="muted small">{use}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section id="type" title="Type" lead="System sans for everything; the brand serif for the logo and score numerals; mono for tokens and pasted logs. Four weights: 400, 500, 600, 700.">
        <div className="card sg-type">
          {TYPE.map(([token, use]) => (
            <div key={token} className="sg-type-row">
              <span className="sg-type-meta">
                <code className="code">{token}</code>
                <span className="muted small">{value(token).startsWith('clamp') ? 'fluid' : value(token)}</span>
              </span>
              <span
                className={token === '--fs-display' ? 'sg-type-sample sg-brand' : 'sg-type-sample'}
                style={{ fontSize: `var(${token})`, fontWeight: Number(value(token).replace('px', '')) >= 16 || token.includes('hero') ? 700 : undefined }}
              >
                {token === '--fs-display' ? '100%' : use}
              </span>
            </div>
          ))}
        </div>
        <div className="sg-grid">
          <Demo title="Page head" code=".page-head">
            <div className="page-head m-0">
              <div>
                <h1>Compare</h1>
                <p>Who is closer to 100%, and where?</p>
              </div>
            </div>
          </Demo>
          <Demo title="Section title and eyebrow" code=".section-title · .eyebrow">
            <span className="eyebrow">Char Bazaar average</span>
            <h2 className="section-title">Your characters</h2>
            <p className="muted small mt-4">Helper text is .muted.small.</p>
          </Demo>
          <Demo title="Uppercase label" code=".look-cap · .table th" note="One size (2xs), semibold, wide tracking. For group labels above a set of controls.">
            <p className="look-cap">Change appearance</p>
          </Demo>
          <Demo title="Numbers" code=".num" note="Counts and percentages use tabular figures so columns line up.">
            <span className="num">35,802 chars · 38%</span>
          </Demo>
        </div>
      </Section>

      <Section id="space" title="Space & shape" lead="A 4px grid with half steps. The token's number × 4 is its px. Helpers (.gap-8, .mt-12…) are named by px and sit on the same scale.">
        <div className="sg-grid">
          <Demo title="Space" code="--space-*">
            <ul className="sg-scale">
              {SPACE.map((n) => (
                <li key={n}>
                  <code className="code">--space-{n}</code>
                  <span className="sg-bar" style={{ width: `var(--space-${n})` }} />
                  <span className="muted small num">{value(`--space-${n}`)}</span>
                </li>
              ))}
            </ul>
          </Demo>
          <Demo title="Radius" code="--radius-*">
            <ul className="sg-scale">
              {RADII.map(([token, use]) => (
                <li key={token}>
                  <code className="code">{token}</code>
                  <span className="sg-radius" style={{ borderRadius: `var(${token})` }} />
                  <span className="muted small">{use}</span>
                </li>
              ))}
            </ul>
          </Demo>
          <Demo title="Control heights" code="--control-*">
            <ul className="sg-scale">
              {CONTROLS.map(([token, use]) => (
                <li key={token}>
                  <code className="code">{token}</code>
                  <span className="sg-control" style={{ height: `var(${token})` }}>
                    {value(token)}
                  </span>
                  <span className="muted small">{use}</span>
                </li>
              ))}
            </ul>
          </Demo>
          <Demo title="Layers, motion, breakpoints" code="--z-* · --dur-*">
            <ul className="sg-scale">
              {LAYERS.map(([token, use]) => (
                <li key={token}>
                  <code className="code">{token}</code>
                  <span className="muted small num">{value(token)}</span>
                  <span className="muted small">{use}</span>
                </li>
              ))}
            </ul>
            <p className="muted small mt-12">
              Motion: <code className="code">--dur-fast</code> {value('--dur-fast')} presses, <code className="code">--dur</code> {value('--dur')} colour and
              border, <code className="code">--dur-slow</code> {value('--dur-slow')} size and progress. Breakpoints: 560 · 720 (phone ↔ desktop) · 900 · 1100.
            </p>
          </Demo>
        </div>
      </Section>

      <Section id="actions" title="Buttons" lead="One primary action per view. Everything else is default or ghost; danger is for what can't be undone.">
        <div className="sg-grid">
          <Demo title="Variants" code=".btn · .btn-primary · .btn-accent · .btn-ghost · .btn-danger">
            <div className="row wrap gap-8">
              <button type="button" className="btn btn-primary">
                <IconPlus /> New collection
              </button>
              <button type="button" className="btn">
                <IconEdit /> Edit
              </button>
              <button type="button" className="btn btn-accent">
                Import
              </button>
              <button type="button" className="btn btn-ghost">
                Cancel
              </button>
              <button type="button" className="btn btn-danger">
                <IconTrash /> Delete
              </button>
            </div>
          </Demo>
          <Demo title="Sizes" code=".btn-sm · .btn · .btn-lg" note="Small in dense places (top bar, panels, dialog heads). Large only for a page's call to action.">
            <div className="row wrap gap-8">
              <button type="button" className="btn btn-sm">
                Small
              </button>
              <button type="button" className="btn">
                Default
              </button>
              <button type="button" className="btn btn-primary btn-lg">
                <IconSearch /> Find character
              </button>
            </div>
          </Demo>
          <Demo title="Icon buttons" code=".btn-icon" note="Always with an aria-label. 16px icons, inheriting the text colour.">
            <div className="row wrap gap-8">
              <button type="button" className="btn btn-icon" aria-label="Export">
                <IconExport />
              </button>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="More">
                <IconMore />
              </button>
            </div>
          </Demo>
          <Demo title="States" code=":disabled · :focus-visible" note="Tab to a control to see the focus ring: 2px accent, 2px away, the same everywhere.">
            <div className="row wrap gap-8">
              <button type="button" className="btn btn-primary" disabled>
                Disabled
              </button>
              <button type="button" className="btn" disabled>
                Disabled
              </button>
              <button type="button" className="linkish">
                A text button (.linkish)
              </button>
            </div>
          </Demo>
        </div>
      </Section>

      <Section id="forms" title="Forms" lead="A field is a label, a control and an optional hint. Controls are 40px; .input-sm and .select-sm are the 32px dense variants.">
        <div className="sg-grid">
          <Demo title="Field" code=".field · .field-label · .field-hint">
            <label className="field">
              <span className="field-label">Character name</span>
              <input className="input" placeholder="Your character's name" />
              <span className="field-hint">Looked up in the Char Bazaar archive.</span>
            </label>
          </Demo>
          <Demo title="Select and textarea" code=".select · .textarea">
            <div className="stack gap-12">
              <select className="select" defaultValue="points">
                <option value="points">Points</option>
                <option value="name">Name</option>
              </select>
              <textarea className="textarea" rows={2} placeholder="Paste here…" />
            </div>
          </Demo>
          <Demo title="Search" code=".search > svg + .input">
            <label className="search">
              <IconSearch />
              <span className="sr-only">Search</span>
              <input className="input" type="search" placeholder="Search 586 achievements…" />
            </label>
          </Demo>
          <Demo title="Suggestions" code="<Combobox>">
            <Combobox value={combo} onChange={setCombo} options={['Antica', 'Gentebra', 'Peloria', 'Secura']} placeholder="World" />
          </Demo>
          <Demo title="Dense" code=".input-sm · .select-sm">
            <div className="row gap-8">
              <input className="input input-sm" placeholder="Kills" />
              <select className="select select-sm" defaultValue="7">
                <option value="7">7 · ground</option>
              </select>
              <button type="button" className="btn btn-sm">
                Apply
              </button>
            </div>
          </Demo>
          <Demo title="Checkbox and toggle" code=".toggle · <CheckButton>" note="Native checkboxes, radios and sliders take the accent. The square check marks 'I have this' on a row.">
            <div className="stack gap-12">
              <label className="toggle">
                <input type="checkbox" defaultChecked />
                <span>Count quest resets</span>
              </label>
              <div className="row gap-12">
                <CheckButton on={checked} label="Have it" onToggle={() => setChecked((c) => !c)} />
                <Check on />
                <Check on={false} />
              </div>
            </div>
          </Demo>
        </div>
      </Section>

      <Section id="choice" title="Choices" lead="Segmented for a few exclusive views, tabs for the sections of a page, chips for filters that toggle.">
        <div className="sg-grid">
          <Demo title="Segmented" code="<Segmented> · .seg" note="As tall as a button, so it sits in a row of controls.">
            <Segmented
              label="Show"
              value={seg}
              onChange={setSeg}
              options={[
                { value: 'all', label: 'All' },
                { value: 'mine', label: 'Mine' },
                { value: 'missing', label: 'Missing' },
              ]}
            />
          </Demo>
          <Demo title="Tabs" code=".tabs">
            <div className="tabs m-0" role="tablist">
              {['Achievements', 'Titles', 'Quest lines'].map((n) => (
                <button key={n} type="button" role="tab" aria-selected={tab === n} onClick={() => setTab(n)}>
                  {n}
                </button>
              ))}
            </div>
          </Demo>
          <Demo title="Chips" code=".chip · .list-chip" note="Pills are toggles. An active filter is a .list-chip that removes itself.">
            <div className="chips">
              {['Knight', 'Paladin', 'Sorcerer', 'Druid'].map((n) => (
                <button key={n} type="button" className="chip" aria-pressed={!!chips[n]} onClick={() => setChips((c) => ({ ...c, [n]: !c[n] }))}>
                  {n}
                </button>
              ))}
              <button type="button" className="list-chip">
                Difficulty: Hard
              </button>
            </div>
          </Demo>
          <Demo title="Addon pips" code=".pip">
            <div className="addon-pips">
              <button type="button" className="pip" aria-pressed>
                1
              </button>
              <button type="button" className="pip" aria-pressed={false}>
                2
              </button>
            </div>
          </Demo>
        </div>
      </Section>

      <Section id="labels" title="Tags & rarity" lead="Tags are small static labels in a tone. Tier badges and slots carry rarity, and only rarity.">
        <div className="sg-grid">
          <Demo title="Tags" code=".tag · .tag-ok · .tag-accent · .tag-warn · .tag-danger">
            <div className="row wrap gap-8">
              <span className="tag">Secret</span>
              <span className="tag tag-ok">Done</span>
              <span className="tag tag-accent">In progress</span>
              <span className="tag tag-warn">Expiring</span>
              <span className="tag tag-danger">Level 250+</span>
            </div>
          </Demo>
          <Demo title="Outlined tags" code=".tag-outline (+ tone)" note="Quieter, for metadata beside a name or over a tinted surface.">
            <div className="row wrap gap-8">
              <span className="tag tag-outline">Boss</span>
              <span className="tag tag-outline tag-ok">
                <IconCheck /> Raids
              </span>
              <span className="tag tag-outline tag-warn">
                <IconAlert /> No slot
              </span>
              <span className="tag tag-outline tag-caps">New</span>
            </div>
          </Demo>
          <Demo title="Tier badges" code="<TierBadge>">
            <div className="row wrap gap-8">
              {TIERS.map((t) => (
                <TierBadge key={t} tier={t} />
              ))}
            </div>
          </Demo>
          <Demo title="Slots" code="<Slot>" note="The game's container slot. 64px wherever it can hold a look (outfit, mount, monster): looks are never drawn smaller than 64px or at a fraction of their pixels. Smaller slots are for icons only.">
            <div className="row wrap gap-8">
              {TIERS.map((t) => (
                <Slot key={t} tier={t} size={48}>
                  <IconTrophy />
                </Slot>
              ))}
            </div>
          </Demo>
          <Demo title="Gain and value" code=".gain · .gain-inline · .pct">
            <div className="row wrap gap-12">
              <span className="gain">+0.5%</span>
              <span className="gain-inline">+25 charm points</span>
              <span className="pct">38%</span>
            </div>
          </Demo>
          <Demo title="Avatar" code=".avatar · .avatar-lg" note="64px holds one look at its own pixels; large is 128px with the look doubled.">
            <div className="row gap-12">
              <span className="avatar">T</span>
              <span className="avatar avatar-lg">T</span>
            </div>
          </Demo>
        </div>
      </Section>

      <Section id="surfaces" title="Surfaces" lead="A card is a surface with a border and the large radius. Tiles inside a card step to surface-2 with the base radius.">
        <div className="sg-grid">
          <Demo title="Card" code=".card · .card-pad">
            <div className="card card-pad sg-on-bg">
              <h3>Link your Tibia account</h3>
              <p className="muted small mt-4">Padding is 20px, 24px from 720px up.</p>
            </div>
          </Demo>
          <Demo title="Tile" code=".mini-stat · .part" note="Stat tiles inside a card: surface-2, base radius, label under the number.">
            <div className="row gap-8">
              {[
                ['17%', 'Bestiary'],
                ['9%', 'Bosses'],
                ['41%', 'Achievements'],
              ].map(([v, l]) => (
                <div key={l} className="mini-stat">
                  <div className="v">{v}</div>
                  <div className="l">{l}</div>
                </div>
              ))}
            </div>
          </Demo>
          <Demo title="Banners" code=".banner · .banner-accent · .banner-danger">
            <div className="stack gap-8">
              <div className="banner">
                <IconInfo />
                <span>Neutral: something worth knowing.</span>
              </div>
              <div className="banner banner-accent">
                <IconInfo />
                <span>Accent: a suggestion with an action.</span>
              </div>
              <div className="banner banner-danger" role="alert">
                <IconAlert />
                <span>Danger: something failed.</span>
              </div>
            </div>
          </Demo>
          <Demo title="Empty state" code=".empty">
            <div className="empty">
              <h3>No collections yet</h3>
              <p>Say what's missing and offer the one action that fixes it.</p>
            </div>
          </Demo>
        </div>
      </Section>

      <Section id="lists" title="Lists" lead="Every list uses the same row: a slot, a name with tags, a line below, and a right-hand cell.">
        <ul className="list sg-list">
          <ListRow
            art={<IconTrophy />}
            tier="rare"
            owned
            name="Lion's Den Explorer"
            tags={<span className="tag">Secret</span>}
            meta="1 pts · You discovered the Lion's Rock and survived."
            right={<span className="pct small num">38%</span>}
          />
          <ListRow
            art={<IconTrophy />}
            tier="epic"
            owned={false}
            name="Trail of the Ape God"
            tags={<span className="tag tag-accent">In progress</span>}
            meta={
              <>
                <span className="gain-score">+0.019% score</span> · 2 pts
              </>
            }
            right={<span className="pct small num">0.4%</span>}
          >
            <div className="row-steps">
              <StepBar metric="bestiary" step={step} onChange={setStep} />
            </div>
          </ListRow>
        </ul>
        <div className="sg-grid">
          <Demo title="Table" code=".table" note="For figures you compare down a column. Numbers right-aligned with .num.">
            <table className="table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th className="num">Entries</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Bestiary</td>
                  <td className="num">845</td>
                </tr>
                <tr>
                  <td>Bosstiary</td>
                  <td className="num">321</td>
                </tr>
              </tbody>
            </table>
          </Demo>
          <Demo title="Steps" code=".howto">
            <ol className="howto">
              <li>
                <div>
                  <b>Create an App Token</b>
                  <p>Numbered steps for anything done outside the site.</p>
                </div>
              </li>
              <li>
                <div>
                  <b>Enter it here</b>
                  <p>One action per step.</p>
                </div>
              </li>
            </ol>
          </Demo>
        </div>
      </Section>

      <Section id="progress" title="Progress" lead="Bars are 4, 6 or 8px thick with square ends. Accent while under way, green when complete.">
        <div className="sg-grid">
          <Demo title="Meter" code=".meter · .part-bar · .completion-bar">
            <div className="stack gap-12">
              <div className="meter">
                <span style={{ width: '38%' }} />
              </div>
              <div className="completion-bar m-0">
                <span style={{ width: '54%' }} />
              </div>
              <div className="row">
                <div className="coll-meter full">
                  <span style={{ width: '100%' }} />
                </div>
              </div>
            </div>
          </Demo>
          <Demo title="Step bar" code="<StepBar>" note="Bestiary and bosstiary stages, as the Cyclopedia draws them.">
            <div className="stack gap-8">
              <StepBar metric="bestiary" step={2} />
              <StepBar metric="bosstiary" step={3} />
            </div>
          </Demo>
          <Demo title="Status line" code=".status-line · .live-dot">
            <div className="stack gap-8">
              <div className="status-line ok">
                <span className="dotx" /> Found in the Char Bazaar
              </div>
              <div className="status-line loading">
                <span className="dotx" /> Looking up…
              </div>
              <div className="status-line err">
                <span className="dotx" /> Not found
              </div>
              <span className="alarm-status">
                <span className="live-dot" /> Live
              </span>
            </div>
          </Demo>
          <Demo title="Skeleton" code=".skeleton" note="Holds the place of content that is loading, at its size.">
            <div className="stack gap-8">
              <div className="skeleton" style={{ width: '40%', height: 28 }} />
              <div className="skeleton" style={{ width: '70%', height: 16 }} />
            </div>
          </Demo>
        </div>
      </Section>

      <Section id="overlays" title="Overlays" lead="Floating layers share one look: surface, strong border, large radius, the float shadow.">
        <div className="sg-grid">
          <Demo title="Menu" code="<Menu>">
            <Menu
              trigger={(toggle) => (
                <button type="button" className="btn" onClick={toggle}>
                  <IconMore /> More
                </button>
              )}
            >
              <button type="button">
                <IconExport /> Export
              </button>
              <div className="menu-sep" />
              <button type="button" className="danger">
                <IconTrash /> Delete
              </button>
            </Menu>
          </Demo>
          <Demo title="Popover" code="<InfoTip> · <Popover>" note="The why and how go behind an 'i', so panels keep to labels.">
            <div className="row gap-8">
              <span>Points</span>
              <InfoTip>Charm points this subarea still gives your character.</InfoTip>
              <button type="button" className="btn btn-sm">
                <IconSliders /> Filters
              </button>
            </div>
          </Demo>
          <Demo title="Dialog" code="<Dialog>" note="Title, optional subtitle, body, and a footer with the primary action last.">
            <button type="button" className="btn" onClick={() => setDialog(true)}>
              Open dialog
            </button>
          </Demo>
          <Demo title="Toast" code="useToast()" note="Confirms something that just happened; may carry one undo.">
            <button type="button" className="btn" onClick={() => toast('Saved to this browser.', { label: 'Undo', run: () => {} })}>
              Show toast
            </button>
          </Demo>
        </div>
      </Section>

      <Section id="feedback" title="Feedback" lead="Say what happened in plain words, in the place it happened.">
        <div className="sg-grid">
          <Demo title="Inline messages" code=".text-danger · .text-ok · .muted">
            <div className="stack gap-4">
              <p className="small text-danger">That link isn't a Tibia100 collection.</p>
              <p className="small text-ok">Kept up to date.</p>
              <p className="small muted">Your characters are stored only in this browser.</p>
            </div>
          </Demo>
          <Demo title="Keys" code="kbd">
            <span className="small">
              Paste with <kbd>Ctrl</kbd> + <kbd>V</kbd>
            </span>
          </Demo>
          <Demo title="Guessed variants" code="VariantGuessNote · .variant-note">
            <VariantGuessNote names={['Nomad', 'Horse']} />
          </Demo>
        </div>
      </Section>

      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Delete Tekilaa?"
        subtitle="This removes the character from this browser."
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDialog(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-danger" onClick={() => setDialog(false)}>
              <IconTrash /> Delete
            </button>
          </>
        }
      >
        <p>Dialogs are for a decision or a focused task. Body text is the base size.</p>
      </Dialog>
    </div>
  )
}
