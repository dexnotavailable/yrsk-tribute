/*
  The receipt panel used by the pay and done steps (theme 3): one flat Cloud
  panel, a --rule frame, straight edges, at most about 480 px wide. Inside, a
  plain two-column table: label left, value right, rows divided by hairlines.
*/
import { forwardRef, type ReactNode } from 'react';
import './Receipt.css';

type Props = {
  children: ReactNode;
  className?: string;
};

export const Receipt = forwardRef<HTMLDivElement, Props>(function Receipt({ children, className }, ref) {
  return (
    <div ref={ref} className={['receipt', className].filter(Boolean).join(' ')}>
      {children}
    </div>
  );
});

/** A hairline across the panel, edge to edge, between groups of rows. */
export function ReceiptRule() {
  return <hr className="receipt__rule" />;
}
