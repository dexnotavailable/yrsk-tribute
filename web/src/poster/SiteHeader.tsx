import { Link } from 'wouter';
import { LangSwitch } from '../components/LangSwitch';
import { LogoMark } from '../components/LogoMark';
import { SpeakerButton } from '../components/SpeakerButton';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { useSession } from '../state/session';
import { useWide } from './hooks';
import './SiteHeader.css';

export type SiteHeaderProps =
  | { variant: 'poster' }
  | { variant: 'page'; arrival: 'none'; play: boolean };

export function SiteHeader({ variant }: SiteHeaderProps) {
  const translate = useT();
  const session = useSession();
  const wide = useWide();
  const page = variant === 'page';
  const account = (
    <Link href={session.user ? ROUTES.tickets : ROUTES.login} className="site-header__login">
      {translate(session.user ? 'header.tickets' : 'header.login')}
    </Link>
  );

  return (
    <header
      className={`site-header site-header--${variant}${wide ? ' on-night' : ''}`}
      data-look={wide ? 'black' : 'paper'}
    >
      <div className="site-header__left">
        {page ? (
          <Link href={ROUTES.home} className="site-header__home" aria-label={translate('header.home')}>
            <LogoMark tone={wide ? 'paper' : 'ink'} className="site-header__mark" />
          </Link>
        ) : account}
      </div>

      <div className="site-header__right">
        {page ? account : null}
        <LangSwitch ground={wide ? 'dark' : 'light'} />
        <SpeakerButton />
      </div>
    </header>
  );
}
