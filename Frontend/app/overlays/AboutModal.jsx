import { ArrowUpRight } from 'lucide-react'
import logo from '@assets/brand/logo.webp'
import { Badge, Button, Modal } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { openExternal } from '@platform/api/app.js'
import { errorCode } from '@platform/errors.js'
import { useAppInfo } from '@platform/useAppInfo.js'
import { useNotify } from '@shared/notifications/NotificationsContext.js'
import { useNow } from '@shared/useNow.js'

const LINKS = [
  { id: 'github', url: 'https://github.com/ANICKONS/ULTIMA' },
  { id: 'discord', url: 'https://discord.gg/SeP8GH55mJ' },
  { id: 'boosty', url: 'https://boosty.to/anickon' },
]

/** @param {{ open: boolean, onClose: () => void }} props */
export function AboutModal({ open, onClose }) {
  const { t, format } = useLocale()
  const notify = useNotify()
  const { version } = useAppInfo()
  const year = new Date(useNow()).getFullYear()

  const openLink = (url) =>
    openExternal(url).catch((error) => notify({ tone: 'danger', title: t.errors[errorCode(error)], description: url }))

  return (
    <Modal open={open} onClose={onClose} size="sm" title={t.about.title}>
      <div className="flex flex-col items-center pt-2 text-center">
        <img src={logo} alt="" className="h-16 w-16" />
        <p className="mt-3 text-heading tracking-wide text-fg">{t.app.name}</p>
        <Badge mono className="mt-2">{format(t.about.version, { version })}</Badge>
        <p className="mt-4 text-body text-fg-2">{t.about.tagline}</p>
        <div className="mt-6 grid w-full grid-cols-3 gap-2">
          {LINKS.map((link) => (
            <Button key={link.id} size="sm" iconRight={ArrowUpRight} onClick={() => openLink(link.url)}>
              {t.about[link.id]}
            </Button>
          ))}
        </div>
        <p className="mt-6 text-caption font-normal text-fg-4">{format(t.about.copyright, { year })}</p>
      </div>
    </Modal>
  )
}
