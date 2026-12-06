import { Panel, Section } from '@design'

/** Titled group of setting rows. */
export function SettingsGroup({ title, children }) {
  return (
    <Section title={title} headingLevel="h2">
      <Panel className="divide-y divide-line-subtle">{children}</Panel>
    </Section>
  )
}

/**
 * Label + hint on the left, control on the right.
 * @param {{ id?: string, label: any, hint?: any, children: any }} props
 */
export function SettingRow({ id, label, hint, children }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-6 px-4 py-3">
      <div className="min-w-0">
        <p id={id} className="text-body text-fg">{label}</p>
        {hint && <p className="mt-0.5 text-label font-normal text-fg-3">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  )
}
