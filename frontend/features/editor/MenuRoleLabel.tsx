// Подпись строки меню настроек над оригиналом: что это за поле («Настройка · название»). У поля
// без кода перевода в файле меню мода (`MenuPlace.noHandle`) перед подписью — значок с
// пояснением; у переведённой такой строки он янтарный: из-за неё пак не виден в списке модов
// игры. Общая у редактора и экрана сборки.
import { Link2Off } from 'lucide-react';
import type { MenuPlace } from '@shared/mod-menu';
import { Tooltip } from '../../design/primitives/Tooltip';
import { useT } from '../../locales/i18n';

export function MenuRoleLabel(props: {
  place: MenuPlace;
  /** Подпись (имя элемента — в переводе, если его перевели). */
  label: string;
  /** Подпись в оригинале — во всплывающей подсказке. */
  title: string;
  translated: boolean;
}) {
  const t = useT();
  const role = (
    <span className="row-menu-role" title={props.title}>
      {props.label}
    </span>
  );
  if (props.place.noHandle !== true) return role;
  return (
    <span className="row-menu-line">
      <Tooltip label={t.menu.noHandle.row}>
        <Link2Off
          size={11}
          strokeWidth={2.2}
          className="row-menu-flag"
          data-on={props.translated || undefined}
          role="img"
          aria-label={t.menu.noHandle.row}
        />
      </Tooltip>
      {role}
    </span>
  );
}
