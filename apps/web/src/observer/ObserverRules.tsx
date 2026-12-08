/**
 * The Observer rule editor: mini world changes, raids, bazaar, training and houses, and the
 * settings every rule shares, edited as a draft and saved together.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  EVENT_FIELDS,
  FORUM_FIELDS,
  NEWS_FIELDS,
  NOTIFICATION_SETTINGS,
  RAID_FIELDS,
  TRAINING_FIELDS,
  VOCATIONS,
  getResource,
  isManagedWorld,
  newBazaarRule,
  newMwcRule,
  newRaidRule,
  newTrainingRule,
  normalizeUserSettings,
  ruleLimits,
  ruleNameProblem,
  type Area,
  type BridgeSend,
  type CharacterData,
  type DynamicClientSettings,
  type ExploredAreaData,
  type MiniWorldChange,
  type NotificationSettings,
  type ObserverState,
  type UserSettings,
  type WatchStatus,
  type WorldData,
  type WorldTypeId,
} from '@tibia100/tibia-observer'
import { IconAlert, IconCheck, IconPlus, IconTrash } from '../components/icons'
import { labels, t } from '../i18n'
import { ChipToggles, ErrorBanner, fieldLabel, message, titleCase, useLoad } from './observerUi'

const SETTING_LABEL: Record<NotificationSettings, string> = labels({
  none: 'obs.setOff',
  appNotifications: 'obs.setApp',
  appAndPushNotifications: 'obs.setPush',
})

type Refs = {
  worlds: WorldData[]
  mwc: MiniWorldChange[]
  areas: Area[]
  explored: ExploredAreaData[]
  characters: CharacterData[]
  invalid: Set<string>
}

async function loadRefs(send: BridgeSend): Promise<Refs> {
  const settled = await Promise.allSettled([
    getResource(send, 'worlds'),
    getResource(send, 'mwcCatalog'),
    getResource(send, 'areas'),
    getResource(send, 'exploredAreas'),
    getResource(send, 'characters'),
    getResource(send, 'invalidRuleGuids'),
  ])
  const v = <T,>(i: number, fallback: T): T => (settled[i]!.status === 'fulfilled' ? ((settled[i] as PromiseFulfilledResult<T>).value ?? fallback) : fallback)
  return {
    worlds: [...v<WorldData[]>(0, [])].sort((a, b) => a.name.localeCompare(b.name)),
    mwc: [...v<MiniWorldChange[]>(1, [])].sort((a, b) => a.name.localeCompare(b.name)),
    areas: [...v<Area[]>(2, [])].sort((a, b) => a.name.localeCompare(b.name)),
    explored: v<ExploredAreaData[]>(3, []),
    characters: v<CharacterData[]>(4, []),
    invalid: new Set(v<string[]>(5, [])),
  }
}

type Draft = UserSettings
type SetDraft = (fn: (d: Draft) => Draft) => void

export function Rules({ send, state, onSaved }: { send: BridgeSend; state: ObserverState; onSaved: (s: ObserverState) => void }) {
  const saved = useMemo(() => normalizeUserSettings(state.settings), [state.settings])
  const [draft, setDraftState] = useState<Draft>(saved)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  const refs = useLoad(() => loadRefs(send), [send])
  useEffect(() => setDraftState(saved), [saved])

  const setDraft: SetDraft = (fn) => {
    setOk(false)
    setDraftState(fn)
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const limits = state.limits
  const problems = [
    ...draft.miniWorldChangeNotificationRules.map((r) => ruleNameProblem(r.ruleName, limits)),
    ...draft.raidNotificationRules.map((r) => ruleNameProblem(r.ruleName, limits)),
    ...draft.characterBazaarNotificationRules.map((r) => ruleNameProblem(r.ruleName, limits)),
  ].filter(Boolean)

  const save = () => {
    setBusy(true)
    setError(null)
    send({ type: 'saveSettings', settings: draft }).then(
      (s) => {
        onSaved(s)
        setBusy(false)
        setOk(true)
      },
      (e: unknown) => {
        setError(message(e))
        setBusy(false)
      },
    )
  }

  const r = refs.data
  return (
    <div className="stack gap-16">
      {refs.error && <ErrorBanner error={refs.error} />}
      {r && r.invalid.size > 0 && (
        <div className="banner">
          <IconAlert />
          <span>{t('obs.invalidRules', { n: r.invalid.size })}</span>
        </div>
      )}
      {!r && refs.loading && <p className="muted">{t('obs.loadingRefs')}</p>}
      {r && (
        <>
          <MwcRules draft={draft} setDraft={setDraft} refs={r} limits={limits} watch={state.watch} />
          <RaidRules draft={draft} setDraft={setDraft} refs={r} limits={limits} watch={state.watch} />
          <BazaarRules draft={draft} setDraft={setDraft} refs={r} limits={limits} />
          <TrainingRules draft={draft} setDraft={setDraft} refs={r} limits={limits} />
          <HouseRules draft={draft} setDraft={setDraft} refs={r} limits={limits} />
          <GlobalRules draft={draft} setDraft={setDraft} />
        </>
      )}
      <div className={`obs-savebar${dirty ? ' dirty' : ''}`}>
        <span className="grow muted small">
          {problems.length ? problems[0] : dirty ? t('obs.unsaved') : ok ? t('obs.savedObs') : t('obs.storedOn')}
        </span>
        <button type="button" className="btn btn-sm btn-ghost" disabled={!dirty || busy} onClick={() => setDraftState(saved)}>
          {t('obs.discard')}
        </button>
        <button type="button" className="btn btn-sm btn-primary" disabled={!dirty || busy || problems.length > 0} onClick={save}>
          {busy ? (
            t('obs.saving')
          ) : ok && !dirty ? (
            <>
              <IconCheck /> {t('obs.saved')}
            </>
          ) : (
            t('common.save')
          )}
        </button>
      </div>
      <ErrorBanner error={error} />
    </div>
  )
}

type SectionProps = { draft: Draft; setDraft: SetDraft; refs: Refs; limits: DynamicClientSettings | null; watch?: WatchStatus }

function Section({
  title,
  count,
  max,
  hint,
  onAdd,
  addLabel,
  children,
}: {
  title: string
  count: number
  max?: number
  hint?: ReactNode
  onAdd?: () => void
  addLabel?: string
  children: ReactNode
}) {
  return (
    <details className="card obs-section" open={count > 0}>
      <summary>
        <span className="grow">
          <b>{title}</b>{' '}
          <span className="muted small">
            {count}
            {max != null ? ` ${t('obs.ofMax', { n: max })}` : ''}
          </span>
        </span>
      </summary>
      <div className="stack gap-12 obs-section-body">
        {hint && <p className="field-hint">{hint}</p>}
        {children}
        {onAdd && (
          <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={onAdd} disabled={max != null && count >= max}>
            <IconPlus /> {addLabel ?? t('obs.addRule')}
          </button>
        )}
      </div>
    </details>
  )
}

function SettingSelect({
  label,
  value,
  onChange,
  required,
}: {
  label: string
  value: NotificationSettings | undefined
  onChange: (v: NotificationSettings) => void
  /** Tibia100 relies on it: "Off" isn't offered. */
  required?: boolean
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="select" value={value ?? 'none'} onChange={(e) => onChange(e.target.value as NotificationSettings)}>
        {NOTIFICATION_SETTINGS.filter((s) => !required || s !== 'none' || value === 'none').map((s) => (
          <option key={s} value={s}>
            {SETTING_LABEL[s]}
          </option>
        ))}
      </select>
    </label>
  )
}

