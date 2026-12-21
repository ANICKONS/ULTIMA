// Подробности выбранной строки сборки — матовая колонка справа (стекло, как у колонки модов).
// Шапка: состояние строки цветом её точки (views.ts) и откуда перевод, мод, «Ключ» и «Меняет
// текст игры» плашками. Ниже — что со строкой одной фразой (выноска цвета состояния), потом то,
// чего в строке нет: оригинал (или «Было / Стало», если он изменился), прежний перевод, что не
// так с переводом по пунктам, как в «Проверке» редактора, перевод мода. У строки меню настроек
// мода (MCM) после оригинала — весь её пункт меню (MenuCard.tsx). После текстов — «Что
// сделать»: кнопки во всю ширину, главное первым, «Вернуть в очередь» — обычной кнопкой в конце.
// В самом низу — словарь строки (свёрнут: раскрытый остаётся раскрытым). Сам перевод — в поле
// строки, здесь его нет.
import {
  Boxes,
  ChevronRight,
  Copy,
  Gamepad2,
  History,
  PackageCheck,
  RotateCcw,
  Sparkles,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { GameId } from '@shared/games';
import {
  MODPACK_FIX_ENGINE,
  type ModpackDecision,
  type ModpackMod,
  type ModpackRow,
} from '@shared/modpacks';
import { toast } from '../../../app/toasts';
import { ICON_SM, ICON_XS } from '../../../design/cx';
import { Button } from '../../../design/primitives/Button';
import { IconButton } from '../../../design/primitives/IconButton';
import { useT } from '../../../locales/i18n';
import { RowTerms } from '../../dictionary/RowTerms';
import { IssueLines } from '../../editor/IssueLines';
import { Highlighted } from '../../editor/StringRow';
import { lessonAnchor } from '../../lessons/anchors';
import { DiffText } from './DiffText';
import { MenuCard } from './MenuCard';
import { rowHue, type Hue } from './views';

/** Блок текста; подпись — цветом того, что в нём (как «Было» и «Стало»). */
function Block(props: {
  label: ReactNode;
  hue: Hue;
  aside?: ReactNode;
  tone?: 'warning' | 'danger';
  children: ReactNode;
}) {
  return (
    <section className="mp-block" data-tone={props.tone}>
      <p className="mp-block-label" data-hue={props.hue}>
        <span className="min-w-0 flex-1 truncate">{props.label}</span>
        {props.aside}
      </p>
      {props.children}
    </section>
  );
}

export function RowDetail(props: {
  row: ModpackRow;
  mods: readonly ModpackMod[] | null;
  /** Проект сборки: поля пункта меню у строки меню настроек. */
  modpack: { gameId: GameId; id: string };
  onClose: () => void;
  /** Словарь игры для строки (язык сборки — русский); нет — блока нет. */
  dictionary?: { gameId: GameId; language: string; onInsert: (target: string) => void };
  /** Решение по сверке; нет — только просмотр. */
  onDecide?: (decision: ModpackDecision) => void;
  /** Прежний перевод — в поле строки как правка. */
  onUseEarlier?: (text: string) => void;
  /** «Перевести заново» черновик или неудачу; нет — авто-перевод сборки недоступен. */
  onRedo?: () => void;
  /** «Исправить с ИИ»: заново с опорой на прежний перевод; нет — авто-перевод недоступен. */
  onRepair?: () => void;
}) {
  const t = useT();
  const ws = t.modpacks.ws;
  const detail = ws.detail;
  const { row } = props;
  // Словарь раскрыт, если в строке есть термины; нажатие на заголовок — решение для этой строки.
  const [manual, setManual] = useState<{ key: string; open: boolean } | null>(null);
  const [found, setFound] = useState<{ key: string; count: number } | null>(null);
  const hasTerms = found?.key === row.key && found.count > 0;
  const terms = manual?.key === row.key ? manual.open : hasTerms;
  const onCount = (count: number) =>
    setFound((known) =>
      known?.key === row.key && known.count === count ? known : { key: row.key, count },
    );
  const modName = (index: number) =>
    props.mods?.find((mod) => mod.index === index)?.name ?? `#${index}`;
  // Исправление — так и подписано: «Исправлено автоматически», «Исправлено с ИИ · модель».
  const engine = row.engine === null || row.engine === MODPACK_FIX_ENGINE ? null : row.engine;
  const origin =
    row.fixed === 'ai'
      ? engine === null
        ? ws.origins.repaired
        : `${ws.origins.repaired} · ${engine}`
      : row.fixed === 'fix' && row.engine !== MODPACK_FIX_ENGINE
        ? ws.origins.fixed
        : row.origin === null
          ? null
          : row.origin === 'ai' && row.engine === MODPACK_FIX_ENGINE
            ? ws.row.fixDraft
            : row.origin === 'ai' && row.engine !== null
              ? `${ws.origins.ai} · ${row.engine}`
              : ws.origins[row.origin];
  // Что со строкой — одной фразой. У перевода мода — по главному замечанию: теги, прежний текст
  // оригинала, оформление.
  const nativeIssues = row.native?.issues ?? [];
  const explain =
    row.state === 'translated'
      ? null
      : row.state === 'failed' && row.failure !== null
        ? detail.failedBecause(t.editor.auto.failure[row.failure])
        : row.state === 'stale'
          ? nativeIssues.includes('markup')
            ? detail.staleMarkup
            : nativeIssues.includes('outdated')
              ? detail.staleOutdated
              : nativeIssues.includes('style')
                ? detail.staleStyle
                : detail.explain.stale
          : detail.explain[row.state];

  return (
    <aside className="mp-detail" data-hue={rowHue(row)} {...lessonAnchor('modpack.detail')}>
      <header className="mp-detail-head">
        <div className="min-w-0 flex-1">
          {/* Мод — заголовок панели, под ним — что со строкой и откуда перевод. */}
          <p className="mp-detail-mod" title={modName(row.mod)}>
            <Boxes {...ICON_SM} className="flex-none text-fg-3" />
            <span className="truncate">{modName(row.mod)}</span>
          </p>
          <p className="mp-detail-state">
            <span className="mp-chip-dot" aria-hidden />
            <span className="truncate">{ws.states[row.state]}</span>
          </p>
          {/* Откуда перевод: «Черновик ИИ · движок», «Ваш перевод», «Из игры». */}
          {origin !== null && row.state === 'translated' && (
            <p className="mp-detail-origin" title={origin}>
              {origin}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              className="mp-action"
              data-hue="neutral"
              title={detail.key}
              onClick={() => {
                void navigator.clipboard
                  .writeText(row.key)
                  .then(() => toast({ tone: 'success', title: detail.copied }))
                  .catch(() => undefined);
              }}
            >
              <Copy {...ICON_XS} />
              {detail.keyShort}
            </button>
            {row.vanilla && (
              <span className="mp-detail-tag" title={detail.vanillaHint}>
                <Gamepad2 {...ICON_XS} />
                {detail.vanilla}
              </span>
            )}
          </div>
        </div>
        <IconButton
          size="sm"
          label={detail.close}
          icon={<X {...ICON_SM} />}
          onClick={props.onClose}
        />
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pt-3.5 pb-5">
        {explain !== null && <p className="mp-detail-note">{explain}</p>}

        {/* Оригинал изменился — вместо него «Было» и «Стало» с подсветкой слов: «Стало» и есть
            нынешний текст, второй раз его не показываем. */}
        {row.previous === null ? (
          <Block label={detail.english} hue="info">
            <p className="mp-block-text">
              <Highlighted text={row.text} query="" />
            </p>
          </Block>
        ) : (
          <>
            <Block label={detail.previous} hue="danger">
              <p className="mp-block-text">
                <DiffText before={row.previous.text} after={row.text} side="before" />
              </p>
            </Block>
            <Block label={detail.now} hue="success" tone="warning">
              <p className="mp-block-text">
                <DiffText before={row.previous.text} after={row.text} side="after" />
              </p>
            </Block>
            <Block label={detail.previousTranslation} hue="warning">
              <p className="mp-block-text">
                <Highlighted text={row.previous.translation} query="" />
              </p>
            </Block>
          </>
        )}

        {row.menu !== null && (
          <MenuCard gameId={props.modpack.gameId} modpackId={props.modpack.id} row={row} />
        )}

        {/* Сам перевод — в поле строки, второй раз его не показываем; здесь — что в нём не так. */}
        {row.translation !== null && row.issues.length > 0 && (
          <Block label={detail.problems} hue="danger" tone="danger">
            <span className="block space-y-1.5">
              <IssueLines original={row.text} translation={row.translation} />
              {row.issues
                .filter((issue) => issue !== 'markup')
                .map((issue) => (
                  <span key={issue} className="block text-label text-danger">
                    {detail.issues[issue]}
                  </span>
                ))}
            </span>
          </Block>
        )}

        {row.native !== null && (
          <Block
            // Мод — в шапке; другой мод (русификатор) — по имени.
            label={
              row.native.mod === row.mod ? detail.nativeOwn : detail.native(modName(row.native.mod))
            }
            hue="teal"
            tone={row.native.issues.length > 0 ? 'warning' : undefined}
          >
            <p className="mp-block-text" data-dim={row.state !== 'native' || undefined}>
              <Highlighted text={row.native.text} query="" />
            </p>
            {row.native.issues.length > 0 && (
              <ul className="mp-block-issues">
                {row.native.issues.map((issue) => (
                  <li key={issue}>{detail.issues[issue]}</li>
                ))}
              </ul>
            )}
          </Block>
        )}

        {/* Решения — после текстов: сначала видно, что в строке, потом — что с ней сделать. */}
        {props.onDecide !== undefined && (
          <Decisions
            row={row}
            onDecide={props.onDecide}
            {...(props.onUseEarlier === undefined ? {} : { onUseEarlier: props.onUseEarlier })}
            {...(props.onRedo === undefined ? {} : { onRedo: props.onRedo })}
            {...(props.onRepair === undefined ? {} : { onRepair: props.onRepair })}
          />
        )}

        {/* Словарь — справочник, а не сведения о строке: отделён чертой во всю ширину. */}
        {props.dictionary !== undefined && (
          <section className="mp-block mp-detail-dictionary">
            <button
              type="button"
              className="mp-block-label mb-0 w-full text-left hover:text-fg-2"
              aria-expanded={terms}
              onClick={() => setManual({ key: row.key, open: !terms })}
            >
              <ChevronRight
                size={12}
                strokeWidth={2.2}
                className={terms ? 'rotate-90 transition-transform' : 'transition-transform'}
              />
              <span className="min-w-0 flex-1 truncate">{t.game.sections.dictionary}</span>
            </button>
            {/* Термины ищутся и у свёрнутого словаря: по ним он раскрывается сам. */}
            <div className="mt-3" hidden={!terms}>
              <RowTerms
                gameId={props.dictionary.gameId}
                language={props.dictionary.language}
                text={row.text}
                onInsert={props.dictionary.onInsert}
                onCount={onCount}
              />
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}

/**
 * «Что сделать» со строкой: кнопки во всю ширину, главное первым, «Вернуть в очередь» —
 * обычной кнопкой в конце (убирает перевод, поэтому не цветная).
 */
function Decisions(props: {
  row: ModpackRow;
  onDecide: (decision: ModpackDecision) => void;
  onUseEarlier?: (text: string) => void;
  onRedo?: () => void;
  onRepair?: () => void;
}) {
  const t = useT();
  const ws = t.modpacks.ws;
  const decide = ws.decide;
  const { row } = props;
  // Черновик «Исправить» и есть перевод мода: «Оставить» — то же, что «Оставить перевод мода».
  const keepNative =
    row.native !== null &&
    row.state !== 'native' &&
    row.origin !== 'native' &&
    row.engine !== MODPACK_FIX_ENGINE;
  const review = row.state === 'translated' && row.origin === 'ai';
  const retranslate = row.state === 'translated' || row.state === 'native';
  const earlier = row.previous?.translation ?? null;
  const redo = props.onRedo !== undefined && (review || row.state === 'failed');
  // Черновик из «Исправить» одной строке не нужен: «Оставить перевод мода» — то же самое.
  const fix = row.fix === 'exact';
  // С ИИ — строка с ошибкой или изменившаяся: заново с опорой на прежний перевод.
  const repair =
    props.onRepair !== undefined &&
    (row.state === 'stale' ||
      row.state === 'changed' ||
      (row.state === 'translated' && row.issues.length > 0));
  if (!fix && earlier === null && !keepNative && !review && !retranslate && !redo && !repair) {
    return null;
  }
  return (
    <section className="mp-detail-actions">
      <p className="mp-block-label">{ws.detail.actions}</p>
      <div className="flex flex-wrap gap-2">
        {fix && (
          <Button
            size="sm"
            variant="tinted"
            tone="success"
            title={ws.row.fixHint}
            icon={<Wand2 {...ICON_SM} />}
            onClick={() => props.onDecide('fix')}
          >
            {ws.row.fix}
          </Button>
        )}
        {earlier !== null && props.onUseEarlier !== undefined && (
          <Button
            size="sm"
            variant="tinted"
            tone="warning"
            title={ws.row.useEarlierHint}
            icon={<History {...ICON_SM} />}
            onClick={() => props.onUseEarlier?.(earlier)}
          >
            {ws.row.useEarlier}
          </Button>
        )}
        {keepNative && (
          <Button
            size="sm"
            variant="tinted"
            tone="success"
            title={ws.row.keepNativeHint}
            icon={<PackageCheck {...ICON_SM} />}
            onClick={() => props.onDecide('keep-native')}
          >
            {decide.keepNative}
          </Button>
        )}
        {repair && (
          <Button
            size="sm"
            variant="tinted"
            tone="ai"
            title={ws.repair.hint}
            icon={<Sparkles {...ICON_SM} />}
            onClick={props.onRepair}
          >
            {ws.repair.action}
          </Button>
        )}
        {review && (
          <Button
            size="sm"
            variant="tinted"
            tone="ai"
            icon={<UserCheck {...ICON_SM} />}
            onClick={() => props.onDecide('review')}
          >
            {decide.review}
          </Button>
        )}
        {redo && (
          <Button
            size="sm"
            variant="tinted"
            tone="ai"
            title={ws.row.redoHint}
            icon={<Sparkles {...ICON_SM} />}
            onClick={props.onRedo}
          >
            {t.editor.redoMachine}
          </Button>
        )}
        {retranslate && (
          <Button
            size="sm"
            variant="secondary"
            title={decide.retranslateHint}
            icon={<RotateCcw {...ICON_SM} />}
            onClick={() => props.onDecide('retranslate')}
          >
            {decide.retranslate}
          </Button>
        )}
      </div>
    </section>
  );
}
