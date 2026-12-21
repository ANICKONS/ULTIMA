// Что не так с разметкой перевода — по пунктам, как в «Проверке» редактора: «Плейсхолдеры —
// не хватает [2]», «LSTag — лишний тег «Огонь» — Tooltip и Type не переводятся». Элементы
// разметки — в цвете их подсветки в строках. Общий для редактора и экрана сборки.
import { Fragment, type ReactNode } from 'react';
import { useT } from '../../locales/i18n';
import { issueDetails, type IssueDetail } from './markup';

export function IssueLines(props: { original: string; translation: string }) {
  const t = useT();
  const checks = t.editor.checks;
  /** Элементы разметки — в цвете их подсветки в строках, через запятую. */
  const tokens = (kind: 'placeholder' | 'lstag' | 'break' | 'tag', items: readonly string[]) =>
    items.map((item, index) => (
      <Fragment key={`${item}-${index}`}>
        {index > 0 && ', '}
        <span className={`tok-${kind} check-token`}>{kind === 'lstag' ? `«${item}»` : item}</span>
      </Fragment>
    ));
  const lines = (detail: IssueDetail): ReactNode[] => {
    if (detail.code === 'breaks') {
      return [`${checks.inTranslation} ${checks.count(detail.actual, detail.expected)}`];
    }
    const kind =
      detail.code === 'placeholders' ? 'placeholder' : detail.code === 'lstag' ? 'lstag' : 'tag';
    const result: ReactNode[] = [];
    if (detail.missing.length > 0) {
      result.push(
        <>
          {checks.missingPrefix} {tokens(kind, detail.missing)}
        </>,
      );
    }
    if (detail.extra.length > 0) {
      result.push(
        detail.code === 'lstag' ? (
          <>
            {checks.lstagExtraPrefix} {tokens(kind, detail.extra)} {checks.lstagExtraNote}
          </>
        ) : (
          <>
            {checks.extraPrefix} {tokens(kind, detail.extra)}
          </>
        ),
      );
    }
    if (detail.code === 'lstag' && detail.empty.length > 0) {
      result.push(
        <>
          {checks.emptyPrefix} {tokens(kind, detail.empty)} {checks.emptyNote}
        </>,
      );
    }
    if (detail.code === 'lstag' && detail.closing !== null) {
      result.push(
        <>
          {checks.closingPrefix} <span className="tok-lstag check-token">{'</LSTag>'}</span>:{' '}
          {checks.count(detail.closing.actual, detail.closing.expected)}
        </>,
      );
    }
    return result;
  };
  return (
    <>
      {issueDetails(props.original, props.translation).map((detail) => (
        <span key={detail.code} className="check-line">
          <span className="check-code" data-kind={detail.code}>
            {checks.codes[detail.code]}
          </span>
          <span className="min-w-0 text-label text-fg-2">
            {lines(detail).map((line, index) => (
              <Fragment key={index}>
                {index > 0 && '; '}
                {line}
              </Fragment>
            ))}
          </span>
        </span>
      ))}
    </>
  );
}
