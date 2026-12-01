/*
  A section heading: the quiet serif, large, in Ink. It sits in the first
  four columns of the section grid (sections.css). `aside` holds a team
  label such as "sample content", set small under the heading.
*/
import type { ReactNode } from 'react';
import './SectionHeading.css';

type Props = {
  id: string;
  children: ReactNode;
  aside?: ReactNode;
  className?: string;
};

export function SectionHeading({ id, children, aside, className }: Props) {
  return (
    <div className={['section-heading', className].filter(Boolean).join(' ')}>
      <h2 id={id} className="soft section-heading__text">
        {children}
      </h2>
      {aside ? <div className="section-heading__aside">{aside}</div> : null}
    </div>
  );
}
