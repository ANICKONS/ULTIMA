// Маячки новых функций (beacons.ts): точка у элемента и карточка по нажатию на неё. Пока идёт
// урок, маячков нет. Поверх окна видны только маячки самого окна.
import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSettings } from '../../app/settings';
import { ICON } from '../../design/cx';
import { useModalCount } from '../../design/layers/layers';
import { Button } from '../../design/primitives/Button';
import { useT } from '../../locales/i18n';
import { findAnchor } from './anchors';
import {
  BEACONS,
  markBeaconSeen,
  useVersions,
  visibleBeacons,
  type BeaconDefinition,
  type BeaconId,
} from './beacons';
import type { Box } from './placement';
import { useLessons } from './lesson-store';

const DOT = 10;
const CARD_WIDTH = 300;
const MARGIN = 12;

export function BeaconLayer() {
  const settings = useSettings();
  const versions = useVersions();
  const teaching = useLessons((state) => state.session !== null);
  const list =
    versions === null
      ? []
      : visibleBeacons(BEACONS, versions.previous, versions.current, settings.onboarding.beacons);
  if (list.length === 0 || teaching) return null;
  return <Beacons beacons={list} />;
}

function Beacons(props: { beacons: readonly BeaconDefinition[] }) {
  const t = useT();
  const modals = useModalCount();
  const [boxes, setBoxes] = useState<Partial<Record<BeaconId, Box>>>({});
  const [open, setOpen] = useState<BeaconId | null>(null);

  // Где элементы маячков: каждый кадр, как у уроков. Под окном элемент не виден.
  useEffect(() => {
    let frame = 0;
    let last = '';
    const tick = () => {
      const next: Partial<Record<BeaconId, Box>> = {};
      for (const beacon of props.beacons) {
        const element = findAnchor(beacon.anchor);
        if (element === null) continue;
        const layer = element.closest('.window-layer');
        if (modals > 0 && (layer === null || layer.hasAttribute('data-covered'))) continue;
        const rect = element.getBoundingClientRect();
        next[beacon.id] = {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        };
      }
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        setBoxes(next);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [props.beacons, modals]);

  // Нажали сам новый элемент — маячок своё сделал.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      for (const beacon of props.beacons) {
        if (target?.closest(`[data-lesson="${beacon.anchor}"]`) != null) markBeaconSeen(beacon.id);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [props.beacons]);

  const openBox = open === null ? undefined : boxes[open];
  return createPortal(
    <>
      {props.beacons.map((beacon) => {
        const box = boxes[beacon.id];
        if (box === undefined) return null;
        return (
          <button
            key={beacon.id}
            type="button"
            className="beacon"
            aria-label={`${t.lessons.beaconNew}: ${t.lessons.beacons[beacon.id]?.title ?? ''}`}
            style={{ left: box.left + box.width - DOT / 2 - 2, top: box.top - DOT / 2 + 2 }}
            onClick={() => setOpen(open === beacon.id ? null : beacon.id)}
          />
        );
      })}
      {open !== null && openBox !== undefined && (
        <div
          role="dialog"
          aria-label={t.lessons.beacons[open]?.title ?? ''}
          className="beacon-card mat-popover settle-in"
          style={{
            left: Math.min(
              window.innerWidth - CARD_WIDTH - MARGIN,
              Math.max(MARGIN, openBox.left + openBox.width - CARD_WIDTH / 2),
            ),
            top: openBox.top + openBox.height + 10,
            width: CARD_WIDTH,
          }}
        >
          <div className="flex items-start gap-3">
            <span className="squircle mat-raised size-9 flex-none text-ai">
              <Sparkles {...ICON} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="caps text-fg-3">{t.lessons.beaconNew}</p>
              <p className="mt-0.5 text-body font-semibold text-fg">
                {t.lessons.beacons[open]?.title ?? ''}
              </p>
              <p className="mt-0.5 text-label text-fg-2">{t.lessons.beacons[open]?.text ?? ''}</p>
            </div>
          </div>
          <div className="mt-3 flex justify-end">
            <Button
              size="sm"
              variant="tinted"
              tone="ai"
              onClick={() => {
                markBeaconSeen(open);
                setOpen(null);
              }}
            >
              {t.lessons.beaconGotIt}
            </Button>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
