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
import { completionOf, PART_LABEL, type PartKey } from "../lib/completion";
import { partSources } from "../lib/partSources";
import { useCountResets, useScoreParts } from "../data/prefs";
import { Avatar, characterMeta, Showcase } from "./CharacterBits";
import { CategoryPanel } from "./CategoryPanel";
import { CompletionCard, SourceBanner } from "./Completion";
import { IconCheck, IconEdit, IconPlus, IconTrophy } from "./icons";
import { AchievementImportDialog, AddItemsDialog } from "./ImportDialogs";
import { PART_METRIC, parsePart } from "./PartTabs";
import { BoostedToday, Planner } from "./Planner";
import { TitlesPanel } from "./TitlesPanel";
import { Segmented, useToast } from "./ui";
import { WorldNow } from "../observer/WorldNow";
import { t, tr, useLang } from '../i18n'

/** Inside a category: what's left, ranked (the default), or the whole list to tick. */
type ListMode = "todo" | "all";

/**
 * Everything about one character. Editable for your own characters; read-only for shared ones.
 * `onChange` receives the full next record; the caller persists it.
 */
export function CharacterView({
  catalog,
  character: saved,
  editable,
  onChange,
  headerActions,
  banner,
}: {
  catalog: Catalog;
  character: Character;
  editable: boolean;
  onChange?: (next: Character) => void;
  headerActions?: ReactNode;
  banner?: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const [parts, togglePart, resetParts] = useScoreParts();
  const [resets] = useCountResets();
  const lang = useLang();
  const part = parsePart(params.get("tab"), parts[0] ?? "charm");
  const list: ListMode = params.get("list") === "all" ? "all" : "todo";
  const echoList = params.get("sub") === "echo";
  const tabsRef = useRef<HTMLDivElement>(null);
  const go = (next: PartKey, mode?: ListMode, scroll = false) => {
    const p = new URLSearchParams(params);
    p.set("tab", next);
    if (mode) p.set("list", mode);
    setParams(p, { replace: true });
    if (scroll)
      requestAnimationFrame(() =>
        tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
  };
  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };
  const metric = PART_METRIC[part];
  const toast = useToast();
  const [dialog, setDialog] = useState<"achievements" | "add" | null>(null);
  // Edits go to a draft that only reaches the saved character on Apply.
  const [draft, setDraft] = useState<Character | null>(null);
  const editing = draft != null;
  const character = draft ?? saved;
  const changes = useMemo(
    () => (draft ? countChanges(saved, draft) : 0),
    [saved, draft],
  );

  useEffect(() => setDraft(null), [saved.id]);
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
    go("achievements", "all", true);
    startEditing();
    setDialog("achievements");
  };
  /** Open a category's full list in edit mode. */
  const openList = (k: PartKey) => {
    go(k, "all", true);
    startEditing();
  };
  const sources = useMemo(
    () =>
      editable && !editing
        ? partSources(catalog, character, completion, {
            paste: () => openImport(),
            open: openList,
          })
        : undefined,
    // The callbacks only read the URL params at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editable, editing, catalog, character, completion, params, lang],
  );
  function apply() {
    if (draft && changes && onChange) {
      // The profile may have been refreshed from tibia.com while editing; keep the newer one.
      onChange({ ...draft, profile: saved.profile, level: saved.level });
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

  function toggleList(
    field: "title" | "echo" | "animus",
    key: string,
    on: boolean,
  ) {
    commit({
      ...character,
      [field]: toggleKey(character[field] ?? [], key, on),
    });
  }

  function addTitles(keys: string[]) {
    const next = [...new Set([...(character.title ?? []), ...keys])];
    const added = next.length - (character.title?.length ?? 0);
    commit(
      { ...character, title: next },
      t("view.addedTitles", { n: added }),
    );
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
        <header className="char-head">
          <Avatar catalog={catalog} character={character} large />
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
                <>
                  <button type="button" className="btn btn-primary" onClick={openImport}>
                    <IconTrophy /> {t("view.import")}
                  </button>
                  <button type="button" className="btn" onClick={startEditing}>
                    <IconEdit /> {t("view.edit")}
                  </button>
                </>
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
          onPart={(k) => go(k)}
          onToggle={togglePart}
          onReset={resetParts}
          sources={sources}
          selected={part}
        />

        <section
          ref={tabsRef}
          className="part-section"
          role="tabpanel"
          aria-label={PART_LABEL[part]}
        >
          {sources && <SourceBanner source={sources[part]} />}

          {(part === "charm" || part === "boss") && (
            <div className="part-boosted">
              <BoostedToday
                catalog={catalog}
                character={character}
                only={part === "charm" ? "creature" : "boss"}
              />
            </div>
          )}

          <div className="row between wrap gap-8 part-mode">
            <Segmented
              label={t("filter.show")}
              value={list}
              onChange={(m) => setParam("list", m === "all" ? "all" : null)}
              options={[
                { value: "todo", label: t("view.todo") },
                {
                  value: "all",
                  label: t("view.allOf", { what: PART_LABEL[part].toLowerCase() }),
                },
              ]}
            />
            {list === "all" && part === "charm" && (
              <Segmented
                label={t("planner.list")}
                value={echoList ? "echo" : "bestiary"}
                onChange={(v) => setParam("sub", v === "echo" ? "echo" : null)}
                options={[
                  { value: "bestiary", label: t("view.creatures") },
                  {
                    value: "echo",
                    label: `${t("section.echo")} · ${character.echo?.length ?? 0}`,
                  },
                ]}
              />
            )}
          </div>

          {list === "todo" ? (
            <Planner
              key={part}
              catalog={catalog}
              character={character}
              completion={completion}
              part={part}
              editable={editable}
              onAddTitles={editable ? addTitles : undefined}
            />
          ) : part === "titles" ||
            part === "animus" ||
            (part === "charm" && echoList) ? (
            <TitlesPanel
              key={part}
              catalog={catalog}
              kind={part === "charm" ? "echo" : part}
              character={character}
              editable={editing}
              onToggle={(key, on) =>
                toggleList(
                  part === "titles"
                    ? "title"
                    : part === "animus"
                      ? "animus"
                      : "echo",
                  key,
                  on,
                )
              }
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
                actions={tabActions}
              />
            )
          )}
        </section>

        {editing && (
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
            <button
              type="button"
              className="btn btn-ghost edit-bar-import"
              onClick={() => setDialog("achievements")}
            >
              <IconTrophy /> <span>{t("view.import")}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setDraft(null)}
            >
              {t("common.cancel")}
            </button>
            <button type="button" className="btn btn-primary" onClick={apply}>
              <IconCheck /> {t("view.apply")}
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
                  go("achievements", "all");
                  setDialog("achievements");
                }}
              />
            )}
          </>
        )}
      </div>
    </EntryDetailsProvider>
  );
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
  for (const f of ["title", "echo", "animus"] as const) {
    const x = new Set(a[f] ?? []);
    const y = new Set(b[f] ?? []);
    for (const k of x) if (!y.has(k)) n++;
    for (const k of y) if (!x.has(k)) n++;
  }
  return n;
}
