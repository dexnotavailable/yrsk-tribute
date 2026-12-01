/*
  The key to the chart: one flat row of three samples with their labels, on
  the step heading's baseline (SeatsStep places it). The same squares the seats use.
*/
import { useT } from '../../i18n';

export function Legend() {
  const t = useT();
  return (
    <ul className="map-legend">
      <li>
        <span className="map-legend__seat" data-look="free" aria-hidden="true" />
        {t('seats.legend.free')}
      </li>
      <li>
        <span className="map-legend__seat" data-look="yours" aria-hidden="true" />
        {t('seats.legend.yours')}
      </li>
      <li>
        <span className="map-legend__seat" data-look="taken" aria-hidden="true" />
        {t('seats.legend.taken')}
      </li>
    </ul>
  );
}
