// Ошибка рендера не оставляет пустое окно (в 1.x не было ни одного Error Boundary):
// показывается экран восстановления, ошибка уходит в лог main-процесса.
import { TriangleAlert } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../design/primitives/Button';
import { useT } from '../locales/i18n';
import { call } from '../platform/ipc';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    void call('log:write', {
      level: 'error',
      message: `Render error: ${error.message}`.slice(0, 2000),
      details: `${error.stack ?? ''}\n${info.componentStack ?? ''}`.slice(0, 8000),
    }).catch(() => undefined);
  }

  override componentDidUpdate(previous: { resetKey?: string }): void {
    if (this.state.error !== null && previous.resetKey !== this.props.resetKey)
      this.setState({ error: null });
  }

  override render(): ReactNode {
    if (this.state.error === null) return this.props.children;
    return <CrashScreen onReset={() => this.setState({ error: null })} />;
  }
}

function CrashScreen({ onReset }: { onReset: () => void }) {
  const t = useT();
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="mat-plate flex max-w-md flex-col items-center p-8 text-center">
        <span className="squircle mb-4 size-14 bg-danger/12 text-danger">
          <TriangleAlert size={26} strokeWidth={1.6} />
        </span>
        <h2 className="text-heading font-semibold">{t.crash.title}</h2>
        <p className="mt-2 text-body text-fg-3">{t.crash.text}</p>
        <Button variant="primary" className="mt-6" onClick={onReset}>
          {t.crash.reload}
        </Button>
      </div>
    </div>
  );
}
