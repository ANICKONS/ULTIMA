// «Облачный ИИ»: модель для авто-перевода — сервис, адрес своего сервиса, ключ и модель.
// Ключ вводится один раз и уходит в main (шифрование Windows); сюда возвращается только
// «сохранён · ••••1a2b». Список моделей приходит от сервиса сам, как только есть адрес и ключ:
// это же проверка ключа. Модель выбирается из списка или вводится по имени.
import {
  Bot,
  Check,
  Cloud,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  CLOUD_PROVIDERS,
  cloudModel,
  cloudProvider,
  isAllowedCustomUrl,
  normalizeCustomUrl,
  type CloudProviderId,
} from '@shared/cloud';
import { updateSettings, useSettings } from '../../app/settings';
import { toast, toastError } from '../../app/toasts';
import { cx, ICON, ICON_SM } from '../../design/cx';
import { Button } from '../../design/primitives/Button';
import { Note, Segmented } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { useT } from '../../locales/i18n';
import { call, IpcError } from '../../platform/ipc';
import {
  forgetCloudModels,
  loadCloudModels,
  refreshCloud,
  saveCloudKey,
  useCloud,
} from '../cloud/cloud-store';
import { SettingRow } from './SettingRow';
import { lessonAnchor } from '../lessons/anchors';

const FIELD = 'mat-field h-9 px-3 text-body outline-none placeholder:text-fg-4';

export function CloudPage() {
  const t = useT();
  const tr = t.settings.cloud;
  const settings = useSettings();
  const cloud = settings.translation.cloud;
  const status = useCloud((state) => state.status);
  const provider = cloud.provider;
  const preset = cloudProvider(provider);
  const saved = status?.providers.find((item) => item.id === provider);
  const hasKey = saved?.hasKey === true;
  const custom = provider === 'custom';
  const canList =
    status !== null &&
    (!custom || isAllowedCustomUrl(cloud.customUrl)) &&
    (!preset.keyRequired || hasKey);

  useEffect(() => {
    void refreshCloud().catch((error: unknown) => toastError(error, t));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- проверка при открытии раздела

  const choose = (next: CloudProviderId) => {
    if (next === provider) return;
    void updateSettings({ translation: { cloud: { provider: next } } }).catch((error: unknown) =>
      toastError(error, t),
    );
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="mb-1 flex items-baseline justify-between gap-3">
          <h4 className="text-overline font-semibold text-fg-2 uppercase">{tr.service}</h4>
          <p className="text-caption text-fg-3">{tr.serviceHint}</p>
        </div>
        <Segmented
          value={provider}
          label={tr.service}
          className="w-full"
          lesson="cloud.service"
          options={CLOUD_PROVIDERS.map((item) => ({
            value: item.id,
            label: tr.providers[item.id],
          }))}
          onChange={choose}
        />
        <div className="mat-plate flex items-start gap-4 rounded-plate px-4 py-3.5">
          <span className="squircle mat-raised size-9 text-fg-2">
            {custom ? <Server {...ICON} /> : <Cloud {...ICON} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-body font-semibold text-fg">{tr.names[provider]}</p>
            <p className="mt-0.5 text-label text-fg-2">{tr.blurbs[provider]}</p>
          </div>
          {preset.keyUrl !== null && (
            <Button
              size="sm"
              variant="secondary"
              icon={<ExternalLink {...ICON_SM} />}
              onClick={() =>
                void call('app:openExternal', { url: preset.keyUrl ?? '' }).catch(
                  (error: unknown) => toastError(error, t),
                )
              }
            >
              {tr.getKey}
            </Button>
          )}
        </div>

        {custom && <UrlRow key={cloud.customUrl} value={cloud.customUrl} />}
        <KeyRow
          key={`key-${provider}`}
          provider={provider}
          hasKey={hasKey}
          hint={saved?.hint ?? null}
          encryption={status?.encryption !== false}
        />
        <ModelRow
          key={`model-${provider}-${cloud.models[provider]}`}
          provider={provider}
          canList={canList}
          hasKey={hasKey}
        />
        <Note icon={<ShieldCheck {...ICON_SM} />}>{tr.privacy}</Note>
      </section>
    </div>
  );
}

/** Ключ: сохранён ли (4 последних знака), ввести или заменить, удалить. */
function KeyRow(props: {
  provider: CloudProviderId;
  hasKey: boolean;
  hint: string | null;
  encryption: boolean;
}) {
  const t = useT();
  const tr = t.settings.cloud;
  const required = cloudProvider(props.provider).keyRequired;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!confirm) return undefined;
    const timer = setTimeout(() => setConfirm(false), 3000);
    return () => clearTimeout(timer);
  }, [confirm]);

  const trimmed = value.trim();
  const valid = trimmed.length >= 8 && /^[\x21-\x7e]+$/.test(trimmed);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    void saveCloudKey(props.provider, trimmed)
      .then(() => {
        // Ключ не держим в памяти страницы дольше, чем нужно.
        setValue('');
        setEditing(false);
        toast({ tone: 'success', title: tr.keySavedToast });
      })
      .catch((error: unknown) => toastError(error, t))
      .finally(() => setSaving(false));
  };

  const hint = !props.encryption
    ? tr.noEncryption
    : props.hasKey && props.hint !== null
      ? tr.keySaved(props.hint)
      : required
        ? tr.keyMissing
        : tr.keyOptional;

  if (editing) {
    return (
      <form
        className="mat-plate flex items-center gap-3 rounded-plate px-4 py-3"
        {...lessonAnchor('cloud.key')}
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            setValue('');
            setEditing(false);
          }
        }}
      >
        <span className="squircle mat-raised size-9 flex-none text-fg-2">
          <KeyRound {...ICON} />
        </span>
        <input
          type="password"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={value}
          maxLength={512}
          onChange={(event) => setValue(event.target.value)}
          placeholder={tr.keyPlaceholder}
          aria-label={tr.key}
          className={cx(FIELD, 'min-w-0 flex-1')}
        />
        <Button
          type="submit"
          variant="tinted"
          tone="success"
          icon={<Check {...ICON_SM} />}
          loading={saving}
          disabled={!valid}
        >
          {tr.keySave}
        </Button>
        <IconButton
          label={tr.keyCancel}
          icon={<X {...ICON_SM} />}
          onClick={() => {
            setValue('');
            setEditing(false);
          }}
        />
      </form>
    );
  }

  return (
    <SettingRow icon={<KeyRound {...ICON} />} title={tr.key} hint={hint} lesson="cloud.key">
      <span className="flex items-center gap-2">
        <Button
          size="sm"
          variant={props.hasKey ? 'secondary' : 'tinted'}
          tone={props.hasKey ? 'neutral' : 'ai'}
          disabled={!props.encryption}
          onClick={() => setEditing(true)}
        >
          {props.hasKey ? tr.keyReplace : tr.keyEnter}
        </Button>
        {props.hasKey && (
          <IconButton
            size="sm"
            tone={confirm ? 'danger' : 'neutral'}
            label={confirm ? tr.keyRemoveConfirm : tr.keyRemove}
            icon={<Trash2 {...ICON_SM} />}
            onClick={() => {
              if (!confirm) {
                setConfirm(true);
                return;
              }
              setConfirm(false);
              void saveCloudKey(props.provider, null).catch((error: unknown) =>
                toastError(error, t),
              );
            }}
          />
        )}
      </span>
    </SettingRow>
  );
}

