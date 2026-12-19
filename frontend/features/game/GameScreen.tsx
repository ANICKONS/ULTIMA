// Хаб игры: шапка с артом и обложкой, интеграция справа, разделы игры вкладками.
// Разделы зависят от возможностей игры (features), а не от её id.
import { BookOpenText, Boxes, FolderKanban } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { GameId } from '@shared/games';
import { useGame } from '../../app/games';
import { GAME_ART_TRANSITION, openSection, type GameSection } from '../../app/navigation';
import { sceneStore } from '../../app/scene';
import { ICON } from '../../design/cx';
import { withSectionTransition } from '../../design/motion/viewTransition';
import { Tabs, type TabItem } from '../../design/primitives/Tabs';
import { useT } from '../../locales/i18n';
import { DictionarySection } from '../dictionary/DictionarySection';
import { IntegrationButton } from '../integration/IntegrationButton';
import { ModpacksSection } from '../modpacks/ModpacksSection';
import { ProjectsSection } from '../projects/ProjectsSection';
import { useProjects } from '../projects/projects-store';
import { BackToHubButton } from './BackToHubButton';
import { lessonAnchor } from '../lessons/anchors';

export function GameScreen({ gameId, section }: { gameId: GameId; section: GameSection }) {
  const t = useT();
  const { descriptor, plugin } = useGame(gameId);
  const projects = useProjects(gameId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sceneStore.set(gameId);
  }, [gameId]);

  // Если вкладки уже прилипли к верху, новый раздел начинается сразу под ними,
  // а не с середины (или с прыжка страницы вверх у короткого раздела).
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const hero = heroRef.current;
    if (scroller === null || hero === null) return;
    if (scroller.scrollTop > hero.offsetHeight) scroller.scrollTop = hero.offsetHeight;
  }, [section]);

  const tabs: TabItem<GameSection>[] = [
    {
      value: 'projects',
      label: t.game.sections.projects,
      icon: <FolderKanban {...ICON} />,
      count: projects.items?.length ?? null,
    },
  ];
  if (descriptor.features.modpacks)
    tabs.push({ value: 'modpacks', label: t.game.sections.modpacks, icon: <Boxes {...ICON} /> });
  if (descriptor.features.dictionary)
    tabs.push({
      value: 'dictionary',
      label: t.game.sections.dictionary,
      icon: <BookOpenText {...ICON} />,
    });

  return (
    // scrollbar-gutter: stable — у разделов разная высота, и без него появление полосы
    // прокрутки сдвигало всю страницу (картинка шапки «дёргалась» при смене вкладки).
    <div
      ref={scrollRef}
      data-game={plugin.palette}
      className="flex h-full flex-col overflow-y-auto [scrollbar-gutter:stable]"
    >
      <section
        ref={heroRef}
        className="relative h-[clamp(260px,34vh,300px)] flex-none overflow-hidden"
      >
        <img
          src={plugin.art.backdrop}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full object-cover object-[center_28%] opacity-40 [mask-image:linear-gradient(to_bottom,#000_25%,transparent_100%)] glass:opacity-60"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-bg/90 via-bg/40 to-transparent glass:from-black/70" />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-bg to-transparent glass:from-black/40" />

        <div className="absolute top-4 left-6">
          <BackToHubButton />
        </div>
        <div className="absolute top-4 right-6">
          <IntegrationButton gameId={gameId} />
        </div>

        <div className="absolute inset-x-0 bottom-0 mx-auto flex max-w-[1240px] items-end gap-6 px-8 pb-6">
          <img
            src={plugin.art.poster}
            alt=""
            draggable={false}
            data-vt-morph
            className="game-poster aspect-[2/3] w-[84px] flex-none [@media(min-height:760px)]:w-[108px] rounded-plate object-cover shadow-[0_18px_40px_-12px_rgb(0_0_0/0.8),0_0_0_1px_rgb(255_255_255/0.12)]"
            style={{ viewTransitionName: GAME_ART_TRANSITION }}
          />
          <div className="min-w-0 pb-1">
            <p className="rise-in caps text-fg-3" style={{ '--delay': '120ms' } as CSSProperties}>
              {descriptor.developer}
            </p>
            <h1
              className="rise-in mt-1 truncate text-display font-semibold tracking-tight text-fg drop-shadow-[0_2px_12px_rgb(0_0_0/0.6)]"
              style={{ '--delay': '160ms' } as CSSProperties}
            >
              {descriptor.name}
            </h1>
            <div
              className="rise-in mt-2.5 flex flex-wrap gap-1.5"
              style={{ '--delay': '200ms' } as CSSProperties}
            >
              {descriptor.sourceExtensions.map((extension) => (
                <span
                  key={extension}
                  className="rounded-sm border border-line bg-black/30 px-1.5 py-0.5 font-mono text-caption text-fg-2 uppercase"
                >
                  {extension.slice(1)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div
        ref={tabsRef}
        className="sticky top-0 z-[var(--z-chrome)] flex-none border-b border-line-subtle bg-bg/85 glass:bg-black/30"
      >
        <div className="mx-auto max-w-[1240px] px-6" {...lessonAnchor('game.tabs')}>
          <Tabs
            label={descriptor.name}
            value={section}
            items={tabs}
            itemAttrs={(value) => lessonAnchor(`game.tab.${value}`)}
            onChange={(next) =>
              withSectionTransition(scrollRef.current, () => openSection(next), tabsRef.current)
            }
          />
        </div>
      </div>

      {/* Не ниже экрана под вкладками: при смене раздела вкладки остаются на месте.
          Сдвиг появления — у содержимого внутри отступа, а не у блока до самого низа
          прокрутки: так высота прокрутки во время анимации не меняется. Проявление
          даёт переход раздела (снимок экрана), здесь только сдвиг: opacity на обёртке
          отрезала бы размытие матовых панелей до конца анимации. */}
      <div className="relative min-h-[calc(100%-41px)] w-full flex-none">
        <div className="dot-field" aria-hidden />
        <div className="relative mx-auto w-full max-w-[1240px] px-8 py-7">
          <div key={section} className="settle-in">
            {section === 'projects' && <ProjectsSection gameId={gameId} />}
            {section === 'modpacks' && (
              <div {...lessonAnchor('modpacks.section')}>
                <ModpacksSection gameId={gameId} />
              </div>
            )}
            {section === 'dictionary' && (
              <div {...lessonAnchor('dictionary.section')}>
                <DictionarySection gameId={gameId} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
