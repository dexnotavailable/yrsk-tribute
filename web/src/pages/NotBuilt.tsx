/*
  A plain page for addresses that exist but are not built yet (booking, my
  tickets, log in). It also shows that a direct link skips the opening.
*/
import { useEffect } from 'react';
import { SiteHeader } from '../poster/SiteHeader';
import { Button } from '../components/Button';
import { useT, type MessageKey } from '../i18n';
import { ROUTES } from '../data/event';
import './NotBuilt.css';

export function NotBuilt({ message }: { message: MessageKey }) {
  const t = useT();
  useEffect(() => {
    document.getElementById('boot')?.remove();
  }, []);
  return (
    <>
      <SiteHeader arrival="none" play variant="page" />
      <main className="not-built">
        <p className="soft not-built__line">{t(message)}</p>
        <Button href={ROUTES.home}>{t('stub.back')}</Button>
      </main>
    </>
  );
}
