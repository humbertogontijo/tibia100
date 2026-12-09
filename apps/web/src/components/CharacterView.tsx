import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EntryDetailsProvider } from "./EntryDetails";
import {
  isCreatureMetric,
  STEP_MAX,
  METRIC_LABEL,
  METRICS,
  type Catalog,
  type CreatureMetric,
  type Metric,
} from "../data/catalog";
import {
  setStep,
  stepOf,
  toggleKey,
  withAchievementUnlocks,
  type Character,
  type ListMetric,
} from "../data/characters";
import { auctionPath } from "../data/lookup";
import { completionOf, PART_LABEL, TABS, type PartKey } from "../lib/completion";
import { provenTitles } from "../lib/titles";
import { partSources } from "../lib/partSources";
import { useCountResets, useScoreParts, useStoredChoice } from "../data/prefs";
import { Avatar, characterMeta, Showcase } from "./CharacterBits";
import { CategoryPanel } from "./CategoryPanel";
import { CompletionCard, SourceBanner } from "./Completion";
import { IconCheck, IconEdit, IconImage, IconPaste, IconPlus, IconTrophy } from "./icons";
import { AchievementImportDialog } from "./AchievementImportDialog";
import { AddItemsDialog } from "./AddItemsDialog";
import { AXIS_TABS, axisOfTab, CategoryNav, PART_METRIC, parsePart } from "./PartTabs";
import { BoostedToday } from "./Planner";
import { TitlesPanel } from "./TitlesPanel";
import { OutfitEditor } from "./OutfitEditor";
import { ExtrasPanel } from "./ExtrasPanel";
import { QuestsPanel } from "./QuestsPanel";
import { CharmsPanel } from "./CharmsPanel";
import { bestiaryStepFromKills, bossStepFromKills, killThresholds } from "../data/characterFile";
import { Dialog, useToast } from "./ui";
import { ScreenshotImport } from "./ScreenshotImport";
import { HuntLogImport } from "./HuntLogImport";
import { WorldNow } from "../observer/WorldNow";
import { t, tr, useLang } from '../i18n'


/**
 * Everything about one character. Editable for your own characters; read-only for shared ones.
 * `onChange` receives the full next record; the caller persists it.
 */
/**
 * Tabs the Tibia.com achievement import can change: achievements, what they unlock (outfits, mounts,
 * quests) and the titles proven from those.
 */
const IMPORT_TABS = new Set<PartKey>(["achievements", "quests", "outfits", "mounts", "titles"]);

