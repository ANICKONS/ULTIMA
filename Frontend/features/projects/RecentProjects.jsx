import { useMemo, useState } from 'react'
import { CloudOff, FolderOpen, RotateCw, SearchX } from 'lucide-react'
import { Badge, Button, EmptyState, SearchInput } from '@design'
import { useLocale } from '@locales/LocaleContext.js'
import { errorCode } from '@platform/errors.js'
import { ProjectCard } from './ProjectCard.jsx'

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3'

/** @param {import('@platform/api/projects.js').ProjectSummary[]} projects @param {string} query */
function filterProjects(projects, query) {
  const needle = query.trim().toLocaleLowerCase()
  const sorted = [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  if (!needle) return sorted
  return sorted.filter((project) =>
    `${project.name} ${project.sourceFile}`.toLocaleLowerCase().includes(needle),
  )
}

/**
 * "Recent projects": header with count and search, then the grid or the matching empty state.
 * @param {object} props
 * @param {ReturnType<typeof import('@shared/useResource.js').useResource>} props.resource
 * @param {string} props.fileTypes     already joined for display
 * @param {() => void} props.onOpenMod
 * @param {(action: string, project: object) => void} props.onAction
 */
export function RecentProjects({ resource, fileTypes, onOpenMod, onAction }) {
  const { t, format } = useLocale()
  const [query, setQuery] = useState('')
  const projects = resource.data
  const visible = useMemo(() => filterProjects(projects ?? [], query), [projects, query])
  const text = t.projects

  let body
  if (resource.error) {
    body = (
      <EmptyState
        framed
        icon={CloudOff}
        title={text.loadFailed.title}
        description={t.errors[errorCode(resource.error)]}
        actions={<Button size="sm" icon={RotateCw} onClick={resource.reload}>{text.loadFailed.retry}</Button>}
      />
    )
  } else if (!projects) {
    body = (
      <div className={GRID} aria-busy="true">
        {[0, 1, 2].map((index) => (
          <div key={index} className="h-[150px] animate-pulse rounded-lg border border-line-subtle bg-surface-1" />
        ))}
      </div>
    )
  } else if (projects.length === 0) {
    body = (
      <EmptyState
        framed
        icon={FolderOpen}
        title={text.empty.title}
        description={format(text.empty.description, { types: fileTypes })}
        actions={<Button variant="primary" icon={FolderOpen} onClick={onOpenMod}>{text.open}</Button>}
      />
    )
  } else if (visible.length === 0) {
    body = (
      <EmptyState
        framed
        icon={SearchX}
        title={text.noResults.title}
        description={format(text.noResults.description, { query: query.trim() })}
        actions={<Button size="sm" onClick={() => setQuery('')}>{text.noResults.reset}</Button>}
      />
    )
  } else {
    body = (
      <ul className={GRID}>
        {visible.map((project) => (
          <li key={project.id} className="min-w-0">
            <ProjectCard project={project} onAction={onAction} />
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="recent-projects-title">
      <header className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="recent-projects-title" className="text-title text-fg">{text.recent}</h2>
        {projects && projects.length > 0 && <Badge>{projects.length}</Badge>}
        <span className="flex-1" />
        {projects && projects.length > 0 && (
          <SearchInput value={query} onChange={setQuery} label={text.search} placeholder={text.search} className="w-64" />
        )}
      </header>
      {body}
    </section>
  )
}
