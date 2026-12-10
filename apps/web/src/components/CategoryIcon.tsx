/**
 * A category's icon, taken from the Tibia client (see `scripts/cip-rcc-keep.txt`): the character
 * panel's for achievements and titles, the Bestiary tracker's, the Nemesis boss skull for the
 * Bosstiary, the "!" flag the client shows over quest NPCs, the hat and the horse off the
 * hunting-task shop's outfit and mount banners, and, off the Cyclopedia's bestiary corner marks, the
 * soul core for Animus Masteries and the charm star for Echo Wardens (these four cut out by
 * `scripts/cip-rcc.py`). Its
 * tooltip (and accessible name) is the category's name, or `label` when the icon says more (a
 * creature's progress in it).
 */
import { METRIC_LABEL, type Metric } from '../data/catalog'
import { assetUrl } from '../lib/paths'
import { useT } from '../i18n'

export type IconCategory = Metric | 'title' | 'animus' | 'echo'

const PART_NAME = { title: 'part.titles', animus: 'part.animus', echo: 'part.echo' } as const

const SRC: Record<IconCategory, string> = {
  achievement: 'images/icon-character-achievement.png',
  bestiary: 'images/skin/classic/icon-bestiarytracker-widget.png',
  bosstiary: 'images/icon-bosstiary-nemesis.png',
  quest: 'images/derived/icon-quest.png',
  outfit: 'images/derived/icon-outfit.png',
  mount: 'images/derived/icon-mount.png',
  title: 'images/icon-character-titles.png',
  animus: 'images/derived/icon-animus.png',
  echo: 'images/derived/icon-echo.png',
}

export function CategoryIcon({ category, label }: { category: IconCategory; label?: string }) {
  const t = useT()
  const name = label ?? (category in PART_NAME ? t(PART_NAME[category as keyof typeof PART_NAME]) : METRIC_LABEL[category as Metric])
  return <img className="category-icon" src={assetUrl(SRC[category])} alt={name} title={name} draggable={false} />
}
