import { useSearchParams } from "react-router-dom";
import { EntryDetailsProvider } from "../components/EntryDetails";
import { CategoryPanel } from "../components/CategoryPanel";
import {
  PART_METRIC,
  parsePart,
  partSize,
  PartTabs,
} from "../components/PartTabs";
import { TitlesPanel } from "../components/TitlesPanel";
import { TierBadge } from "../components/ui";
import { useCatalogState } from "../data/CatalogProvider";
import { useCharacters } from "../data/characters";
import { PARTS } from "../lib/completion";
import { TIER_MAX_PCT } from "../lib/rarity";
import { PageSkeleton } from "./Character";
import { fmt, fmtDate, tr, useT } from '../i18n'

export function ExplorePage() {
  const { catalog } = useCatalogState();
  const characters = useCharacters();
  const [params, setParams] = useSearchParams();
  const part = parsePart(params.get("cat"), "achievements");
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
              <select
                className="select"
                value={charId}
                onChange={(e) => set("char", e.target.value)}
              >
                <option value="">{t("explore.nobody")}</option>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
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
          selected={part}
          onSelect={(k) => set("cat", k)}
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
          ) : (
            <TitlesPanel
              key={`${part}:${charId}`}
              catalog={catalog}
              kind={part === "titles" ? "titles" : "animus"}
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
                mythic: <TierBadge tier="mythic" />,
                legendary: <TierBadge tier="legendary" />,
                epic: <TierBadge tier="epic" />,
                rare: <TierBadge tier="rare" />,
                uncommon: <TierBadge tier="uncommon" />,
                common: <TierBadge tier="common" />,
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