/**
 * Адрес своего сервиса (base URL): сохраняется по Enter или при уходе из поля, если он допустим.
 * Вставленный целиком `…/v1/chat/completions` сокращается до `…/v1`.
 */
function UrlRow(props: { value: string }) {
  const t = useT();
  const tr = t.settings.cloud;
  // Сохранённый адрес сменился — компонент пересоздаётся (key у родителя).
  const [value, setValue] = useState(props.value);
  const next = normalizeCustomUrl(value);
  const valid = next === '' || isAllowedCustomUrl(next);
  const save = () => {
    if (!valid || next === props.value) return;
    void updateSettings({ translation: { cloud: { customUrl: next } } })
      .then(() => forgetCloudModels('custom'))
      .catch((error: unknown) => toastError(error, t));
  };
  return (
    <SettingRow
      icon={<Link2 {...ICON} />}
      title={tr.url}
      lesson="cloud.url"
      hint={!valid ? tr.urlInvalid : next === '' ? tr.urlEmpty : tr.urlHint}
    >
      <input
        value={value}
        maxLength={500}
        spellCheck={false}
        placeholder={tr.urlPlaceholder}
        onChange={(event) => setValue(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save();
        }}
        aria-label={tr.url}
        aria-invalid={!valid || undefined}
        className={cx(FIELD, 'w-72', !valid && 'text-warning')}
      />
    </SettingRow>
  );
}

/**
 * Модель: имя (своё или по умолчанию) и под ним список моделей сервиса. Список грузится сам,
 * когда есть адрес и ключ; ввод в поле его фильтрует, нажатие на модель выбирает её.
 */
