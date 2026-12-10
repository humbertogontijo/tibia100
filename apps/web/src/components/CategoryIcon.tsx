/**
 * A category's icon, taken from the Tibia client (see `scripts/cip-rcc-keep.txt`): the character
 * panel's for achievements, outfits and titles, the Bestiary tracker's, the Nemesis boss skull for
 * the Bosstiary, the "!" flag the client shows over quest NPCs, and the horse off the hunting-task
 * shop's mount banner (cut out by `scripts/cip-rcc.py`). Its tooltip (and accessible name) is the
 * category's name.
 */
import { METRIC_LABEL, type Metric } from '../data/catalog'
import { assetUrl } from '../lib/paths'
import { useT } from '../i18n'

export type IconCategory = Metric | 'title'

const SRC: Record<IconCategory, string> = {
  achievement: 'images/icon-character-achievement.png',
  bestiary: 'images/skin/classic/icon-bestiarytracker-widget.png',
  bosstiary: 'images/icon-bosstiary-nemesis.png',
  quest: 'images/derived/icon-quest.png',
  outfit: 'images/icon-character-outfitsmounts.png',
  mount: 'images/derived/icon-mount.png',
  title: 'images/icon-character-titles.png',
}

export function CategoryIcon({ category }: { category: IconCategory }) {
  const t = useT()
  const name = category === 'title' ? t('part.titles') : METRIC_LABEL[category]
  return <img className="category-icon" src={assetUrl(SRC[category])} alt={name} title={name} draggable={false} />
}
