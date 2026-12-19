// Реплика Искры с разметкой (rich-text.ts): важное — жирным и цветом, название кнопки — как
// маленькая кнопка, значок Искры — как кнопка в заголовке, перевод строки — новый абзац.
import { Fragment, type ReactNode } from 'react';
import { Iskra } from '../../design/primitives/Iskra';
import { parseRich } from './rich-text';

/** `count` — сколько символов уже напечатано (по умолчанию все). */
export function RichText(props: { text: string; count?: number }) {
  let left = props.count ?? Number.POSITIVE_INFINITY;
  const nodes: ReactNode[] = [];
  parseRich(props.text).forEach((part, index) => {
    if (left <= 0) return;
    if (part.kind === 'iskra') {
      left -= 1;
      nodes.push(
        <span key={index} className="lesson-key">
          <Iskra size={16} bare />
        </span>,
      );
      return;
    }
    if (part.kind === 'break') {
      left -= 1;
      nodes.push(<span key={index} className="lesson-break" aria-hidden />);
      return;
    }
    const shown = part.text.slice(0, left);
    left -= shown.length;
    nodes.push(
      part.kind === 'button' ? (
        <span key={index} className="lesson-btn">
          {shown}
        </span>
      ) : part.strong ? (
        <strong key={index} className="lesson-strong">
          {shown}
        </strong>
      ) : (
        <Fragment key={index}>{shown}</Fragment>
      ),
    );
  });
  return <>{nodes}</>;
}
