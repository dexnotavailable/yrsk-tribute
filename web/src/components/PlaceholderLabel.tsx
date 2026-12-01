/*
  The visible "placeholder" mark. Every stand-in picture, the stand-in title
  and the stand-in music carry one (art/placeholders/README.md).
  `kind="sample"` marks made-up content such as the sample set list.
  `kind="standin"` marks screens answered by the pretend in-browser server.
*/
import { useT } from '../i18n';
import './PlaceholderLabel.css';

type Props = {
  kind?: 'placeholder' | 'sample' | 'standin';
  /** Where it sits inside its (position: relative) parent. Omit to place it in the text flow. */
  corner?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  className?: string;
};

export function PlaceholderLabel({ kind = 'placeholder', corner, className }: Props) {
  const t = useT();
  const classes = ['ph-label', corner ? `ph-label--${corner}` : '', className].filter(Boolean).join(' ');
  return <span className={classes}>{t(kind === 'sample' ? 'label.sample' : kind === 'standin' ? 'label.standin' : 'label.placeholder')}</span>;
}
