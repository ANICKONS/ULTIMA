// Раздел «Проекты» хаба игры: открыть мод (или подготовить инструменты) и недавние проекты.
import { Clock, Ghost, PackageOpen, Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import type { GameId } from '@shared/games';
import { useGame } from '../../app/games';
import { openEditor } from '../../app/navigation';
import { ICON, ICON_SM } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { EmptyState, PillDivider } from '../../design/primitives/Controls';
import { Spinner } from '../../design/primitives/Spinner';
import { useT } from '../../locales/i18n';
import { pathForFile } from '../../platform/ipc';
import { requestIntegrationPanel } from '../integration/IntegrationButton';
import { useIntegration } from '../integration/integration-store';
import { DropZone } from './DropZone';
import { ProjectCard } from './ProjectCard';
import { useProjectActions } from './project-actions';
import { NewProjectWindow, OpeningWindow } from './OpenFlow';
import { closeArchiveChoice, useArchiveChoice } from './project-ops';
import { useProjects } from './projects-store';
import { SetupCard } from './SetupCard';
import { lessonAnchor } from '../lessons/anchors';

export function ProjectsSection({ gameId }: { gameId: GameId }) {
  const t = useT();
  const { descriptor } = useGame(gameId);
  const integration = useIntegration(gameId);
  const projects = useProjects(gameId);
  const actions = useProjectActions(gameId);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());

  const items = projects.items ?? [];
  const visible =
    deferredQuery === ''
      ? items
      : items.filter((item) =>
          `${item.name} ${item.sourceName}`.toLowerCase().includes(deferredQuery),
        );

  const blocked = integration.status !== null && !integration.status.canOpen;

  const openFile = async (file: File | null) => {
    if (blocked) {
      requestIntegrationPanel();
      return;
    }
    if (file === null) {
      await actions.open();
      return;
    }
    await actions.open({ path: await pathForFile(file) });
  };

  // Без инструментов проект не открыть: панель интеграции раскрывается с тряской кнопки.
  const openProject = (projectId: string) => {
    if (blocked) requestIntegrationPanel();
    else openEditor(gameId, projectId);
  };

  return (
    <div className="space-y-12 pt-3">
      {/* Урок показывает на саму зону открытия (или карточку подготовки), а не на всю ширину. */}
      {integration.status === null ? (
        <div className="grid h-24 place-items-center">
          <Spinner size={20} className="text-fg-3" />
        </div>
      ) : blocked ? (
        <div {...lessonAnchor('game.open')}>
          <SetupCard descriptor={descriptor} status={integration.status} entry={integration} />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-[300px]" {...lessonAnchor('game.open')}>
          <DropZone
            extensions={descriptor.sourceExtensions}
            onOpen={(file) => void openFile(file)}
          />
        </div>
      )}

      {/* «Недавние проекты» видны всегда: пустое место подписано, а не просто пусто. Урок
          обводит заголовок и первый ряд карточек (или «пусто»), а не весь длинный список. */}
      <section>
        <div {...lessonAnchor('game.projects')}>
          <PillDivider
            icon={<Clock {...ICON_SM} />}
            count={items.length > 0 ? items.length : undefined}
          >
            {t.projects.recent}
          </PillDivider>
        </div>
        {projects.items !== null && items.length === 0 && (
          <div {...lessonAnchor('game.projects')}>
            <EmptyState
              quiet
              icon={<Ghost size={26} strokeWidth={1.5} />}
              title={t.projects.emptyTitle}
              text={t.projects.emptyText}
              className="pt-16"
            />
          </div>
        )}
        {items.length > 6 && (
          <label className="mat-field mx-auto mt-5 flex h-10 w-full max-w-sm items-center gap-2.5 px-3.5">
            <Search {...ICON_SM} className="flex-none text-fg-3" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.projects.search}
              className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-fg-4"
            />
          </label>
        )}
        {items.length > 0 &&
          (visible.length === 0 ? (
            <EmptyState icon={<Search size={22} />} title={t.projects.notFound} />
          ) : (
            <ul className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-4 glass:gap-5">
              {visible.map((project, index) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  index={index}
                  onOpen={() => openProject(project.id)}
                  onPack={() => void actions.pack(project.id)}
                  {...(descriptor.features.install && project.sample !== true
                    ? { onInstall: () => void actions.install(project.id) }
                    : {})}
                  onRemove={() => void actions.remove(project)}
                />
              ))}
            </ul>
          ))}
      </section>

      <ArchiveChoice gameId={gameId} onPick={(path, entry) => void actions.open({ path, entry })} />
      <OpeningWindow gameId={gameId} />
      <NewProjectWindow gameId={gameId} />
    </div>
  );
}

/** Выбор мода, если в архиве их несколько (в 1.x молча брался первый). */
function ArchiveChoice(props: { gameId: GameId; onPick: (path: string, entry: string) => void }) {
  const t = useT();
  const choice = useArchiveChoice();
  const open = choice !== null && choice.gameId === props.gameId;
  return (
    <FloatingWindow
      open={open}
      onClose={closeArchiveChoice}
      size="sm"
      icon={<PackageOpen size={20} strokeWidth={1.6} />}
      title={t.projects.archiveTitle}
      subtitle={t.projects.archiveText}
    >
      <div className="space-y-1.5">
        {choice?.entries.map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => {
              closeArchiveChoice();
              props.onPick(choice.path, entry);
            }}
            className="mat-raised flex w-full items-center gap-3 rounded-plate px-3.5 py-2.5 text-left transition-colors duration-150 hover:border-line-hover hover:bg-white/6"
          >
            <PackageOpen {...ICON} className="flex-none text-fg-3" />
            <span className="min-w-0 flex-1 truncate font-mono text-label text-fg">{entry}</span>
          </button>
        ))}
      </div>
    </FloatingWindow>
  );
}