function ModelRow(props: { provider: CloudProviderId; canList: boolean; hasKey: boolean }) {
  const t = useT();
  const tr = t.settings.cloud;
  const settings = useSettings();
  const models = settings.translation.cloud.models;
  const chosen = models[props.provider];
  const fallback = cloudProvider(props.provider).defaultModel;
  const list = useCloud((state) => state.models[props.provider]);
  const loading = useCloud((state) => state.loading[props.provider] === true);
  const failed = useCloud((state) => state.failed[props.provider]);
  // Сохранённая модель сменилась — компонент пересоздаётся (key у родителя).
  const [value, setValue] = useState(chosen);
  const input = useRef<HTMLInputElement>(null);
  const listbox = useRef<HTMLDivElement>(null);

  // Раз за сеанс и после смены ключа или адреса; не загрузился — до кнопки обновления.
  useEffect(() => {
    if (!props.canList || list !== undefined || failed !== undefined) return;
    void loadCloudModels(props.provider).catch(() => undefined);
  }, [props.canList, props.provider, list, failed]);

  // Выбранная модель — посередине списка.
  useLayoutEffect(() => {
    const box = listbox.current;
    const item = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (box && item) box.scrollTop = item.offsetTop - (box.clientHeight - item.offsetHeight) / 2;
  }, [list]);

  const save = (next: string) => {
    const name = next.trim();
    if (name === chosen) return;
    // Модели всех сервисов одним объектом: патч заменяет `models` целиком.
    void updateSettings({
      translation: { cloud: { models: { ...models, [props.provider]: name } } },
    }).catch((error: unknown) => toastError(error, t));
  };
  const load = () =>
    void loadCloudModels(props.provider)
      .then((found) => toast({ tone: 'success', title: tr.modelsLoaded(found.length) }))
      .catch((error: unknown) => {
        const reason = error instanceof IpcError ? error.details?.reason : undefined;
        if (reason === 'auth' && !props.hasKey) toast({ tone: 'warning', title: tr.keyNeeded });
        else if (reason === 'auth')
          toast({ tone: 'danger', title: tr.keyRejected, message: tr.keyRejectedText });
        else if (reason === 'no-list') toast({ tone: 'warning', title: tr.noList });
        else toastError(error, t);
      });

  const effective = cloudModel(models, props.provider);
  const problem =
    failed === undefined
      ? null
      : failed === 'auth'
        ? props.hasKey
          ? tr.keyRejected
          : tr.keyNeeded
        : failed === 'no-list'
          ? tr.noList
          : tr.modelsFailed;
  const hint = loading
    ? tr.modelsLoading
    : problem !== null
      ? problem
      : chosen !== ''
        ? tr.modelChosen(list === undefined ? null : list.length)
        : fallback !== ''
          ? tr.modelDefault(fallback)
          : list !== undefined
            ? tr.modelPick
            : tr.modelNone;

  // Пока имя в поле не трогали, виден весь список; ввод — фильтр по части имени.
  const query = value.trim() === chosen ? '' : value.trim().toLowerCase();
  const shown =
    list === undefined || query === ''
      ? (list ?? [])
      : list.filter((name) => name.toLowerCase().includes(query));

  // Стрелки: из поля — в список, по списку, с первой модели — обратно в поле.
  const move = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = [
      ...(listbox.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []),
    ];
    if (items.length === 0) return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (at === -1) {
      (items.find((item) => item.getAttribute('aria-selected') === 'true') ?? items[0])?.focus();
      return;
    }
    if (event.key === 'ArrowUp' && at === 0) input.current?.focus();
    else items[Math.min(items.length - 1, event.key === 'ArrowDown' ? at + 1 : at - 1)]?.focus();
  };

  return (
    <div className="mat-plate rounded-plate" {...lessonAnchor('cloud.model')}>
      <div className="flex items-center gap-4 px-4 py-3.5">
        <span className="squircle mat-raised size-9 text-fg-2">
          <Bot {...ICON} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-fg">{tr.model}</p>
          <p className={cx('mt-0.5 text-label', problem !== null ? 'text-warning' : 'text-fg-3')}>
            {hint}
          </p>
        </div>
        <span className="flex flex-none items-center gap-2">
          <input
            ref={input}
            value={value}
            maxLength={200}
            spellCheck={false}
            placeholder={fallback === '' ? tr.modelPlaceholder : fallback}
            onChange={(event) => setValue(event.target.value)}
            onBlur={(event) => {
              // Ушли в список моделей — выбор там, а не по полю.
              if (listbox.current?.contains(event.relatedTarget as Node | null) === true) return;
              save(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') save(event.currentTarget.value);
              else move(event);
            }}
            aria-label={tr.model}
            className={cx(FIELD, 'w-64', effective === '' && 'placeholder:text-warning')}
          />
          <IconButton
            size="sm"
            label={tr.modelsLoad}
            icon={<RefreshCw {...ICON_SM} />}
            loading={loading}
            disabled={!props.canList}
            onClick={load}
          />
        </span>
      </div>
      {list !== undefined && list.length > 0 && (
        <div
          ref={listbox}
          role="listbox"
          aria-label={tr.models}
          className="relative max-h-56 overflow-y-auto border-t border-line-subtle p-1.5"
          onKeyDown={move}
        >
          {shown.length === 0 ? (
            <p className="px-2.5 py-2 text-label text-fg-3">{tr.modelsNoMatch}</p>
          ) : (
            shown.map((name) => (
              <button
                key={name}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={name === effective}
                className="cloud-model"
                onClick={() => {
                  setValue(name);
                  save(name);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {name === effective && <Check {...ICON_SM} />}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
