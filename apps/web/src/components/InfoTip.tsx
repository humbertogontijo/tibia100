/**
 * An "i" button that opens a short explanation beside it, so panels can keep their text to labels
 * and put the why and how one click away.
 */
import type { ReactNode } from 'react'
import { IconInfo } from './icons'
import { Popover } from './Popover'
import { useT } from '../i18n'

export function InfoTip({ children, label }: { children: ReactNode; /** What it explains, for screen readers. */ label?: string }) {
  const t = useT()
  return (
    <Popover className="info-tip" buttonClass="info-tip-btn" role="note" label={label ?? t('common.moreInfo')} button={<IconInfo />}>
      {children}
    </Popover>
  )
}
