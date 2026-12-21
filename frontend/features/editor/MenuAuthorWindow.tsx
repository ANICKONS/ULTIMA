// «Попросить автора мода»: у строк меню настроек (MCM) нет кода перевода (хэндла) в файле
// меню мода, перевести их можно только заменой этого файла, а с ней игра не показывает перевод
// в списке модов. Письмо по-английски с тем, что добавить, и исправленный файл меню готовит
// backend (mcm.ts `menuAuthorRequest`). Общее у редактора и экрана сборки.
import { Copy, FileDown, Link2Off } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MenuAuthorRequest } from '@shared/mod-menu';
import { toast, toastError } from '../../app/toasts';
import { ICON_SM } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { Button } from '../../design/primitives/Button';
import { Spinner } from '../../design/primitives/Spinner';
import { useT } from '../../locales/i18n';
import { isErrorCode } from '../../platform/ipc';

export interface MenuAuthorSource {
  /** Просьбы: у проекта — по его моду, у сборки — по модам скана. */
  load(): Promise<readonly MenuAuthorRequest[]>;
  /** Сохранить исправленный файл меню мода `owner` (диалог сохранения): путь. */
  save(owner: string): Promise<string>;
  reveal(path: string): void;
}

export function MenuAuthorWindow(props: {
  open: boolean;
  onClose: () => void;
  origin?: HTMLElement | null;
  source: MenuAuthorSource;
  /** Мод, с которого открыли (папка мода, без учёта регистра): он выбран первым. */
  owner?: string;
}) {
  const t = useT();
  const author = t.menu.author;
  const { open, source, onClose, owner } = props;
  const [requests, setRequests] = useState<readonly MenuAuthorRequest[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    // Окно открыли снова — письмо перечитывается (до ответа видно прежнее).
    let alive = true;
    source
      .load()
      .then((loaded) => {
        if (!alive) return;
        setRequests(loaded);
        const first =
          loaded.find((item) => item.owner.toLowerCase() === owner?.toLowerCase()) ?? loaded[0];
        setSelected(first?.owner ?? null);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        toastError(error, t);
        onClose();
      });
    return () => {
      alive = false;
    };
  }, [open, source, owner, onClose, t]);

  const current = requests?.find((item) => item.owner === selected);

  const copy = () => {
    if (current === undefined) return;
    void navigator.clipboard
      .writeText(current.letter)
      .then(() => toast({ tone: 'success', title: author.copied }))
      .catch(() => undefined);
  };

  const save = async () => {
    if (current === undefined) return;
    setSaving(true);
    try {
      const path = await source.save(current.owner);
      toast({
        tone: 'success',
        title: author.saved,
        message: path,
        action: { label: t.projects.reveal, run: () => source.reveal(path) },
      });
    } catch (error) {
      if (!isErrorCode(error, 'ABORTED')) toastError(error, t);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FloatingWindow
      open={open}
      onClose={onClose}
      origin={props.origin ?? null}
      size="lg"
      icon={<Link2Off size={20} strokeWidth={1.6} />}
      title={author.title}
      {...(current === undefined ? {} : { subtitle: current.mod })}
      {...(current === undefined
        ? {}
        : {
            footer: (
              <>
                <Button
                  icon={<FileDown {...ICON_SM} />}
                  title={author.saveHint}
                  loading={saving}
                  onClick={() => void save()}
                >
                  {author.save}
                </Button>
                <Button variant="primary" icon={<Copy {...ICON_SM} />} onClick={copy}>
                  {author.copy}
                </Button>
              </>
            ),
          })}
    >
      {requests === null ? (
        <div className="grid h-40 place-items-center text-fg-3">
          <Spinner size={20} />
        </div>
      ) : current === undefined ? (
        <p className="text-body text-fg-2">{author.empty}</p>
      ) : (
        <>
          {/* Несколько модов с такими строками (сборка, пак с несколькими модулями). */}
          {requests.length > 1 && (
            <div className="menu-author-mods" role="group">
              {requests.map((item) => (
                <button
                  key={item.owner}
                  type="button"
                  className="filter-chip"
                  aria-pressed={item.owner === selected}
                  onClick={() => setSelected(item.owner)}
                >
                  {item.mod}
                  <span className="filter-chip-count">{item.strings}</span>
                </button>
              ))}
            </div>
          )}
          <p className="text-body text-fg-2">{author.text(current.strings)}</p>
          <p className="mt-2 text-label text-fg-3">{author.after}</p>
          <p className="mt-4 mb-1.5 text-caption font-semibold text-fg-2">{author.letter}</p>
          <pre className="menu-letter">{current.letter}</pre>
        </>
      )}
    </FloatingWindow>
  );
}
