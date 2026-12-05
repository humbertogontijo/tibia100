import { Link } from 'react-router-dom'
import {
  BESTIARY_DIFFICULTIES,
  BESTIARY_KILLS,
  BOSS_CLASSES,
  BOSS_KILLS,
  BOSS_STEP_POINTS,
  CHARM_POINTS,
  ECHO_WARDEN_POINTS,
} from '@tibia100/shared/completion'
import { useCatalogState } from '../data/CatalogProvider'
import { useCountResets } from '../data/prefs'
import { maxParts, PART_LABEL, PART_RULE, PART_UNIT, PARTS } from '../lib/completion'

export function AboutPage() {
  const { catalog } = useCatalogState()
  const [resets] = useCountResets()
  const max = catalog ? maxParts(catalog, resets) : null
  const rare = catalog?.bestiary.filter((b) => b.rare).length ?? 0

  return (
    <article className="prose">
      <span className="eyebrow">How it works</span>
      <h1 style={{ marginTop: 8 }}>How the score works</h1>
      <p style={{ marginTop: 12 }}>
        tibia100 looks at eight categories and asks, for each one, how much of it you have. Your score is the average:
      </p>
      <p>
        <code>score = average of (what you have ÷ everything there is) over the categories you count</code>
      </p>
      <p>
        Every category counts in its own unit: charm points, boss points and achievement points where the game has
        them, and plain counts everywhere else (titles, quest lines, outfits and addons, mounts, Animus Masteries).
        Nothing is converted or weighted, so each category is an equal share of your score. Half your bestiary and
        half your mounts move the score by the same amount.
      </p>
      <p>
        Don't care about a category? Untick it on your character page. The score, the "ahead of N%" comparison and the
        planner then leave it out, and each remaining category becomes a bigger share.
      </p>
      <p>
        Some quests make you pick a side: Efreet or Marid in the Djinn War, Nightmare Knights or Brotherhood of Bones in
        the Dreamer's Challenge, and so on. Each side has its own achievements, so by default only one side counts
        towards the maximum. The NPC Oblivis can reset those quests (100kk, cheaper with each reset) so you can take the
        other sides; tick "Count quest resets" in the achievements planner to count them too.
      </p>
      <p>
        GuildStats' "Tibia Completed" is a different formula: a sum of points where an achievement point counts ten and
        a title a hundred, and only the first four categories are in it. Your character page shows that number too, so
        you can match it against theirs.
      </p>

      {max && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Counted as</th>
                <th className="num">In the game</th>
              </tr>
            </thead>
            <tbody>
              {PARTS.map((k) => (
                <tr key={k}>
                  <td>{PART_LABEL[k]}</td>
                  <td className="muted small">{PART_RULE[k]}</td>
                  <td className="num">
                    {max[k].toLocaleString()} <span className="muted small">{PART_UNIT[k]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p>
        These maxima are added up from the current game catalog ({catalog?.bestiary.length ?? '…'} creatures,{' '}
        {catalog?.bosstiary.length ?? '…'} bosses, {catalog?.achievement.length ?? '…'} achievements,{' '}
        {catalog?.title.length ?? '…'} titles, {catalog?.quest.length ?? '…'} quest lines, {catalog?.outfit.length ?? '…'}{' '}
        outfits and {catalog?.mount.length ?? '…'} mounts from TibiaWiki), so they follow new updates.
      </p>

      <h2>Bestiary: charm points</h2>
      <p>
        Finishing a creature's bestiary entry gives charm points by difficulty. The {rare} "very rare" creatures give
        double and only need 5 kills. Defeating a creature's first Echo Warden adds a one-time bonus.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Difficulty</th>
              <th className="num">Kills to finish</th>
              <th className="num">Charm points</th>
              <th className="num">Very rare</th>
              <th className="num">Echo Warden</th>
            </tr>
          </thead>
          <tbody>
            {BESTIARY_DIFFICULTIES.map((d) => (
              <tr key={d}>
                <td>{d}</td>
                <td className="num">{BESTIARY_KILLS[d][2].toLocaleString()}</td>
                <td className="num">{CHARM_POINTS[d]}</td>
                <td className="num">{CHARM_POINTS[d] * 2}</td>
                <td className="num">+{ECHO_WARDEN_POINTS[d]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Bosstiary: boss points</h2>
      <p>Boss points come at each bosstiary step. Today's boosted boss counts each kill three times.</p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Class</th>
              <th className="num">Kills (Prowess / Expertise / Mastery)</th>
              <th className="num">Points per step</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {BOSS_CLASSES.map((c) => {
              const p = BOSS_STEP_POINTS[c]
              return (
                <tr key={c}>
                  <td>{c}</td>
                  <td className="num">{BOSS_KILLS[c].join(' / ')}</td>
                  <td className="num">
                    {p[1]} + {p[2] - p[1]} + {p[3] - p[2]}
                  </td>
                  <td className="num">{p[3]}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <h2>Achievements and titles</h2>
      <p>
        Tibia.com gives the achievement points and the number of titles, so those fill in on their own. It doesn't say which titles, so you tick them. Where
        your own data proves a title (every Demon entry finished, 30 mounts, 20 outfits, all Animus Masteries, the full
        Golden Outfit, Mastery on Morshabaal, level 300…), the planner suggests it.
      </p>

      <h2>Rarity</h2>
      <p>
        "N% of characters" counts finished Char Bazaar auctions that have the thing. Auctions list titles and Animus
        Masteries, so those have rarity too. They don't list Echo Wardens, and nothing else public does, so Echo
        Wardens have none.
      </p>

      <h2>How the plan is ranked</h2>
      <ul>
        <li>
          <b>Bestiary and bosses</b> are ranked by points per hour, using rough kill speeds for each difficulty and boss
          class. It's a starting order, not a promise: your vocation, level and team change it a lot.
        </li>
        <li>
          <b>Hunting areas</b> group unfinished creatures by the first place TibiaWiki lists for them, so one trip can
          count toward several entries.
        </li>
        <li>
          <b>Achievements</b> that many characters sold on the Char Bazaar have come first, because common usually means
          easy.
        </li>
      </ul>

      <h2>Where the data comes from</h2>
      <ul>
        <li>Creatures, bosses, achievements and titles: TibiaWiki (tibia.fandom.com and tibiawiki.dev).</li>
        <li>Character lookups and today's boosted creature and boss: TibiaData.</li>
        <li>
          Comparisons ("ahead of N% of characters"): {catalog ? catalog.characters.toLocaleString() : 'tens of thousands of'}{' '}
          finished Char Bazaar auctions. Only auctions that list bestiary and bosstiary steps count
          {catalog?.scoreSample ? ` (${catalog.scoreSample.length.toLocaleString()} of them)` : ''}, compared over the
          same categories you count. Echo Wardens are left out on both sides.
        </li>
      </ul>
      <p>
        tibia100 is a fan site. It is not affiliated with CipSoft, and Tibia is a trademark of CipSoft GmbH. Your
        characters stay in this browser: there are no accounts and nothing is uploaded.
      </p>
      <p style={{ marginTop: 24 }}>
        <Link to="/" className="btn btn-primary">
          Find your character
        </Link>
      </p>
    </article>
  )
}
