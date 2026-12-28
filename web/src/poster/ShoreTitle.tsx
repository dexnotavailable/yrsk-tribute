import { TitleLockup } from '../components/TitleLockup';
import { useT } from '../i18n';
import './ShoreTitle.css';

export function ShoreTitle() {
  const translate = useT();
  return (
    <div className="shore-title" lang="en">
      <div className="shore-title__mark" aria-hidden="true">
        <TitleLockup instant />
      </div>
      <h1 id="poster-title" className="shore-title__name">
        <span className="sr-only">{translate('poster.kicker')} </span>
        {translate('poster.title')}
      </h1>
    </div>
  );
}