function WorldSelect({
  value,
  worlds,
  onChange,
  disabled,
}: {
  value: string | undefined
  worlds: WorldData[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const names = worlds.map((w) => w.name)
  if (value && !names.includes(value)) names.unshift(value)
  return (
    <label className="field">
      <span className="field-label">{t('char.world')}</span>
      <select className="select" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}

function RuleCard({
  name,
  onName,
  invalid,
  limits,
  onRemove,
  managed,
  children,
}: {
  name: string | undefined
  onName?: (v: string) => void
  invalid?: boolean
  limits: DynamicClientSettings | null
  onRemove: () => void
  /** Tibia100 keeps this rule: it can't be removed and only its name and push setting are editable. */
  managed?: boolean
  children: ReactNode
}) {
  const problem = onName ? ruleNameProblem(name, limits) : null
  return (
    <div className={`obs-rule stack gap-12${invalid ? ' invalid' : ''}`}>
      <div className="row gap-8">
        {onName ? (
          <label className="field grow">
            <span className="field-label">{t('obs.ruleName')}</span>
            <input className="input" value={name ?? ''} onChange={(e) => onName(e.target.value)} aria-invalid={!!problem} />
          </label>
        ) : (
          <b className="grow">{name}</b>
        )}
        {managed ? (
          <span className="chip" style={{ alignSelf: 'flex-end' }} title={t('obs.managedTitle')}>
            {t('obs.managed')}
          </span>
        ) : (
          <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={onRemove} aria-label={t('obs.removeRule')} style={{ alignSelf: 'flex-end' }}>
            <IconTrash />
          </button>
        )}
      </div>
      {problem && <p className="field-hint obs-problem">{problem}</p>}
      {invalid && <p className="field-hint obs-problem">{t('obs.invalid')}</p>}
      {children}
    </div>
  )
}

function replaceAt<T>(list: T[], i: number, patch: Partial<T>): T[] {
  return list.map((x, j) => (j === i ? { ...x, ...patch } : x))
}

function MwcRules({ draft, setDraft, refs, limits, watch }: SectionProps) {
  const rules = draft.miniWorldChangeNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) => setDraft((d) => ({ ...d, miniWorldChangeNotificationRules: fn(d.miniWorldChangeNotificationRules) }))
  const allIds = refs.mwc.map((m) => m.id)
  return (
    <Section
      title={t('world.mwc')}
      count={rules.length}
      max={ruleLimits(limits).mwc}
      hint={t('obs.mwcHint')}
      onAdd={() => set((l) => [...l, newMwcRule(refs.worlds[0]?.name ?? '', allIds)])}
    >
      {rules.map((rule, i) => {
        const managed = isManagedWorld(watch, 'mwc', rule.world)
        return (
          <RuleCard
            key={rule.ruleId}
            name={rule.ruleName}
            onName={(ruleName) => set((l) => replaceAt(l, i, { ruleName }))}
            invalid={refs.invalid.has(rule.ruleId)}
            limits={limits}
            managed={managed}
            onRemove={() => set((l) => l.filter((_, j) => j !== i))}
          >
            <div className="obs-grid">
              <WorldSelect value={rule.world} worlds={refs.worlds} disabled={managed} onChange={(world) => set((l) => replaceAt(l, i, { world }))} />
              <SettingSelect
                label={t('obs.notify')}
                value={rule.notifications}
                required={managed}
                onChange={(notifications) => set((l) => replaceAt(l, i, { notifications }))}
              />
              <label className="toggle" style={{ alignSelf: 'flex-end' }}>
                <input
                  type="checkbox"
                  checked={rule.isEnabled}
                  disabled={managed}
                  onChange={(e) => set((l) => replaceAt(l, i, { isEnabled: e.target.checked }))}
                />
                <span>{t('obs.enabled')}</span>
              </label>
            </div>
            <div className="row gap-8">
              <span className="field-label grow">
                {t('obs.changes')}{' '}
                <span className="muted">{t('obs.nOfM', { n: rule.miniworldChanges.length, m: allIds.length })}</span>
              </span>
              {!managed && (
                <>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((l) => replaceAt(l, i, { miniworldChanges: allIds }))}>
                    {t('filter.all')}
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((l) => replaceAt(l, i, { miniworldChanges: [] }))}>
                    {t('obs.none')}
                  </button>
                </>
              )}
            </div>
            <ChipToggles
              items={refs.mwc.map((m) => ({ id: m.id, label: m.name }))}
              selected={rule.miniworldChanges}
              disabled={managed}
              onChange={(miniworldChanges) => set((l) => replaceAt(l, i, { miniworldChanges }))}
            />
          </RuleCard>
        )
      })}
    </Section>
  )
}

