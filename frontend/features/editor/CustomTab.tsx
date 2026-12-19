// Панель «Свои строки» (MSC): текст, которого нет в моде как отдельной строки, например
// собранный из частей. Такие строки попадают в таблицу перевода вместе со строками мода.
import { Plus, Trash2 } from 'lucide-react';
import { useRef, useSyncExternalStore } from 'react';
import { ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { IconButton } from '../../design/primitives/IconButton';
import { useT } from '../../locales/i18n';
import type { EditorStore } from './editor-store';

const FIELD = 'mat-field h-9 w-full px-3 text-body outline-none placeholder:text-fg-4';

export function CustomTab(props: { store: EditorStore }) {
  const t = useT();
  const tab = t.editor.customTab;
  const { store } = props;
  const items = useSyncExternalStore(store.subscribeCustom, store.getCustom);
  /** Только что добавленная строка: её поле оригинала получит фокус при появлении. */
  const focusId = useRef<string | null>(null);

  return (
    <div className="space-y-3 pt-1">
      <p className="text-caption text-fg-3">{tab.hint}</p>
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-start gap-1.5 rounded-[10px] border border-line-subtle p-2"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <input
                  ref={(field) => {
                    if (field === null || focusId.current !== item.id) return;
                    focusId.current = null;
                    field.focus();
                  }}
                  className={FIELD}
                  value={item.source}
                  placeholder={tab.source}
                  aria-label={tab.source}
                  onChange={(event) => store.updateCustom(item.id, { source: event.target.value })}
                />
                <input
                  className={FIELD}
                  value={item.target}
                  placeholder={tab.target}
                  aria-label={tab.target}
                  onChange={(event) => store.updateCustom(item.id, { target: event.target.value })}
                />
              </div>
              <IconButton
                size="sm"
                label={tab.remove}
                icon={<Trash2 {...ICON_SM} />}
                onClick={() => store.removeCustom(item.id)}
              />
            </li>
          ))}
        </ul>
      )}
      <Button
        size="sm"
        className="w-full"
        icon={<Plus {...ICON_SM} />}
        onClick={() => {
          focusId.current = store.addCustom();
        }}
      >
        {tab.add}
      </Button>
    </div>
  );
}
