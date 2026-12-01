/*
  Step 1, your details: three fields on the plain form panel. One name, phone and
  email for the whole order; whatever the login already knows is filled in.
*/
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/Button';
import { useT } from '../../i18n';
import { Field } from '../Field';
import { saveDetails, useBooking } from '../store';
import './DetailsStep.css';

export type StepProps = {
  /** True while this step is the one on screen. Timers and requests run only then. */
  active: boolean;
};

type Key = 'name' | 'phone' | 'email';
const ORDER: Key[] = ['name', 'phone', 'email'];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * A Vietnamese mobile number, however it was written ("0912 345 678",
 * "091.234.5678", "+84 912 345 678"), as ten plain digits. Null if it is not one.
 */
function tidyPhone(raw: string): string | null {
  let digits = raw.replace(/[\s.\-()]/g, '');
  if (digits.startsWith('+84')) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith('84') && digits.length === 11) digits = `0${digits.slice(2)}`;
  return /^0[35789]\d{8}$/.test(digits) ? digits : null;
}

export function DetailsStep(_props: StepProps) {
  const t = useT();
  const { buyer } = useBooking();
  const [values, setValues] = useState<Record<Key, string>>({ name: buyer.name, phone: buyer.phone, email: buyer.email });
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const inputs = useRef<Partial<Record<Key, HTMLInputElement | null>>>({});

  const change = (key: Key, value: string) => {
    setValues((old) => ({ ...old, [key]: value }));
    if (errors[key]) setErrors((old) => ({ ...old, [key]: undefined }));
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found: Partial<Record<Key, string>> = {};
    for (const key of ORDER) if (!values[key].trim()) found[key] = t('field.required');
    const phone = tidyPhone(values.phone);
    if (!found.phone && !phone) found.phone = t('field.phone');
    if (!found.email && !EMAIL_SHAPE.test(values.email.trim())) found.email = t('field.email');
    setErrors(found);
    const first = ORDER.find((key) => found[key]);
    if (first) {
      inputs.current[first]?.focus();
      return;
    }
    saveDetails({ name: values.name, phone: phone ?? values.phone, email: values.email });
  };

  const bind = (key: Key) => ({
    ref: (el: HTMLInputElement | null) => {
      inputs.current[key] = el;
    },
    name: key,
    value: values[key],
    error: errors[key],
    onChange: (event: { target: { value: string } }) => change(key, event.target.value),
  });

  return (
    <div className="step-details">
      <div className="slip details">
        <h2 className="soft slip__heading" tabIndex={-1}>
          {t('details.heading')}
        </h2>
        <form noValidate onSubmit={submit}>
          <div className="slip__fields">
            <Field {...bind('name')} label={t('details.name')} hint={t('details.name.hint')} autoComplete="nickname" />
            <Field {...bind('phone')} label={t('details.phone')} type="tel" inputMode="tel" autoComplete="tel" />
            <Field
              {...bind('email')}
              label={t('details.email')}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <div className="slip__submit">
            <Button tone="marker" size="lg" type="submit">
              {t('details.next')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
