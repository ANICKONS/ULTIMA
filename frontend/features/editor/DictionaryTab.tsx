// Панель «Словарь» в редакторе: термины строки, в поле которой стоит курсор (RowTerms):
// нажатие на термин — правка его перевода, значок — вставка на место курсора.
import { BookOpen } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import type { GameId } from '@shared/games';
import { EmptyState } from '../../design/primitives/Controls';
import { useT } from '../../locales/i18n';
import { DICTIONARY_LANGUAGE, useDictionaryStatus } from '../dictionary/dictionary-store';
import { RowTerms } from '../dictionary/RowTerms';
import { insertIntoRow, useActiveRow } from './active-row';
import type { EditorStore } from './editor-store';

export function DictionaryTab(props: { gameId: GameId; store: EditorStore }) {
  const t = useT();
  const tab = t.editor.dictionaryTab;
  const { gameId, store } = props;
  const language = useSyncExternalStore(store.subscribe, () => store.getSummary().language);
  const key = useActiveRow();
  const original = useSyncExternalStore(store.subscribe, () =>
    key === null ? null : (store.getRow(key)?.original ?? null),
  );
  const number = key === null ? null : (store.getRow(key)?.number ?? null);
  const status = useDictionaryStatus(gameId, DICTIONARY_LANGUAGE);

  if (language !== DICTIONARY_LANGUAGE) {
    return (
      <EmptyState
        quiet
        icon={<BookOpen size={24} strokeWidth={1.5} />}
        title={tab.unsupported}
        className="pt-16"
      />
    );
  }

  const official = status?.official;
  return (
    <div className="space-y-4 pt-1">
      {key === null || number === null ? (
        <EmptyState
          quiet
          icon={<BookOpen size={24} strokeWidth={1.5} />}
          title={tab.pick}
          className="pt-10"
        />
      ) : (
        <h3 className="-mb-1.5 text-overline font-semibold text-fg-3 uppercase">
          {tab.line(number)}
        </h3>
      )}
      <RowTerms
        gameId={gameId}
        language={DICTIONARY_LANGUAGE}
        text={key === null ? null : original}
        onInsert={(target) => {
          if (key !== null) insertIntoRow(store, key, target);
        }}
      />
      <p className="text-caption text-fg-4">
        {official === undefined || official.names === 0
          ? tab.notBuilt
          : tab.official(official.names, status?.user ?? 0)}
      </p>
    </div>
  );
}
