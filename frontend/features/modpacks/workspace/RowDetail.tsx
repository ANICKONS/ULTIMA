// Сверка выбранной строки: английский сейчас (и каким он был, если изменился), действующий
// перевод и откуда он, перевод из мода с версиями и тем, что с ним не так, термины словаря
// (правка перевода термина, вставка в поле) и решения по сверке.
import { Copy, Gamepad2, PackageCheck, RotateCcw, UserCheck, X } from 'lucide-react';
import { Button } from '../../../design/primitives/Button';
import type { ReactNode } from 'react';
import type { ModpackDecision, ModpackMod, ModpackRow } from '@shared/modpacks';
import { toast } from '../../../app/toasts';
import { ICON_SM, ICON_XS } from '../../../design/cx';
import { Badge } from '../../../design/primitives/Controls';
import { IconButton } from '../../../design/primitives/IconButton';
import type { Tone } from '../../../design/cx';
import { useT } from '../../../locales/i18n';
import { Highlighted } from '../../editor/StringRow';
import type { GameId } from '@shared/games';
import { RowTerms } from '../../dictionary/RowTerms';
import { DiffText } from './DiffText';

const STATE_TONE: Record<ModpackRow['state'], Tone> = {
  translated: 'success',
  native: 'success',
  changed: 'warning',
  stale: 'warning',
  failed: 'danger',
  todo: 'neutral',
};

function Block(props: {
  label: ReactNode;
  aside?: ReactNode;
  tone?: 'warning' | 'danger';
  children: ReactNode;
}) {
  return (
    <section className="mp-block" data-tone={props.tone}>
      <p className="mp-block-label">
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
  onClose: () => void;
  /** Словарь игры для строки (язык сборки — русский); нет — блока нет. */
  dictionary?: { gameId: GameId; language: string; onInsert: (target: string) => void };
  /** Решение по сверке; нет — только просмотр. */
  onDecide?: (decision: ModpackDecision) => void;
}) {
  const t = useT();
  const ws = t.modpacks.ws;
  const detail = ws.detail;
  const { row } = props;
  const modName = (index: number) =>
    props.mods?.find((mod) => mod.index === index)?.name ?? `#${index}`;
  const origin =
    row.origin === null
      ? null
      : row.origin === 'ai' && row.engine !== null
        ? `${ws.origins.ai} · ${row.engine}`
        : ws.origins[row.origin];

  return (
    <aside className="mp-detail">
      <header className="flex flex-none items-start gap-2 px-4 pt-3.5 pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={STATE_TONE[row.state]}>{ws.states[row.state]}</Badge>
            {row.vanilla && (
              <Badge tone="info" icon={<Gamepad2 {...ICON_XS} />}>
                {detail.vanilla}
              </Badge>
            )}
          </div>
          <p className="mt-2 truncate text-label font-semibold text-fg" title={modName(row.mod)}>
            {modName(row.mod)}
          </p>
          <button
            type="button"
            className="mt-0.5 flex max-w-full items-center gap-1.5 font-mono text-caption text-fg-4 hover:text-fg-2"
            title={detail.key}
            onClick={() => {
              void navigator.clipboard
                .writeText(row.key)
                .then(() => toast({ tone: 'success', title: detail.copied }))
                .catch(() => undefined);
            }}
          >
            <span className="truncate">{row.key}</span>
            <Copy {...ICON_XS} className="flex-none" />
          </button>
        </div>
        <IconButton
          size="sm"
          label={detail.close}
          icon={<X {...ICON_SM} />}
          onClick={props.onClose}
        />
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-5">
        <Block label={detail.english} aside={<span>{detail.version(row.version)}</span>}>
          <p className="mp-block-text">
            <Highlighted text={row.text} query="" />
          </p>
        </Block>

        {row.previous !== null && (
          <>
            <Block label={detail.previous} tone="warning">
              <p className="mp-block-text" data-dim>
                <DiffText before={row.previous.text} after={row.text} side="before" />
              </p>
              <p className="mp-block-label mt-3">{detail.now}</p>
              <p className="mp-block-text">
                <DiffText before={row.previous.text} after={row.text} side="after" />
              </p>
            </Block>
            <Block label={detail.previousTranslation} tone="warning">
              <p className="mp-block-text" data-dim>
                <Highlighted text={row.previous.translation} query="" />
              </p>
            </Block>
          </>
        )}

        {/* Оставленный перевод мода — тот же текст, что в блоке мода ниже: второй раз не нужен. */}
        {row.translation !== null && row.state !== 'native' && row.origin !== 'native' && (
          <Block label={detail.translation} aside={origin !== null && <span>{origin}</span>}>
            <p className="mp-block-text">
              <Highlighted text={row.translation} query="" />
            </p>
          </Block>
        )}

        {row.native !== null && (
          <Block
            label={detail.native(modName(row.native.mod))}
            tone={row.native.issues.length > 0 ? 'warning' : undefined}
          >
            <p className="mp-block-text" data-dim={row.state !== 'native' || undefined}>
              <Highlighted text={row.native.text} query="" />
            </p>
            <p className="mt-2 text-caption text-fg-3">
              {detail.nativeVersions(row.native.version, row.version)}
            </p>
            {row.native.issues.length > 0 && (
              <ul className="mt-2 space-y-1 text-caption text-warning">
                {row.native.issues.map((issue) => (
                  <li key={issue}>• {detail.issues[issue]}</li>
                ))}
              </ul>
            )}
          </Block>
        )}

        {row.failure !== null && (
          <Block label={ws.states.failed} tone="danger">
            <p className="text-label text-fg-2">{t.editor.auto.failure[row.failure]}</p>
          </Block>
        )}

        {(row.state === 'todo' ||
          row.state === 'changed' ||
          row.state === 'stale' ||
          row.state === 'failed') && <p className="text-caption text-fg-4">{detail.queued}</p>}

        {props.dictionary !== undefined && (
          <Block label={t.game.sections.dictionary}>
            <RowTerms
              gameId={props.dictionary.gameId}
              language={props.dictionary.language}
              text={row.text}
              onInsert={props.dictionary.onInsert}
            />
          </Block>
        )}

        {props.onDecide !== undefined && <Decisions row={row} onDecide={props.onDecide} />}
      </div>
    </aside>
  );
}

/** Решения по сверке, которые относятся к строке. */
function Decisions(props: { row: ModpackRow; onDecide: (decision: ModpackDecision) => void }) {
  const t = useT();
  const decide = t.modpacks.ws.decide;
  const { row } = props;
  const keepNative = row.native !== null && row.state !== 'native' && row.origin !== 'native';
  const review = row.state === 'translated' && row.origin === 'ai';
  const retranslate = row.state === 'translated' || row.state === 'native';
  if (!keepNative && !review && !retranslate) return null;
  return (
    <div className="flex flex-wrap gap-2 border-t border-line-subtle pt-3">
      {keepNative && (
        <Button
          size="sm"
          variant="tinted"
          tone="success"
          icon={<PackageCheck {...ICON_SM} />}
          onClick={() => props.onDecide('keep-native')}
        >
          {decide.keepNative}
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
      {retranslate && (
        <Button
          size="sm"
          title={decide.retranslateHint}
          icon={<RotateCcw {...ICON_SM} />}
          onClick={() => props.onDecide('retranslate')}
        >
          {decide.retranslate}
        </Button>
      )}
    </div>
  );
}
