// Открытие нового мода (как в 1.x): окно загрузки поверх экрана, затем быстрая настройка
// проекта — язык, название, автор. Уже знакомый мод открывается сразу в редакторе.
import { FolderPlus, Globe, PackagePlus, Type, UserRound, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { GameId } from '@shared/games';
import { withLanguageSuffix } from '@shared/languages';
import type { ProjectDocument } from '@shared/projects';
import { openEditor } from '../../app/navigation';
import { updateSettings, useSettings } from '../../app/settings';
import { toastError } from '../../app/toasts';
import { ICON_SM } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { Button } from '../../design/primitives/Button';
import { Loader } from '../../design/primitives/Loader';
import { Spinner } from '../../design/primitives/Spinner';
import { useT } from '../../locales/i18n';
import { call } from '../../platform/ipc';
import { lessonAnchor, type LessonAnchor } from '../lessons/anchors';
import { LanguagePicker } from './LanguagePicker';
import {
  cancelOp,
  closeProjectSetup,
  deleteProject,
  useOpening,
  useProjectSetup,
  type OpProgress,
} from './project-ops';
import { refreshProjects } from './projects-store';

export function OpeningWindow({ gameId }: { gameId: GameId }) {
  const t = useT();
  const opening = useOpening(gameId);
  // Окно уходит с анимацией: до конца показываем последний этап, а не пустую строку.
  const [last, setLast] = useState<OpProgress | undefined>(opening);
  if (opening !== undefined && opening !== last) setLast(opening);
  const phase = last?.phase ?? null;
  return (
    <FloatingWindow
      open={opening !== undefined}
      onClose={() => undefined}
      dismissible={false}
      bare
      size="sm"
      title={t.projects.loadingTitle}
      bodyClassName="px-6 pt-7 pb-5"
    >
      <Loader
        title={t.projects.loadingTitle}
        text={phase === null ? t.projects.loadingText : `${t.projects.phases[phase] ?? phase}…`}
      >
        <Button
          size="sm"
          variant="ghost"
          className="mt-5"
          icon={<X {...ICON_SM} />}
          disabled={opening === undefined}
          onClick={() => {
            if (opening !== undefined) void cancelOp(opening.opId);
          }}
        >
          {t.projects.cancel}
        </Button>
      </Loader>
    </FloatingWindow>
  );
}

export function NewProjectWindow({ gameId }: { gameId: GameId }) {
  const t = useT();
  const setup = useProjectSetup();
  const open = setup?.gameId === gameId;
  const [projectId, setProjectId] = useState<string | null>(setup?.projectId ?? null);
  if (open && setup.projectId !== projectId) setProjectId(setup.projectId);

  // Отмена — проекта нет: запись и кэш нового проекта удаляются.
  const cancel = () => {
    const id = setup?.projectId;
    closeProjectSetup();
    if (id !== undefined) void deleteProject(gameId, id).catch(() => undefined);
  };

  return (
    <FloatingWindow
      open={open}
      onClose={cancel}
      size="sm"
      icon={<PackagePlus size={20} strokeWidth={1.6} />}
      title={t.projects.setupTitle}
      subtitle={t.projects.setupText}
      closeAnchor="setup.cancel"
    >
      {projectId !== null && (
        <ProjectSetupForm key={projectId} gameId={gameId} projectId={projectId} onCancel={cancel} />
      )}
    </FloatingWindow>
  );
}

function ProjectSetupForm(props: { gameId: GameId; projectId: string; onCancel: () => void }) {
  const t = useT();
  const settings = useSettings();
  const [doc, setDoc] = useState<ProjectDocument | null>(null);
  const [language, setLanguage] = useState('ru');
  const [name, setName] = useState('');
  const [author, setAuthor] = useState(settings.translation.author);
  const [busy, setBusy] = useState(false);
  const { gameId, projectId } = props;

  useEffect(() => {
    let active = true;
    void call('projects:load', { gameId, projectId, opId: crypto.randomUUID() })
      .then((loaded) => {
        if (!active) return;
        setDoc(loaded);
        setLanguage(loaded.project.target.language);
        setName(loaded.project.meta.name);
      })
      .catch((error: unknown) => {
        if (active) toastError(error, t);
      });
    return () => {
      active = false;
    };
  }, [gameId, projectId]); // eslint-disable-line react-hooks/exhaustive-deps -- загрузка один раз на проект

  const changeLanguage = (code: string) => {
    // Имя с суффиксом прежнего языка получает новый суффикс; своё имя не трогаем.
    if (name.trim() !== '' && name === withLanguageSuffix(name, language)) {
      setName(withLanguageSuffix(name, code));
    }
    setLanguage(code);
  };

  const create = async () => {
    if (doc === null) return;
    setBusy(true);
    try {
      const { project } = doc;
      await call('projects:save', {
        gameId,
        projectId,
        revision: project.revision,
        changes: {
          target: { language },
          meta: {
            ...project.meta,
            name: name.trim() === '' ? project.meta.name : name.trim(),
            author: author.trim(),
          },
          translations: project.translations,
          rows: project.rows,
          custom: project.custom,
        },
      });
      // Локального имени ещё нет (оно задаётся в «Аккаунте») — запомнить введённого автора.
      if (settings.translation.author.trim() === '' && author.trim() !== '') {
        void updateSettings({ translation: { author: author.trim() } }).catch(() => undefined);
      }
      // Окно закрывается вместе с переходом в редактор: урок «Открытие мода» отличает это от
      // отмены окна.
      await refreshProjects(gameId).catch(() => undefined);
      closeProjectSetup();
      openEditor(gameId, projectId);
    } catch (error) {
      toastError(error, t);
      setBusy(false);
    }
  };

  if (doc === null) {
    return (
      <div className="grid h-[244px] place-items-center">
        <Spinner size={20} className="text-fg-3" />
      </div>
    );
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <SetupField
        icon={<Globe {...ICON_SM} />}
        label={t.projects.setupLanguage}
        anchor="setup.language"
      >
        <LanguagePicker
          variant="field"
          value={language}
          onChange={changeLanguage}
          label={t.projects.setupLanguage}
        />
      </SetupField>
      <SetupField icon={<Type {...ICON_SM} />} label={t.projects.setupName} anchor="setup.name">
        <input
          className="mat-field h-11 w-full px-3.5 text-body font-medium outline-none"
          value={name}
          maxLength={200}
          onChange={(event) => setName(event.target.value)}
        />
      </SetupField>
      <SetupField
        icon={<UserRound {...ICON_SM} />}
        label={t.projects.setupAuthor}
        tone="success"
        anchor="setup.author"
      >
        <input
          className="mat-field h-11 w-full px-3.5 text-body font-medium outline-none"
          value={author}
          maxLength={200}
          placeholder={doc.original.author}
          onChange={(event) => setAuthor(event.target.value)}
        />
      </SetupField>
      <div className="-mx-6 -mb-5 flex items-center gap-3 border-t border-line-subtle px-6 py-4">
        <Button variant="ghost" onClick={props.onCancel} {...lessonAnchor('setup.cancel')}>
          {t.common.cancel}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="flex-1"
          loading={busy}
          icon={<FolderPlus {...ICON_SM} />}
          {...lessonAnchor('setup.create')}
        >
          {t.projects.setupCreate}
        </Button>
      </div>
    </form>
  );
}

function SetupField(props: {
  icon: ReactNode;
  label: string;
  tone?: 'success';
  /** Поле, о котором рассказывает урок «Открытие мода». */
  anchor: LessonAnchor;
  children: ReactNode;
}) {
  return (
    <div {...lessonAnchor(props.anchor)}>
      <span
        className={
          props.tone === 'success'
            ? 'mb-2 flex items-center gap-2 text-overline text-success uppercase'
            : 'mb-2 flex items-center gap-2 text-overline text-fg-2 uppercase'
        }
      >
        {props.icon}
        {props.label}
      </span>
      {props.children}
    </div>
  );
}
