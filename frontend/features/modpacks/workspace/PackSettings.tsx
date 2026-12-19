// Пак перевода сборки: имя мода (папка и файл пака выводятся из него) и ревизия сборки, которая
// попадает в версию. UUID не меняется: обновления остаются тем же модом.
import { Tag } from 'lucide-react';
import { useState } from 'react';
import type { GameId } from '@shared/games';
import { MODPACK_REVISION_MAX, modpackVersion, type ModpackSummary } from '@shared/modpacks';
import { FloatingWindow } from '../../../design/layers/FloatingWindow';
import { Button } from '../../../design/primitives/Button';
import { useT } from '../../../locales/i18n';
import { useModpackActions } from '../actions';

export function PackSettings(props: {
  gameId: GameId;
  project: ModpackSummary;
  /** Кнопка, из которой выросло окно; `null` — окно закрыто. */
  origin: HTMLElement | null;
  onClose: () => void;
}) {
  const t = useT();
  const ps = t.modpacks.ws.packSettings;
  const actions = useModpackActions(props.gameId);
  const { pack } = props.project;
  const [name, setName] = useState(pack.name);
  const [revision, setRevision] = useState(pack.revision === null ? '' : String(pack.revision));
  const open = props.origin !== null;

  // Каждое открытие — с тем, что сейчас в проекте (сброс во время отрисовки, без эффекта).
  const [openedFrom, setOpenedFrom] = useState(props.origin);
  if (props.origin !== openedFrom) {
    setOpenedFrom(props.origin);
    if (props.origin !== null) {
      setName(pack.name);
      setRevision(pack.revision === null ? '' : String(pack.revision));
    }
  }

  const revisionValue = revision.trim() === '' ? null : Number(revision.trim());
  const revisionValid =
    revisionValue === null ||
    (Number.isInteger(revisionValue) &&
      revisionValue >= 0 &&
      revisionValue <= MODPACK_REVISION_MAX);
  const valid = name.trim() !== '' && name.trim().length <= 100 && revisionValid;

  const save = () => {
    if (!valid) return;
    props.onClose();
    void actions.configure(props.project.id, { name: name.trim(), revision: revisionValue });
  };

  return (
    <FloatingWindow
      open={open}
      onClose={props.onClose}
      origin={props.origin}
      size="sm"
      icon={<Tag size={20} strokeWidth={1.6} />}
      title={ps.title}
      subtitle={ps.subtitle}
      footer={
        <>
          <Button onClick={props.onClose}>{t.common.cancel}</Button>
          <Button variant="primary" disabled={!valid} onClick={save}>
            {ps.save}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label className="block space-y-1.5">
          <span className="text-caption font-medium text-fg-2">{ps.name}</span>
          <input
            className="meta-input"
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
          <span className="block text-caption text-fg-4">
            {ps.folder} <span className="font-mono">{pack.folder}</span>
          </span>
        </label>
        <label className="block space-y-1.5">
          <span className="text-caption font-medium text-fg-2">{ps.revision}</span>
          <input
            className="meta-input"
            value={revision}
            inputMode="numeric"
            placeholder={ps.revisionPlaceholder}
            aria-invalid={!revisionValid}
            onChange={(event) => setRevision(event.target.value.replace(/[^\d]/g, ''))}
          />
          <span className="block text-caption text-fg-4">
            {ps.nextVersion(modpackVersion(revisionValid ? revisionValue : null, pack.build + 1))}
          </span>
        </label>
        <p className="text-caption text-fg-3">{ps.hint}</p>
        <button type="submit" hidden />
      </form>
    </FloatingWindow>
  );
}