export function CharacterView({
  catalog,
  character: saved,
  editable,
  onChange,
  headerActions,
  banner,
  afterSummary,
}: {
  catalog: Catalog;
  character: Character;
  editable: boolean;
  onChange?: (next: Character) => void;
  headerActions?: ReactNode;
  banner?: ReactNode;
  /** Under the completion card, above the category lists (the character's collections). */
  afterSummary?: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const [parts, togglePart, resetParts] = useScoreParts();
  const [resets] = useCountResets();
  const lang = useLang();
  // Without `?tab=`, the page reopens on the category last looked at (first: the first one counted).
  const [lastTab, setLastTab] = useStoredChoice<PartKey>(
    "tibia100.tab",
    TABS,
    parsePart(null, parts.find((k): k is PartKey => k !== "echo") ?? "charm"),
  );
  const part = parsePart(params.get("tab"), lastTab);
  // The score card: the full card, or a strip that leaves the room to the lists.
  const [cardPref, setCardPref] = useStoredChoice<"auto" | "full" | "compact">(
    "tibia100.card",
    ["auto", "full", "compact"],
    "auto",
  );
  const tabsRef = useRef<HTMLDivElement>(null);
  const go = (next: PartKey, scroll = false) => {
    const p = new URLSearchParams(params);
    // Echo Wardens and Animus Masteries show on the bestiary tab's rows.
    const tab = next === "animus" || next === "echo" ? "charm" : next;
    p.set("tab", tab);
    setLastTab(tab);
    // Older links opened Echo Wardens or Animus Masteries as their own list.
    p.delete("sub");
    // Older links carried the To do / All view, now one list.
    p.delete("list");
    setParams(p, { replace: true });
    if (scroll)
      requestAnimationFrame(() => {
        const section = tabsRef.current;
        if (!section) return;
        // Land just under the sticky header (and the top bar above it).
        const head = document.querySelector<HTMLElement>(".char-head-sticky");
        const over = head ? parseFloat(getComputedStyle(head).top) + head.offsetHeight : 0;
        const top = section.getBoundingClientRect().top + window.scrollY - over - 12;
        window.scrollTo({ top, behavior: "smooth" });
      });
  };
  const metric = PART_METRIC[part];
  const toast = useToast();
  const [dialog, setDialog] = useState<"achievements" | "add" | "scan" | "hunt" | null>(null);
  const [lookOpen, setLookOpen] = useState(false);
  const { sentinelRef, stuck } = useStickyHead();
  // Edits go to a draft that only reaches the saved character on Apply.
  const [draft, setDraft] = useState<Character | null>(null);
  // Cancel with changes asks first: the draft can hold a whole session of ticks.
  const [discarding, setDiscarding] = useState(false);
  const editing = draft != null;
  const character = draft ?? saved;
  const changes = useMemo(
    () => (draft ? countChanges(saved, draft) : 0),
    [saved, draft],
  );

  useEffect(() => setDraft(null), [saved.id]);
  useEffect(() => {
    if (!changes) setDiscarding(false);
  }, [changes]);
  useEffect(() => {
    if (!changes) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changes]);

  const completion = useMemo(
    () => completionOf(catalog, character, parts, resets),
    [catalog, character, parts, resets],
  );

  const startEditing = () => setDraft((d) => d ?? saved);
  /** The Tibia.com import: its result lands in the edit draft, on the achievements list, to review and apply. */
  const openImport = () => {
    go("achievements", true);
    startEditing();
    setDialog("achievements");
  };
  /** Open a category's full list in edit mode. */
  const openList = (k: PartKey) => {
    go(k, true);
    startEditing();
  };
  const allSources = useMemo(
    () =>
      editable
        ? partSources(catalog, character, completion, {
            paste: () => openImport(),
            open: openList,
          })
        : undefined,
    // The callbacks only read the URL params at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editable, catalog, character, completion, params, lang],
  );
  // While editing, the lists speak for themselves.
  const sources = editing ? undefined : allSources;
  // Once every counted category has its data, the card opens as a strip (the player can switch).
  const filled = allSources != null && !completion.parts.some((k) => allSources[k].status === "todo");
  const compact = editable && (cardPref === "compact" || (cardPref === "auto" && filled));
  // What one more finished entry in the open category adds to the score, in percent points.
  const counted = completion.parts.filter((k) => completion.max[k] > 0);
  const scoreGain =
    completion.parts.includes(part) && completion.max[part] > 0
      ? 100 / (completion.max[part] * counted.length)
      : undefined;
  function apply() {
    if (draft && changes && onChange) {
      // The profile and details may have been refreshed from TibiaData while editing; keep the newer ones.
      onChange({
        ...draft,
        profile: saved.profile,
        world: saved.world,
        vocation: saved.vocation,
        level: saved.level,
        sex: saved.sex,
      });
      toast(t("view.saved", { n: changes }), {
        label: t("view.undo"),
        run: () => onChange(saved),
      });
    }
    setDraft(null);
  }

  function commit(next: Character, message?: string) {
    setDraft(next);
    if (message) toast(message);
  }

  /** Achievements were added: also add the outfits, mounts and quest lines they prove. */
  function commitAchievements(next: Character, message: string, outfitPicks?: Record<string, number>) {
    const u = withAchievementUnlocks(catalog, next, outfitPicks);
    const extra = [
      u.outfits ? t("view.nOutfits", { n: u.outfits }) : null,
      u.mounts ? t("view.nMounts", { n: u.mounts }) : null,
      u.quests ? t("view.nQuests", { n: u.quests }) : null,
    ].filter(Boolean);
    commit(
      u.next,
      extra.length
        ? t("view.plusUnlock", { message, extra: extra.join(t("common.and")) })
        : message,
    );
  }

  function toggle(metric: ListMetric, key: string, on: boolean) {
    // Ticking a creature means it's completed; the step pips lower it.
    if (isCreatureMetric(metric))
      commit(setStep(character, metric, key, on ? STEP_MAX[metric] : null));
    else
      commit({ ...character, [metric]: toggleKey(character[metric], key, on) });
  }

  function changeStep(
    metric: CreatureMetric,
    key: string,
    step: number | null,
  ) {
    commit(setStep(character, metric, key, step));
  }

  /** A kill count sets the step it implies (and the creature as started once killed). */
  function setKills(metric: CreatureMetric, key: string, kills: number | null) {
    const all = { ...character.kills, [metric]: { ...character.kills?.[metric] } };
    if (kills == null) delete all[metric]![key];
    else all[metric]![key] = kills;
    let next: Character = { ...character, kills: all };
    const th = killThresholds(catalog, metric, key);
    if (kills != null && th && (metric === "bosstiary" || kills > 0)) {
      const step = metric === "bestiary" ? bestiaryStepFromKills(kills, th) : bossStepFromKills(kills, th);
      next = setStep(next, metric, key, step);
    }
    commit(next);
  }

  function setNote(key: string, note: string) {
    const notes = { ...character.notes };
    if (note) notes[`quest:${key}`] = note;
    else delete notes[`quest:${key}`];
    commit({ ...character, notes });
  }

  function toggleList(
    field: "echo" | "animus" | "questActive" | "unobtainable",
    key: string,
    on: boolean,
  ) {
    commit({
      ...character,
      [field]: toggleKey(character[field] ?? [], key, on),
    });
  }

  /** A proven title (see `provenTitles`) is taken off with `titleOff`; the rest are ticks. */
  function toggleTitle(key: string, on: boolean) {
    const proven = provenTitles(catalog, character).includes(key);
    const title = toggleKey(character.title ?? [], key, on && !proven);
    const titleOff = toggleKey(character.titleOff ?? [], key, !on && proven);
    const next: Character = { ...character, title };
    if (titleOff.length) next.titleOff = titleOff;
    else delete next.titleOff;
    commit(next);
  }

  function setOutfit(key: string, addons: number | null) {
    const outfit = { ...character.outfit };
    if (addons == null) delete outfit[key];
    else outfit[key] = addons;
    commit({ ...character, outfit });
  }

  function addKeys(metric: Metric, keys: string[]) {
    if (metric === "outfit") {
      const outfit = { ...character.outfit };
      let added = 0;
      for (const k of keys)
        if (!(k in outfit)) {
          outfit[k] = 0;
          added++;
        }
      commit({ ...character, outfit }, t("view.addedOutfits", { n: added }));
      return;
    }
    const before = new Set(character[metric]);
    const merged = [...before, ...keys.filter((k) => !before.has(k))];
    let next: Character = { ...character, [metric]: merged };
    // Picked creatures count as completed (unless already there at some step).
    if (isCreatureMetric(metric))
      for (const k of keys)
        if (!before.has(k)) next = setStep(next, metric, k, STEP_MAX[metric]);
    const message = t("view.addedN", { n: merged.length - before.size, what: METRIC_LABEL[metric].toLowerCase() });
    if (metric === "achievement") commitAchievements(next, message);
    else commit(next, message);
  }

  const tabActions =
    editing && metric ? (
      <button type="button" className="btn" onClick={() => setDialog("add")}>
        <IconPlus /> {t("view.add", { what: METRIC_LABEL[metric].toLowerCase() })}
      </button>
    ) : null;

  return (
    <EntryDetailsProvider catalog={catalog} character={character}>
      <div>
        {banner}
        <div ref={sentinelRef} aria-hidden />
        <header className={stuck ? "char-head char-head-sticky stuck" : "char-head char-head-sticky"}>
          <Avatar
            catalog={catalog}
            character={character}
            large
            onCustomize={editable && onChange ? () => setLookOpen(true) : undefined}
          />
          {editable && onChange && (
            <OutfitEditor
              open={lookOpen}
              onClose={() => setLookOpen(false)}
              catalog={catalog}
              character={character}
              onSave={(look) => {
                // A display choice, not an edit: save it straight away (and keep any draft in step).
                onChange(withLook(saved, look));
                setDraft((d) => d && withLook(d, look));
              }}
            />
          )}
          <div className="grow">
            <h1>{character.name}</h1>
            <div className="meta">
              {characterMeta(character).map((m, i) => (
                <span key={m}>
                  {i > 0 && <span className="dot">· </span>}
                  {m}
                </span>
              ))}
              {character.source.kind === "bazaar" && (
                <span className="muted">
                  <span className="dot">· </span>
                  {tr("view.forkedLink", {
                    snapshot: (
                      <Link to={auctionPath(character.source.auctionId)}>
                        {t("view.snapshot")}
                      </Link>
                    ),
                    date: character.source.auctionDate,
                  })}
                </span>
              )}
            </div>
            <Showcase
              catalog={catalog}
              character={character}
              onPick={
                editable && onChange
                  ? (ids) => {
                      // A display choice, not an edit: save it straight away (and keep any draft in step).
                      onChange({ ...saved, showcase: ids });
                      setDraft((d) => d && { ...d, showcase: ids });
                    }
                  : undefined
              }
            />
          </div>
          <div className="char-head-actions">
            {editable &&
              (editing ? (
                <span className="editing-tag">
                  <IconEdit /> {t("view.editing")}
                </span>
              ) : (
                <button type="button" className="btn" onClick={startEditing}>
                  <IconEdit /> {t("view.edit")}
                </button>
              ))}
            {headerActions}
          </div>
        </header>

        {editable && !editing && saved.achievement.length === 0 && (
          <div className="banner banner-accent import-cta">
            <IconTrophy />
            <div className="grow">
              <b>{t("view.importCtaTitle")}</b>
              <p>{t("view.importCtaText")}</p>
            </div>
            <button type="button" className="btn btn-primary" onClick={openImport}>
              {t("view.import")}
            </button>
          </div>
        )}

        {editable && <WorldNow catalog={catalog} character={saved} />}

        <CompletionCard
          completion={completion}
          name={character.name}
          onAxis={(a) => {
            // An area opens on its first category; picking the open one keeps its category.
            if (axisOfTab(part) !== a) go(AXIS_TABS[a][0]);
          }}
          onToggle={togglePart}
          onReset={resetParts}
          sources={sources}
          selected={axisOfTab(part)}
          compact={compact}
          onCompact={editable ? (on) => setCardPref(on ? "compact" : "full") : undefined}
        />

        {!editing && !compact && afterSummary}

        <section
          ref={tabsRef}
          className="part-section"
          role="tabpanel"
          aria-label={PART_LABEL[part]}
        >
          <CategoryNav
            catalog={catalog}
            completion={completion}
            selected={part}
            onSelect={(k) => go(k)}
          />
          {sources && <SourceBanner source={sources[part]} />}
          {sources && part === "charm" && completion.parts.includes("animus") && (
            <SourceBanner source={sources.animus} />
          )}

          {(part === "charm" || part === "boss") && (
            <div className="part-boosted">
              <BoostedToday
                catalog={catalog}
                character={character}
                only={part === "charm" ? "creature" : "boss"}
              />
            </div>
          )}

          {part === "titles" ? (
            <TitlesPanel
              key={part}
              catalog={catalog}
              character={character}
              editable={editing}
              onToggle={toggleTitle}
            />
          ) : (
            metric && (
              <CategoryPanel
                key={metric}
                catalog={catalog}
                metric={metric}
                character={character}
                editable={editing}
                onToggle={(key, on) =>
                  metric !== "outfit" && toggle(metric, key, on)
                }
                onOutfit={setOutfit}
                onStep={(key, step) =>
                  isCreatureMetric(metric) && changeStep(metric, key, step)
                }
                onExtra={(key, field, on) => toggleList(field, key, on)}
                onKills={isCreatureMetric(metric) ? (key, kills) => setKills(metric, key, kills) : undefined}
                onNote={metric === "quest" ? setNote : undefined}
                actions={tabActions}
                scoreGain={scoreGain}
                store={
                  metric === "outfit" || metric === "mount"
                    ? {
                        count: (metric === "outfit" ? catalog.storeOutfit : catalog.storeMount).length,
                        render: (all: boolean) => (
                          <ExtrasPanel
                            catalog={catalog}
                            character={character}
                            kind={metric === "outfit" ? "storeOutfit" : "storeMount"}
                            editable={editing}
                            onChange={(next) => commit(next)}
                            all={all}
                          />
                        ),
                      }
                    : undefined
                }
                />
            )
          )}
          {metric === "quest" && part !== "titles" && (
            <QuestsPanel
              catalog={catalog}
              character={character}
              editable={editing}
              onChange={(next) => commit(next)}
            />
          )}
          {part === "charm" && (
            <CharmsPanel
              catalog={catalog}
              character={character}
              editable={editing}
              onChange={(next) => commit(next)}
            />
          )}
        </section>

        {/* With the card as a strip the lists come first; the collections follow them. */}
        {!editing && compact && afterSummary}

        {editing && discarding && changes > 0 && (
          <div className="edit-bar edit-bar-confirm" role="alertdialog" aria-label={t("view.discardQ", { n: changes })}>
            <span className="grow">
              <b>{t("view.discardQ", { n: changes })}</b>
            </span>
            <button type="button" className="btn btn-ghost" onClick={() => setDiscarding(false)} autoFocus>
              {t("view.keepEditing")}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setDiscarding(false);
                setDraft(null);
              }}
            >
              {t("view.discard")}
            </button>
          </div>
        )}
        {editing && !(discarding && changes > 0) && (
          <div className="edit-bar" role="region" aria-label={t("view.editing")}>
            <span className="grow">
              <b>{t("view.editing")}</b>
              <span className="muted">
                {" "}
                ·{" "}
                {changes ? t("view.changes", { n: changes }) : t("view.noChanges")}
                <span className="edit-bar-detail">
                  {" "}
                  {changes ? t("view.notSavedYet") : t("view.yet")}
                </span>
              </span>
            </span>
            {IMPORT_TABS.has(part) && (
              <button
                type="button"
                className="btn btn-accent edit-bar-import"
                onClick={() => setDialog("achievements")}
              >
                <IconTrophy /> <span>{t("view.import")}</span>
              </button>
            )}
            {/* Bestiary and bosstiary progress can be read off Cyclopedia screenshots. */}
            {metric && isCreatureMetric(metric) && (
              <button
                type="button"
                className="btn btn-accent edit-bar-import"
                onClick={() => setDialog("scan")}
              >
                <IconImage /> <span>{t("scan.title")}</span>
              </button>
            )}
            {/* A pasted hunting session adds its kills to both lists. */}
            {metric && isCreatureMetric(metric) && (
              <button
                type="button"
                className="btn btn-accent edit-bar-import"
                onClick={() => setDialog("hunt")}
              >
                <IconPaste /> <span>{t("hunt.title")}</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => (changes ? setDiscarding(true) : setDraft(null))}
            >
              {t("common.cancel")}
            </button>
            <button type="button" className="btn btn-primary" onClick={apply}>
              <IconCheck /> {changes ? t("view.applyN", { n: changes }) : t("card.done")}
            </button>
          </div>
        )}

        {editable && (
          <>
            <AchievementImportDialog
              open={dialog === "achievements"}
              onClose={() => setDialog(null)}
              catalog={catalog}
              character={character}
              onImport={(ids, mounts, remove, outfitPicks) => {
                const before = new Set(character.achievement);
                const added = ids.filter((id) => !before.has(id));
                const drop = new Set(remove);
                commitAchievements(
                  {
                    ...character,
                    achievement: [...character.achievement.filter((id) => !drop.has(id)), ...added],
                    mount: [...new Set([...character.mount, ...mounts])],
                  },
                  [
                    t("view.addedAch", { n: added.length }),
                    remove.length ? t("view.removed", { n: remove.length }) : null,
                  ]
                    .filter(Boolean)
                    .join(", "),
                  outfitPicks,
                );
              }}
            />
            {metric && (
              <AddItemsDialog
                open={dialog === "add"}
                onClose={() => setDialog(null)}
                catalog={catalog}
                metric={metric}
                owned={
                  new Set(
                    metric === "outfit"
                      ? Object.keys(character.outfit)
                      : character[metric],
                  )
                }
                onAdd={(keys) => addKeys(metric, keys)}
                character={character}
                onTibiaPage={() => {
                  go("achievements");
                  setDialog("achievements");
                }}
              />
            )}
            {metric && isCreatureMetric(metric) && (
              <Dialog
                open={dialog === "scan"}
                onClose={() => setDialog(null)}
                title={`${t("scan.title")} · ${METRIC_LABEL[metric]}`}
                wide
              >
                {dialog === "scan" && (
                  <ScreenshotImport
                    key={metric}
                    catalog={catalog}
                    character={character}
                    metric={metric}
                    onApply={(next, n) => {
                      setDialog(null);
                      commit(next, t("scan.inDraft", { n }));
                    }}
                  />
                )}
              </Dialog>
            )}
            {metric && isCreatureMetric(metric) && (
              <Dialog
                open={dialog === "hunt"}
                onClose={() => setDialog(null)}
                title={t("hunt.title")}
                wide
              >
                {dialog === "hunt" && (
                  <HuntLogImport
                    catalog={catalog}
                    character={character}
                    onApply={(next, n) => {
                      setDialog(null);
                      commit(next, t("hunt.inDraft", { n }));
                    }}
                  />
                )}
              </Dialog>
            )}
          </>
        )}
      </div>
    </EntryDetailsProvider>
  );
}

