// «Было» или «стало» с подсветкой: удалённые слова — красным с зачёркиванием, добавленные —
// зелёным, разметка игры (теги, плейсхолдеры) — своими цветами, как в строках. Тег — один
// токен разницы, поэтому кусок разницы никогда не режет тег пополам.
import { memo, useMemo } from 'react';
import { Highlighted } from '../../editor/StringRow';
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
          <Highlighted key={index} text={part.text} query="" />
        ) : (
          <span key={index} className={part.op === 'added' ? 'diff-add' : 'diff-del'}>
            <Highlighted text={part.text} query="" />
          </span>
        ),
      )}
    </>
  );
});
