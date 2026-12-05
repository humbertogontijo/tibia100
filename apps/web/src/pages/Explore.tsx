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

export function ExplorePage() {
  const { catalog } = useCatalogState();
  const characters = useCharacters();
  const [params, setParams] = useSearchParams();
  const part = parsePart(params.get("cat"), "achievements");
  const metric = PART_METRIC[part];
  const charId = params.get("char") ?? "";
  const character = characters.find((c) => c.id === charId);

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  if (!catalog) return <PageSkeleton />;

  const fmt = (d: string | null) =>
    d
      ? new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, {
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
            <h1>Explore rarity</h1>
            <p>
              How many characters have each thing in the eight categories of the
              score (creatures, bosses, achievements, titles, quest lines,
              outfits, mounts and Animus Masteries), based on every character
              sold on the Char Bazaar from {fmt(catalog.window.from)} to{" "}
              {fmt(catalog.window.to)}.
            </p>
          </div>
          {characters.length > 0 && (
            <label className="field" style={{ minWidth: 220 }}>
              <span className="field-label">Highlight a character</span>
              <select
                className="select"
                value={charId}
                onChange={(e) => set("char", e.target.value)}
              >
                <option value="">Nobody</option>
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
            <b>{catalog.characters.toLocaleString()}</b> characters sold
          </span>
          <span>
            <b>{catalog.worlds.length}</b> worlds
          </span>
          <span>
            <b>
              {PARTS.reduce(
                (n, k) => n + partSize(catalog, k),
                0,
              ).toLocaleString()}
            </b>{" "}
            things tracked
          </span>
          <span>Updated {fmt(catalog.generatedAt.slice(0, 10))}</span>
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
          <summary>How rarity is calculated</summary>
          <ul>
            <li>
              Each finished Char Bazaar auction counts once. A percentage is the
              share of those characters that had the entry when they were sold.
            </li>
            <li>
              Tiers: <TierBadge tier="mythic" /> nobody in the sample has it
              (yet) · <TierBadge tier="legendary" /> under{" "}
              {TIER_MAX_PCT.legendary}% · <TierBadge tier="epic" /> under{" "}
              {TIER_MAX_PCT.epic}% · <TierBadge tier="rare" /> under{" "}
              {TIER_MAX_PCT.rare}% · <TierBadge tier="uncommon" /> under{" "}
              {TIER_MAX_PCT.uncommon}% · <TierBadge tier="common" /> the rest.
            </li>
            <li>
              Bestiary and bosstiary count a creature once it's complete: a
              completed bestiary entry, or a boss at Mastery. Those come from
              the auctions that recorded each creature's progress (the newer
              ones; older auctions are being read again), so these two
              categories use a smaller sample for now. Each creature's details
              show how many characters reached each step.
            </li>
            <li>
              Some auctions were captured without bestiary, outfit or mount
              data. Those are left out of that category's percentages instead of
              being counted as “has none”.
            </li>
            <li>
              Outfits are ranked by having them complete: with both addons (or
              the one addon Yalaharian allows; outfits without addons by the
              outfit itself). Store outfits and mounts aren't tracked: anyone
              can buy them.
            </li>
            <li>
              Titles and Animus Masteries come from the auctions that list them
              (the newer ones), so they use a smaller sample. Echo Wardens
              aren't shown on auctions, so they have no rarity.
            </li>
            <li>
              Bazaar characters skew towards higher levels, so “rare” means rare
              among characters people pay for.
            </li>
          </ul>
        </details>
      </div>
    </EntryDetailsProvider>
  );
}