function RaidRules({ draft, setDraft, refs, limits, watch }: SectionProps) {
  const rules = draft.raidNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) => setDraft((d) => ({ ...d, raidNotificationRules: fn(d.raidNotificationRules) }))
  const exploredFor = (world: string | undefined) =>
    new Set(refs.explored.find((e) => e.world.toLowerCase() === (world ?? '').toLowerCase())?.exploredAreas.map((a) => a.areaId) ?? [])
  return (
    <Section
      title={t('world.raids')}
      count={rules.length}
      max={ruleLimits(limits).raid}
      hint={t('obs.raidHint')}
      onAdd={() => {
        const world = refs.worlds[0]?.name ?? ''
        set((l) => [...l, newRaidRule(world, [...exploredFor(world)])])
      }}
    >
      {rules.map((rule, i) => {
        const explored = exploredFor(rule.world)
        const managed = isManagedWorld(watch, 'raid', rule.world)
        return (
          <RuleCard
            key={rule.ruleId ?? i}
            name={rule.ruleName}
            onName={(ruleName) => set((l) => replaceAt(l, i, { ruleName }))}
            invalid={!!rule.ruleId && refs.invalid.has(rule.ruleId)}
            limits={limits}
            managed={managed}
            onRemove={() => set((l) => l.filter((_, j) => j !== i))}
          >
            <div className="obs-grid">
              <WorldSelect value={rule.world} worlds={refs.worlds} disabled={managed} onChange={(world) => set((l) => replaceAt(l, i, { world }))} />
              {RAID_FIELDS.map(([k]) => (
                <SettingSelect key={k} label={fieldLabel(k)} value={rule[k]} required={managed} onChange={(v) => set((l) => replaceAt(l, i, { [k]: v }))} />
              ))}
            </div>
            <div className="row gap-8">
              <span className="field-label grow">
                {t('obs.regions')}{' '}
                <span className="muted">{t('obs.regionsCount', { picked: rule.regionIds?.length ?? 0, explored: explored.size })}</span>
              </span>
              {!managed && (
                <>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((l) => replaceAt(l, i, { regionIds: [...explored] }))}>
                    {t('obs.allExplored')}
                  </button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set((l) => replaceAt(l, i, { regionIds: [] }))}>
                    {t('obs.none')}
                  </button>
                </>
              )}
            </div>
            <ChipToggles
              items={refs.areas.map((a) => ({ id: a.areaId, label: a.name }))}
              selected={rule.regionIds ?? []}
              dim={(id) => !explored.has(id)}
              disabled={managed}
              onChange={(regionIds) => set((l) => replaceAt(l, i, { regionIds }))}
            />
          </RuleCard>
        )
      })}
    </Section>
  )
}