function withLook(c: Character, look: Character["look"]): Character {
  const next = { ...c, look };
  if (!look) delete next.look;
  return next;
}

/** How many entries differ between the saved character and the draft (an addon change counts once). */
function countChanges(a: Character, b: Character): number {
  let n = 0;
  for (const m of METRICS) {
    if (m === "outfit") {
      for (const k of new Set([
        ...Object.keys(a.outfit),
        ...Object.keys(b.outfit),
      ]))
        if (a.outfit[k] !== b.outfit[k]) n++;
      continue;
    }
    const x = new Set(a[m]);
    const y = new Set(b[m]);
    for (const k of x) if (!y.has(k)) n++;
    for (const k of y) if (!x.has(k)) n++;
    if (isCreatureMetric(m))
      for (const k of x)
        if (y.has(k) && stepOf(a, m, k) !== stepOf(b, m, k)) n++;
  }
  for (const f of ["title", "titleOff", "echo", "animus"] as const) {
    const x = new Set(a[f] ?? []);
    const y = new Set(b[f] ?? []);
    for (const k of x) if (!y.has(k)) n++;
    for (const k of y) if (!x.has(k)) n++;
  }
  return n;
}

/**
 * The character header sticks under the top bar; `stuck` says when it's pinned, for the line under
 * it. It never changes size, so pinning can't move the page.
 */
function useStickyHead() {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const top = document.querySelector<HTMLElement>(".topbar")?.offsetHeight ?? 0;
    const io = new IntersectionObserver(
      ([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < top),
      { rootMargin: `-${top}px 0px 0px 0px` },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, []);
  return { sentinelRef, stuck };
}
