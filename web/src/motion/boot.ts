/*
  Hand-off from the boot screen in index.html to the first painted page.
  Instead of vanishing in one frame, the boot screen fades out (its own CSS
  in index.html, class `is-leaving`) and is then removed. Calling it twice,
  or after another page already removed the boot screen, is harmless.
*/
const BOOT_FADE_MS = 320; // keep in step with #boot.is-leaving in index.html

export function dismissBoot(): void {
  if (typeof document === 'undefined') return;
  const boot = document.getElementById('boot');
  if (!boot || boot.classList.contains('is-leaving')) return;
  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (lessMotion) {
    boot.remove();
    return;
  }
  boot.classList.add('is-leaving');
  window.setTimeout(() => boot.remove(), BOOT_FADE_MS + 40);
}