const WORLD_TYPES: { id: WorldTypeId; label: string }[] = [
  { id: 'openPvP', label: 'Open PvP' },
  { id: 'optionalPvP', label: 'Optional PvP' },
  { id: 'hardcorePvP', label: 'Hardcore PvP' },
  { id: 'retroOpenPvP', label: 'Retro Open PvP' },
  { id: 'retroHardcorePvP', label: 'Retro Hardcore PvP' },
]

function BazaarRules({ draft, setDraft, refs, limits }: SectionProps) {
  const rules = draft.characterBazaarNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) =>
    setDraft((d) => ({ ...d, characterBazaarNotificationRules: fn(d.characterBazaarNotificationRules) }))
  return (
    <Section
      title={t('obs.catBazaar')}
      count={rules.length}
      max={ruleLimits(limits).bazaar}
      hint={t('obs.bazaarHint')}
      onAdd={() => set((l) => [...l, newBazaarRule()])}
    >
      {rules.map((rule, i) => (
        <RuleCard
          key={rule.ruleId ?? i}
          name={rule.ruleName}
          onName={(ruleName) => set((l) => replaceAt(l, i, { ruleName }))}
          invalid={!!rule.ruleId && refs.invalid.has(rule.ruleId)}
          limits={limits}
          onRemove={() => set((l) => l.filter((_, j) => j !== i))}
        >
          <div className="obs-grid">
            <SettingSelect
              label={t('obs.auctionStarted')}
              value={rule.characterAuctionStarted}
              onChange={(characterAuctionStarted) => set((l) => replaceAt(l, i, { characterAuctionStarted }))}
            />
            <label className="field">
              <span className="field-label">{t('obs.maxLevel')}</span>
              <input
                className="input num"
                type="number"
                min={1}
                value={rule.maxLevel ?? ''}
                placeholder={t('filter.any')}
                onChange={(e) => set((l) => replaceAt(l, i, { maxLevel: e.target.value ? Number(e.target.value) : undefined }))}
              />
            </label>
            <label className="field">
              <span className="field-label">{t('obs.addWorld')}</span>
              <select
                className="select"
                value=""
                onChange={(e) => {
                  const w = e.target.value
                  if (w) set((l) => replaceAt(l, i, { worlds: [...new Set([...(rule.worlds ?? []), w])] }))
                }}
              >
                <option value="">{t('obs.anyWorld')}</option>
                {refs.worlds
                  .filter((w) => !rule.worlds?.includes(w.name))
                  .map((w) => (
                    <option key={w.name} value={w.name}>
                      {w.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {(rule.worlds?.length ?? 0) > 0 && (
            <div className="chips">
              {rule.worlds!.map((w) => (
                <button
                  key={w}
                  type="button"
                  className="chip"
                  aria-pressed
                  title={t('obs.remove')}
                  onClick={() => set((l) => replaceAt(l, i, { worlds: rule.worlds!.filter((x) => x !== w) }))}
                >
                  {w} ×
                </button>
              ))}
            </div>
          )}
          <span className="field-label">{t('obs.vocations')}</span>
          <ChipToggles
            items={VOCATIONS.map((v) => ({ id: v, label: titleCase(v) }))}
            selected={(rule.vocations ?? []) as string[]}
            onChange={(vocations) => set((l) => replaceAt(l, i, { vocations: vocations as typeof rule.vocations }))}
          />
          <span className="field-label">{t('obs.worldTypes')}</span>
          <ChipToggles items={WORLD_TYPES} selected={rule.worldTypes ?? []} onChange={(worldTypes) => set((l) => replaceAt(l, i, { worldTypes }))} />
          <div className="row gap-16 wrap">
            {(
              [
                ['battlEyeProtected', 'obs.beGreen'],
                ['battlEyeInitiallyActive', 'obs.beYellow'],
                ['notProtected', 'obs.beNone'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="toggle">
                <input type="checkbox" checked={rule[k] ?? false} onChange={(e) => set((l) => replaceAt(l, i, { [k]: e.target.checked }))} />
                <span>{t(label)}</span>
              </label>
            ))}
          </div>
        </RuleCard>
      ))}
    </Section>
  )
}

function TrainingRules({ draft, setDraft, refs, limits }: SectionProps) {
  const rules = draft.offlineTrainingNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) =>
    setDraft((d) => ({ ...d, offlineTrainingNotificationRules: fn(d.offlineTrainingNotificationRules) }))
  const max = ruleLimits(limits).training
  const ruled = new Set(rules.map((r) => String(r.characterId)))
  const free = refs.characters.filter((c) => !ruled.has(String(c.characterId)))
  return (
    <Section title={t('obs.training')} count={rules.length} max={max} hint={t('obs.trainingHint')}>
      {rules.map((rule, i) => (
        <RuleCard key={String(rule.characterId ?? i)} name={rule.characterName ?? t('obs.characterN', { id: String(rule.characterId) })} limits={limits} onRemove={() => set((l) => l.filter((_, j) => j !== i))}>
          <div className="obs-grid">
            {TRAINING_FIELDS.map(([k]) => (
              <SettingSelect key={k} label={fieldLabel(k)} value={rule[k]} onChange={(v) => set((l) => replaceAt(l, i, { [k]: v }))} />
            ))}
          </div>
        </RuleCard>
      ))}
      {free.length > 0 && rules.length < max && (
        <label className="field" style={{ maxWidth: 320 }}>
          <span className="field-label">{t('obs.addChar')}</span>
          <select
            className="select"
            value=""
            onChange={(e) => {
              const c = free.find((x) => String(x.characterId) === e.target.value)
              if (c) set((l) => [...l, newTrainingRule(c.characterId, c.name)])
            }}
          >
            <option value="">{t('add.choose')}</option>
            {free.map((c) => (
              <option key={c.characterId} value={c.characterId}>
                {c.name} ({c.world})
              </option>
            ))}
          </select>
        </label>
      )}
    </Section>
  )
}

function HouseRules({ draft, setDraft, refs, limits }: SectionProps) {
  const rules = draft.houseNotificationRules
  const set = (fn: (l: typeof rules) => typeof rules) => setDraft((d) => ({ ...d, houseNotificationRules: fn(d.houseNotificationRules) }))
  return (
    <Section
      title={t('obs.catHouses')}
      count={rules.length}
      max={ruleLimits(limits).house}
      hint={t('obs.houseHint')}
    >
      {rules.map((rule, i) => (
        <RuleCard
          key={rule.ruleId ?? i}
          name={`${rule.ruleName ?? t('obs.houseRule')}${rule.world ? ` · ${rule.world}` : ''}`}
          invalid={!!rule.ruleId && refs.invalid.has(rule.ruleId)}
          limits={limits}
          onRemove={() => set((l) => l.filter((_, j) => j !== i))}
        >
          <div className="obs-grid">
            <SettingSelect label={t('obs.newOwner')} value={rule.houseOwnerChanged} onChange={(houseOwnerChanged) => set((l) => replaceAt(l, i, { houseOwnerChanged }))} />
            <SettingSelect label={t('obs.auctioned')} value={rule.houseAuctioned} onChange={(houseAuctioned) => set((l) => replaceAt(l, i, { houseAuctioned }))} />
          </div>
        </RuleCard>
      ))}
    </Section>
  )
}

function GlobalRules({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const groups = [
    ['world.events', 'eventNotificationRule', EVENT_FIELDS],
    ['obs.catNews', 'newsNotificationRule', NEWS_FIELDS],
    ['obs.catForum', 'forumNotificationRule', FORUM_FIELDS],
  ] as const
  return (
    <>
      {groups.map(([title, key, fields]) => {
        const rule = draft[key] as unknown as Record<string, NotificationSettings>
        const on = fields.filter(([k]) => rule[k] && rule[k] !== 'none').length
        return (
          <details key={key} className="card obs-section">
            <summary>
              <span className="grow">
                <b>{t(title)}</b> <span className="muted small">{on ? t('obs.nOn', { n: on }) : t('obs.offLower')}</span>
              </span>
            </summary>
            <div className="obs-grid obs-section-body">
              {fields.map(([k]) => (
                <SettingSelect
                  key={k}
                  label={fieldLabel(k)}
                  value={rule[k]}
                  required={key === 'eventNotificationRule'}
                  onChange={(v) => setDraft((d) => ({ ...d, [key]: { ...(d[key] as object), [k]: v } }))}
                />
              ))}
            </div>
          </details>
        )
      })}
    </>
  )
}
