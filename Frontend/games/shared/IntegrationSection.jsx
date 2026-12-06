import { Section } from '@design'

/** One block of the integration panel; blocks are separated by a subtle line. */
export function IntegrationSection({ title, actions, children }) {
  return (
    <Section title={title} actions={actions} className="border-t border-line-subtle px-4 py-4 first:border-t-0">
      {children}
    </Section>
  )
}
