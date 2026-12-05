/*
  Detects mobile social in-app browsers (Facebook, Messenger, Instagram, Zalo, LINE, TikTok)
  where Google sign-in is blocked by Google's disallowed_useragent policy.
  TikTok identifies itself as `musical_ly`, `BytedanceWebview` or `TikTok` depending on version and region.
*/
const IN_APP_BROWSER_RE = /FBAN|FBAV|FB_IAB|Instagram|Zalo|Line\/|musical_ly|BytedanceWebview|TikTok/i;

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return IN_APP_BROWSER_RE.test(navigator.userAgent || '');
}
