/**
 * Today's one Network button: what players share with each other about a world's day, in two tabs
 * so the direction is never in doubt.
 *
 * - Receive (`NetworkReceive.tsx`): who shared something today, to pick from (or, automatic, who
 *   Today already shows). Never the player's own key.
 * - Send (`NetworkSend.tsx`): a link to copy, and a post to the network by hand (unless sharing is
 *   automatic).
 */
import { useState } from 'react'
import { ReceiveTab } from './NetworkReceive'
import { SendTab } from './NetworkSend'
import { IconNetwork } from './icons'
import { Dialog } from './ui'
import { useT } from '../i18n'

type Tab = 'receive' | 'send'

export function NetworkButton({ world, className = 'btn btn-sm btn-ghost' }: { world: string; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!world) return null
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} title={t('nw.buttonTitle', { world })}>
        <IconNetwork /> {t('net.title')}
      </button>
      {open && <NetworkDialog world={world} onClose={() => setOpen(false)} />}
    </>
  )
}

function NetworkDialog({ world, onClose }: { world: string; onClose: () => void }) {
  const t = useT()
  const [tab, setTab] = useState<Tab>('receive')
  return (
    <Dialog open onClose={onClose} title={t('nw.title', { world })} wide={1120}>
      <div className="tabs" role="tablist" aria-label={t('nw.title', { world })}>
        <button type="button" role="tab" aria-selected={tab === 'receive'} onClick={() => setTab('receive')}>
          {t('nw.receive')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'send'} onClick={() => setTab('send')}>
          {t('nw.send')}
        </button>
      </div>
      {tab === 'receive' ? <ReceiveTab world={world} onClose={onClose} /> : <SendTab world={world} onDone={onClose} />}
    </Dialog>
  )
}
