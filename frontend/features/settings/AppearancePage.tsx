// Стиль оформления. Миниатюры собраны из тех же материалов, что и интерфейс, внутри
// обёртки со своим data-theme: рецепт темы не дублируется вручную (в v2 миниатюры
// рисовались отдельными цветами и разошлись с темой).
import { Check, ImageIcon, Sparkles } from 'lucide-react';
import type { Theme } from '@shared/settings';
import { updateSettings, useSettings } from '../../app/settings';
import { toastError } from '../../app/toasts';
import { GAME_PLUGINS } from '../../games/registry';
import { cx, ICON } from '../../design/cx';
import { Segmented, Switch } from '../../design/primitives/Controls';
import { useT } from '../../locales/i18n';
import { SettingRow } from './SettingRow';

export function AppearancePage() {
  const t = useT();
  const settings = useSettings();
  const fail = (error: unknown) => toastError(error, t);
  const themes: { id: Theme; title: string; hint: string }[] = [
    { id: 'minimal', title: t.settings.themes.minimal, hint: t.settings.themes.minimalHint },
    { id: 'glass', title: t.settings.themes.glass, hint: t.settings.themes.glassHint },
  ];

  return (
    <div className="space-y-6">
      <section>
        <div role="radiogroup" aria-label={t.settings.theme} className="grid grid-cols-2 gap-3">
          {themes.map((theme) => {
            const selected = settings.appearance.theme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => void updateSettings({ appearance: { theme: theme.id } }).catch(fail)}
                className={cx(
                  'group rounded-[18px] p-1.5 text-left ring-1 transition-[box-shadow,background-color] duration-300',
                  selected
                    ? 'bg-white/6 ring-white/60'
                    : 'ring-line hover:bg-white/4 hover:ring-line-strong',
                )}
              >
                <ThemePreview
                  theme={theme.id}
                  sceneArt={theme.id === 'glass' && settings.appearance.sceneArt}
                />
                <span className="flex items-start gap-2.5 px-2.5 pt-3 pb-2">
                  <span
                    className={cx(
                      'mt-0.5 grid size-4 flex-none place-items-center rounded-full border transition-colors',
                      selected ? 'border-white bg-white text-black' : 'border-line-strong',
                    )}
                  >
                    {selected && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span>
                    <span className="block text-body font-semibold text-fg">{theme.title}</span>
                    <span className="block text-label text-fg-3">{theme.hint}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {/* Настройка стекла раскрывается под карточками, только когда выбрано стекло. */}
        {/* Прозрачность — у самой матовой строки, а не у обёртки (правило матовых панелей). */}
        <div
          className={cx(
            'grid transition-[grid-template-rows,margin] duration-(--dur-slow) ease-enter',
            settings.appearance.theme === 'glass' ? 'mt-3 grid-rows-[1fr]' : 'mt-0 grid-rows-[0fr]',
          )}
          inert={settings.appearance.theme !== 'glass'}
        >
          <div className="min-h-0 overflow-hidden">
            <SettingRow
              className={cx(
                'transition-opacity duration-(--dur-slow)',
                settings.appearance.theme === 'glass' ? 'opacity-100' : 'opacity-0',
              )}
              icon={<ImageIcon {...ICON} />}
              title={t.settings.sceneArt}
              hint={t.settings.sceneArtHint}
            >
              <Switch
                label={t.settings.sceneArt}
                checked={settings.appearance.sceneArt}
                onChange={(sceneArt) =>
                  void updateSettings({ appearance: { sceneArt } }).catch(fail)
                }
              />
            </SettingRow>
          </div>
        </div>
      </section>
      <SettingRow
        icon={<Sparkles {...ICON} />}
        title={t.settings.motion}
        hint={t.settings.motionHint}
      >
        <Segmented
          label={t.settings.motion}
          value={settings.appearance.motion}
          onChange={(motion) => void updateSettings({ appearance: { motion } }).catch(fail)}
          options={[
            { value: 'full', label: t.settings.motionLevels.full },
            { value: 'reduced', label: t.settings.motionLevels.reduced },
          ]}
        />
      </SettingRow>
    </div>
  );
}

/** Миниатюра приложения в заданной теме: настоящие материалы, уменьшенные пропорции. */
function ThemePreview({ theme, sceneArt }: { theme: Theme; sceneArt: boolean }) {
  const art = GAME_PLUGINS.bg3.art;
  return (
    <div
      data-theme={theme}
      className="relative aspect-[16/10] overflow-hidden rounded-xl"
      aria-hidden
      style={{
        background:
          theme === 'glass'
            ? 'radial-gradient(120% 75% at 50% -18%, rgb(255 255 255 / 0.08), transparent 60%), linear-gradient(to bottom, rgb(22 22 27), rgb(11 11 14))'
            : 'rgb(11 11 13)',
      }}
    >
      {theme === 'glass' && (
        <>
          <img
            src={art.scene}
            alt=""
            className={cx(
              'absolute inset-0 size-full scale-110 object-cover transition-opacity duration-500',
              sceneArt ? 'opacity-50' : 'opacity-0',
            )}
          />
          <div
            className={cx(
              'absolute inset-0 transition-opacity duration-500',
              sceneArt
                ? 'bg-[radial-gradient(60%_70%_at_10%_0%,rgb(214_150_72/0.25),transparent_70%)]'
                : 'bg-[radial-gradient(60%_70%_at_10%_0%,rgb(255_255_255/0.06),transparent_70%)]',
            )}
          />
        </>
      )}
      <div className="mat-chrome absolute inset-x-0 top-0 h-[9%] border-b" />
      <div className="absolute inset-x-[6%] top-[16%] flex items-end gap-[4%]">
        <div className="aspect-[2/3] w-[16%] overflow-hidden rounded-[4px] shadow-[0_6px_14px_rgb(0_0_0/0.6)]">
          <img src={art.poster} alt="" className="size-full object-cover" />
        </div>
        <div className="flex-1 space-y-[6%] pb-[2%]">
          <div className="h-1.5 w-1/3 rounded-full bg-white/25" />
          <div className="h-2.5 w-2/3 rounded-full bg-white/70" />
        </div>
      </div>
      <div className="absolute inset-x-[6%] bottom-[8%] grid grid-cols-3 gap-[4%]">
        {[0.8, 0.45, 1].map((value) => (
          <div
            key={value}
            className="mat-plate !rounded-[7px] p-[8%]"
            style={{ aspectRatio: '1.15' }}
          >
            <div className="mat-raised mb-[16%] size-[26%] rounded-[4px]" />
            <div className="mb-[10%] h-1 w-3/4 rounded-full bg-white/45" />
            <div className="mt-[22%] h-[3px] rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-white/70"
                style={{ width: `${value * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
