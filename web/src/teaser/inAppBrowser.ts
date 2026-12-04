/*
  Detects mobile social in-app browsers (Facebook, Messenger, Instagram, Zalo, LINE)
  where Google OAuth / GIS popups are blocked by Google's disallowed_useragent policy.
*/
const IN_APP_BROWSER_RE = /FBAN|FBAV|FB_IAB|Instagram|Zalo|Line\//i;

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return IN_APP_BROWSER_RE.test(navigator.userAgent || '');
}
