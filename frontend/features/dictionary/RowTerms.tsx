// Термины строки — в редакторе (панель «Словарь») и на экране сборки (карточка строки).
// Нажатие на термин открывает его перевод для правки: свой перевод главнее официального и
// обязателен для ИИ. Значок справа вставляет перевод на место курсора в поле строки.
// Ниже — свой новый термин.
import { CornerDownLeft, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TermMatch } from '@shared/dictionary';
import type { GameId } from '@shared/games';
import { toast } from '../../app/toasts';
import { ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { Badge } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { useT } from '../../locales/i18n';
import { call } from '../../platform/ipc';
import { refreshDictionary, saveTerm, useDictionaryVersion } from './dictionary-store';
import { TermForm } from './DictionarySection';

export function RowTerms(props: {
  gameId: GameId;
  language: string;
  /** Английский строки; `null` — строка не выбрана. */
  text: string | null;
  /** Вставить перевод термина в поле строки; нет — только правка. */
  onInsert?: (target: string) => void;
  /** Сколько терминов нашлось в строке (карточка строки сборки раскрывает словарь, если есть). */
  onCount?: (count: number) => void;
}) {
  const t = useT();
  const tab = t.editor.dictionaryTab;
  const { gameId, language, text } = props;
  const version = useDictionaryVersion();
  /** Термины — вместе с текстом, для которого найдены: другая строка — ждём новых. */
  const [found, setFound] = useState<{ text: string; terms: TermMatch[] } | null>(null);
  /** Правка: английский термина; `''` — новый термин. */
  const [editing, setEditing] = useState<string | null>(null);
  const terms = found !== null && found.text === text ? found.terms : null;
  const { onCount } = props;
  useEffect(() => {
    if (terms !== null) onCount?.(terms.length);
  }, [terms, onCount]);

  useEffect(() => {
    void refreshDictionary(gameId, language).catch(() => undefined);
  }, [gameId, language]);

  useEffect(() => {
    if (text === null) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      call('dictionary:match', { gameId, language, text })
        .then((matches) => {
          if (alive) setFound({ text, terms: matches });
        })
        .catch(() => {
          if (alive) setFound({ text, terms: [] });
        });
    }, 100);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [gameId, language, text, version]);

  const save = async (term: { source: string; target: string; note: string }) => {
    await saveTerm(gameId, language, term);
    toast({ tone: 'success', title: t.dictionary.saved });
    setEditing(null);
  };

  return (
    <div className="space-y-3">
      {text === null ? null : terms === null ? null : terms.length === 0 ? (
        <p className="text-label text-fg-3">{tab.none}</p>
      ) : (
        <ul className="space-y-1.5">
          {terms.map((term) =>
            editing === term.source ? (
              <li key={`${term.source}:${term.target}`}>
                <TermForm
                  compact
                  initial={{ source: term.source, target: term.target, note: '' }}
                  onCancel={() => setEditing(null)}
                  onSave={save}
                />
              </li>
            ) : (
              <li key={`${term.source}:${term.target}`} className="dict-term-row">
                <button
                  type="button"
                  className="dict-term"
                  title={tab.edit}
                  onClick={() => setEditing(term.source)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-caption text-fg-3">{term.source}</span>
                    <span className="block truncate text-label font-semibold text-fg">
                      {term.target}
                    </span>
                  </span>
                  {term.origin === 'user' && <Badge tone="ai">{t.dictionary.yours}</Badge>}
                </button>
                {props.onInsert !== undefined && (
                  <IconButton
                    size="sm"
                    label={tab.insert}
                    icon={<CornerDownLeft {...ICON_SM} />}
                    // Фокус остаётся в поле строки: перевод встаёт на место курсора.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => props.onInsert?.(term.target)}
                  />
                )}
              </li>
            ),
          )}
        </ul>
      )}

      {editing === '' ? (
        <TermForm
          compact
          initial={{ source: '', target: '', note: '' }}
          onCancel={() => setEditing(null)}
          onSave={save}
        />
      ) : (
        <Button
          size="sm"
          className="w-full"
          icon={<Plus {...ICON_SM} />}
          onClick={() => setEditing('')}
        >
          {t.dictionary.add}
        </Button>
      )}
    </div>
  );
}
