// «Было» или «стало» с подсветкой: удалённые слова — красным с зачёркиванием, добавленные —
// зелёным. Общая часть обычным текстом.
import { memo, useMemo } from 'react';
import { diffWords } from './word-diff';

export const DiffText = memo(function DiffText(props: {
  before: string;
  after: string;
  side: 'before' | 'after';
}) {
  const diff = useMemo(() => diffWords(props.before, props.after), [props.before, props.after]);
  return (
    <>
      {diff[props.side].map((part, index) =>
        part.op === 'same' ? (
          <span key={index}>{part.text}</span>
        ) : (
          <span key={index} className={part.op === 'added' ? 'diff-add' : 'diff-del'}>
            {part.text}
          </span>
        ),
      )}
    </>
  );
});
