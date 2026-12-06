import { RotateCw, TriangleAlert } from 'lucide-react'
import { Button, ICON_LG } from '@design'
import { useLocale } from '@locales/LocaleContext.js'

/** Full-window recovery screen for errors that escaped every inner boundary. */
export function AppErrorScreen({ error }) {
  const { t } = useLocale()
  const details = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  return (
    <div role="alert" className="grid h-full place-items-center bg-bg p-8">
      <div className="flex w-full max-w-md flex-col items-center text-center">
        <span className="grid h-11 w-11 place-items-center rounded-lg border border-danger/25 bg-danger/10 text-danger">
          <TriangleAlert {...ICON_LG} aria-hidden />
        </span>
        <h1 className="mt-4 text-heading text-fg">{t.errorScreen.title}</h1>
        <p className="mt-2 text-body text-fg-3">{t.errorScreen.description}</p>
        <Button variant="primary" icon={RotateCw} className="mt-6" onClick={() => window.location.reload()}>
          {t.errorScreen.reload}
        </Button>
        <details className="mt-6 w-full text-left">
          <summary className="cursor-pointer text-label text-fg-3 hover:text-fg-2">{t.errorScreen.details}</summary>
          <pre className="selectable mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-line bg-surface-1 p-3 font-mono text-caption font-normal text-fg-2">
            {details}
          </pre>
        </details>
      </div>
    </div>
  )
}
