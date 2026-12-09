import { useSearchParams } from "react-router-dom";
import { EntryDetailsProvider } from "../components/EntryDetails";
import { CategoryPanel } from "../components/CategoryPanel";
import { CharacterSelect } from "../components/CharacterSelect";
import { CreatureExtraPanel } from "../components/CreatureExtraPanel";
import {
  PART_METRIC,
  partSize,
  PartTabs,
} from "../components/PartTabs";
import { TitlesPanel } from "../components/TitlesPanel";
import { TierKey } from "../components/ui";
import { useCatalogState } from "../data/CatalogProvider";
import { useCharacters } from "../data/characters";
import { useStoredChoice } from "../data/prefs";
import { PARTS, type PartKey } from "../lib/completion";
import { TIER_MAX_PCT } from "../lib/rarity";
import { PageSkeleton } from "./Character";
import { fmt, fmtDate, tr, useT } from '../i18n'

export function ExplorePage() {
  const { catalog } = useCatalogState();
  const characters = useCharacters();
  const [params, setParams] = useSearchParams();
  const [lastTab, setLastTab] = useStoredChoice<PartKey>("tibia100.explore.tab", PARTS, "achievements");
  const rawCat = params.get("cat");
  const part: PartKey = rawCat && (PARTS as string[]).includes(rawCat) ? (rawCat as PartKey) : lastTab;
  const metric = PART_METRIC[part];
  const charId = params.get("char") ?? "";
  const character = characters.find((c) => c.id === charId);
  const t = useT();

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  if (!catalog) return <PageSkeleton />;

  const day = (d: string | null) =>
    d
      ? fmtDate(`${d}T12:00:00Z`, {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : "?";

  return (
    <EntryDetailsProvider catalog={catalog} character={character}>
      <div>
        <div className="page-head">
          <div>
            <h1>{t("explore.title")}</h1>
            <p>
              {t("explore.sub", {
                from: day(catalog.window.from),
                to: day(catalog.window.to),
              })}
            </p>
          </div>
          {characters.length > 0 && (
            <label className="field" style={{ minWidth: 220 }}>
              <span className="field-label">{t("explore.highlight")}</span>
              <CharacterSelect
                characters={characters}
                value={charId}
                onChange={(id) => set("char", id)}
              />
            </label>
          )}
        </div>

        <p className="meta-line">
          <span>
            {tr("explore.sold", { n: <b>{fmt(catalog.characters)}</b> })}
          </span>
          <span>
            {tr("explore.worlds", { n: <b>{catalog.worlds.length}</b> })}
          </span>
          <span>
            {tr("explore.tracked", {
              n: (
                <b>
                  {fmt(PARTS.reduce((n, k) => n + partSize(catalog, k), 0))}
                </b>
              ),
            })}
          </span>
          <span>
            {t("explore.updated", { date: day(catalog.generatedAt.slice(0, 10)) })}
          </span>
        </p>

        <PartTabs
          catalog={catalog}
          tabs={PARTS}
          selected={part}
          onSelect={(k) => {
            setLastTab(k);
            set("cat", k);
          }}
        />

        <div style={{ marginTop: 16 }}>
          {metric ? (
            <CategoryPanel
              key={`${metric}:${charId}`}
              catalog={catalog}
              metric={metric}
              character={character}
              explore
            />
          ) : part === "echo" || part === "animus" ? (
            <CreatureExtraPanel
              key={`${part}:${charId}`}
              catalog={catalog}
              kind={part}
              character={character}
            />
          ) : (
            <TitlesPanel
              key={`${part}:${charId}`}
              catalog={catalog}
              character={character}
            />
          )}
        </div>

        <details className="method">
          <summary>{t("explore.how")}</summary>
          <ul>
            <li>{t("explore.m1")}</li>
            <li>
              {tr("explore.m2", {
                mythic: <TierKey tier="mythic" />,
                legendary: <TierKey tier="legendary" />,
                epic: <TierKey tier="epic" />,
                rare: <TierKey tier="rare" />,
                uncommon: <TierKey tier="uncommon" />,
                common: <TierKey tier="common" />,
                pLegendary: `${fmt(TIER_MAX_PCT.legendary)}%`,
                pEpic: `${fmt(TIER_MAX_PCT.epic)}%`,
                pRare: `${fmt(TIER_MAX_PCT.rare)}%`,
                pUncommon: `${fmt(TIER_MAX_PCT.uncommon)}%`,
              })}
            </li>
            <li>{t("explore.m3")}</li>
            <li>{t("explore.m4")}</li>
            <li>{t("explore.m5")}</li>
            <li>{t("explore.m6")}</li>
            <li>{t("explore.m7")}</li>
          </ul>
        </details>
      </div>
    </EntryDetailsProvider>
  );
}
