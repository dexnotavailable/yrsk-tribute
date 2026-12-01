/*
  The note that says a request failed: what happened and what to do next, in
  the site's own words for the server's code. Each step places one where the
  failure belongs and names which waits it speaks for.
*/
import { useT, type MessageKey } from '../i18n';
import { dismissFailure, useBooking, type Busy } from './store';
import './FailureNote.css';

type Props = {
  /** Show failures that happened during these waits. */
  during: Busy[];
  /** Offered when trying again makes sense (the first load, the seat map). */
  onRetry?: () => void;
  className?: string;
};

export function FailureNote({ during, onRetry, className }: Props) {
  const t = useT();
  const { failure } = useBooking();
  if (!failure || !during.includes(failure.during)) return null;

  const { details } = failure;
  const values: Record<string, string | number> = {};
  if (Array.isArray(details.seats)) values.seats = (details.seats as string[]).join(', ');
  if (typeof details.max === 'number') values.max = details.max;
  if (typeof details.left === 'number') values.left = details.left;

  return (
    <div className={['failure', className].filter(Boolean).join(' ')} role="alert">
      <p className="failure__text">{t(`error.${failure.code}` as MessageKey, values)}</p>
      {onRetry ? (
        <button type="button" className="failure__action" onClick={onRetry}>
          {t('error.retry')}
        </button>
      ) : (
        <button type="button" className="failure__action" onClick={dismissFailure}>
          {t('error.dismiss')}
        </button>
      )}
    </div>
  );
}
