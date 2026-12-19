// Подпись «Искра» над её репликой: значок-пилюля в цвете обучения. Отделяет имя от текста,
// чтобы оно не читалось как начало фразы.
import { Iskra } from '../../design/primitives/Iskra';
import { useT } from '../../locales/i18n';

export function IskraTag() {
  const t = useT();
  return (
    <span className="iskra-tag">
      <Iskra size={12} bare />
      {t.lessons.iskra}
    </span>
  );
}
