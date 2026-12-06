import { FolderOpen } from 'lucide-react'
import { Button, Page, PageBody, Tooltip } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { listProjects } from '@platform/api/projects.js'
import { useResource } from '@shared/useResource.js'
import { DropArea } from './DropArea.jsx'
import { ProjectsHero } from './ProjectsHero.jsx'
import { RecentProjects } from './RecentProjects.jsx'
import { useNotPorted } from './useNotPorted.js'

/**
 * Workspace of the selected game: open or drop a mod, recent projects.
 * @param {{ gameId: string, gameName: string, fileTypes: string[], backdrop: string }} props
 */
export function ProjectsPage({ gameId, gameName, fileTypes, backdrop }) {
  const { t, format } = useLocale()
  const notPorted = useNotPorted()
  const projects = useResource(`projects:${gameId}`, () => listProjects(gameId))
  const types = fileTypes.join(', ')

  return (
    <Page>
      <ProjectsHero
        backdrop={backdrop}
        title={t.projects.title}
        subtitle={format(t.projects.subtitle, { game: gameName })}
        action={
          <Tooltip content={format(t.projects.openHint, { types })} placement="bottom">
            <Button variant="primary" icon={FolderOpen} onClick={notPorted}>
              {t.projects.open}
            </Button>
          </Tooltip>
        }
      />
      <PageBody className="flex flex-col gap-8 pt-2">
        <DropArea fileTypes={fileTypes} onOpen={notPorted} />
        <RecentProjects resource={projects} fileTypes={types} onOpenMod={notPorted} onAction={notPorted} />
      </PageBody>
    </Page>
  )
}
