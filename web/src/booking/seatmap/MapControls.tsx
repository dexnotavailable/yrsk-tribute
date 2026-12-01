/*
  Plus, minus and "the whole hall": three flat 44 px squares joined in one
  column with hairlines between them, like a map control, in the map's
  bottom-right corner.
*/
import { useT } from '../../i18n';

type Props = { onZoomIn: () => void; onZoomOut: () => void; onReset: () => void };

export function MapControls({ onZoomIn, onZoomOut, onReset }: Props) {
  const t = useT();
  return (
    <div className="map-controls">
      <button type="button" className="map-btn" aria-label={t('seats.zoom_in')} title={t('seats.zoom_in')} onClick={onZoomIn}>
        <span className="map-btn__face">
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="M10 4.5v11M4.5 10h11" />
          </svg>
        </span>
      </button>
      <button type="button" className="map-btn" aria-label={t('seats.zoom_out')} title={t('seats.zoom_out')} onClick={onZoomOut}>
        <span className="map-btn__face">
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="M4.5 10h11" />
          </svg>
        </span>
      </button>
      <button type="button" className="map-btn map-btn--reset" aria-label={t('seats.reset')} title={t('seats.reset')} onClick={onReset}>
        <span className="map-btn__face">
          {/* Four frame corners: show the whole hall. */}
          <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />
          </svg>
        </span>
      </button>
    </div>
  );
}
