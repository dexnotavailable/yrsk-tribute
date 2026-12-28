/*
  One tier, as a flat panel (theme 3): Cloud, a hairline frame, square corners.

  Top to bottom, every element on the panel's left padding: the name, the
  price, the perks, the state (tickets left with a thin bar, the next price
  step, when a waiting tier opens, or sold out / ended), and the counter.
  On wide screens the panels sit in one grid with shared rows (CSS subgrid),
  so names, prices and counters line up across all of them.

  VIP is marked by a 2 px Ink rule across the top edge, nothing louder. A
  panel with tickets in the basket gets a 2 px Ink frame, and the count cell
  turns Marker ("yours"). Nothing lifts, sways or hops.
*/
import { isPending, useLang, useT } from '../i18n';
import type { Tier } from '../api';
import type { Lang } from '../state/prefs';
import { formatVnd, pick } from './format';
import './TierCard.css';

type Props = {
  tier: Tier;
  /** Every tier, to name the one this waits for. */
  tiers: Tier[];
  count: number;
  /** How many more can be added right now (store's roomLeft). */
  room: number;
  onSet: (n: number) => void;
};

const TZ = 'Asia/Ho_Chi_Minh';

/** "29 tháng 3" / "29 March", with "20:00" in front or behind when asked. In Vietnam time. */
function vnDate(iso: string, lang: Lang, withTime: boolean): string {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    day: 'numeric',
    month: lang === 'vi' ? 'numeric' : 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const time = `${get('hour')}:${get('minute')}`;
  if (lang === 'vi') {
    const day = `${Number(get('day'))} tháng ${Number(get('month'))}`;
    return withTime ? `${time}, ${day}` : day;
  }
  const day = `${Number(get('day'))} ${get('month')}`;
  return withTime ? `${day}, ${time}` : day;
}

/** A thin, even tick: two straight strokes. */
function Tick() {
  return (
    <svg className="tiercard__tick" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <path d="M2 7.5l3.2 3L12 3.5" />
    </svg>
  );
}

export function TierCard({ tier, tiers, count, room, onSet }: Props) {
  const t = useT();
  const lang = useLang();
  const name = pick(tier.name, lang);

  const perks = tier.perks[lang]?.length ? tier.perks[lang] : tier.perks.vi;
  const realPerks = perks.filter((perk) => !isPending(perk));
  const gap = perks.find((perk) => isPending(perk));

  const waitsFor = tier.opensAfter ? tiers.find((other) => other.id === tier.opensAfter) : undefined;
  const onSale = tier.status === 'on_sale';
  const showLeft = onSale && typeof tier.left === 'number' && typeof tier.quantity === 'number' && tier.quantity > 0;
  const leftShare = showLeft ? Math.max(0, Math.min(1, (tier.left as number) / (tier.quantity as number))) : 0;
  const ebActive = Boolean(onSale && tier.ebActive && typeof tier.basePriceVnd === 'number' && tier.basePriceVnd > tier.priceVnd);
  const hasEbCap = Boolean(onSale && typeof tier.ebCap === 'number' && tier.ebCap > 0 && typeof tier.ebLeft === 'number');
  const showEbSubcap = Boolean(hasEbCap && (tier.ebLeft as number) > 0);
  const showEbSoldOut = Boolean(hasEbCap && (tier.ebLeft as number) === 0 && (tier.ebPoolLeft ?? 0) > 0);
  const ebShare = showEbSubcap ? Math.max(0, Math.min(1, (tier.ebLeft as number) / (tier.ebCap as number))) : 0;
  const gone = tier.status === 'sold_out' || tier.status === 'ended';
  const mine = count > 0;

  const classes = ['tiercard', `tiercard--${tier.status}`, tier.vip ? 'tiercard--vip' : '', mine ? 'is-mine' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <li className={classes}>
      <h3 className="tiercard__name">{name}</h3>

      <div className="tiercard__pricing">
        <p className="tiercard__price">{formatVnd(tier.priceVnd)}</p>
        {ebActive ? (
          <p className="tiercard__eb-meta">
            <span className="tiercard__eb-badge">{t('tier.eb_badge')}</span>
            <s className="tiercard__base-price">{formatVnd(tier.basePriceVnd as number)}</s>
          </p>
        ) : null}
      </div>

      <ul className="tiercard__perks">
        {realPerks.map((perk, i) => (
          <li key={i} className="tiercard__perk">
            <Tick />
            <span>{perk}</span>
          </li>
        ))}
        {gap ? (
          <li className="tiercard__perk">
            <Tick />
            <span className="copy-needed">{gap}</span>
          </li>
        ) : null}
      </ul>

      <div className="tiercard__state">
        {showEbSubcap ? (
          <div className="tiercard__left">
            <p className="tiercard__note">
              {t('tier.eb_subcap', { left: tier.ebLeft as number, cap: tier.ebCap as number })}
            </p>
            <div className="tiercard__bar" aria-hidden="true">
              <span className="tiercard__bar-fill" style={{ transform: `scaleX(${ebShare})` }} />
            </div>
          </div>
        ) : showEbSoldOut ? (
          <p className="tiercard__note tiercard__note--muted">
            {t('tier.eb_subcap_gone', { cap: tier.ebCap as number })}
          </p>
        ) : null}

        {tier.numberedCap ? (
          <p className="tiercard__note">{t('tier.numbered', { cap: tier.numberedCap })}</p>
        ) : null}

        {showLeft ? (
          <div className="tiercard__left">
            <p className="tiercard__note">{t('tier.left', { left: tier.left as number, quantity: tier.quantity as number })}</p>
            <div className="tiercard__bar" aria-hidden="true">
              <span className="tiercard__bar-fill" style={{ transform: `scaleX(${leftShare})` }} />
            </div>
          </div>
        ) : null}

        {onSale && tier.nextPrice ? (
          <p className="tiercard__note">
            {t('tier.next_price', { price: formatVnd(tier.nextPrice.priceVnd), when: vnDate(tier.nextPrice.from, lang, false) })}
          </p>
        ) : null}

        {tier.status === 'not_yet' ? (
          <p className="tiercard__note">
            {waitsFor
              ? t('tier.opens.after', { tier: pick(waitsFor.name, lang) })
              : t('tier.opens.at', { when: vnDate(tier.saleStartsAt, lang, true) })}
          </p>
        ) : null}

        {gone ? <p className="tiercard__gone">{t(tier.status === 'sold_out' ? 'tier.sold_out' : 'tier.ended')}</p> : null}
      </div>

      <div className="tiercard__foot">
        {onSale ? (
          <div className="tiercard__counter" role="group" aria-label={t('tier.count', { tier: name })}>
            <button
              type="button"
              className="tiercard__step"
              aria-label={t('tier.fewer', { tier: name })}
              disabled={count === 0}
              onClick={() => onSet(count - 1)}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
                <path d="M2 7h10" />
              </svg>
            </button>
            <span className="tiercard__count" aria-hidden="true">
              {count}
            </span>
            <span className="sr-only" aria-live="polite">
              {`${t('tier.count', { tier: name })}: ${count}`}
            </span>
            <button
              type="button"
              className="tiercard__step"
              aria-label={t('tier.more', { tier: name })}
              disabled={room === 0}
              onClick={() => onSet(count + 1)}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
                <path d="M2 7h10M7 2v10" />
              </svg>
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}
