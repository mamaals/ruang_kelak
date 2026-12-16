'use client';

import { useId, useState, type ComponentProps } from 'react';

export function PasswordField({ label, ...props }: {
  label: string;
} & Pick<ComponentProps<'input'>, 'name' | 'autoComplete' | 'placeholder' | 'required'>) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const action = visible ? 'Hide' : 'Show';
  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-input">
        <input {...props} id={id} type={visible ? 'text' : 'password'} />
        <button type="button" aria-controls={id} aria-pressed={visible}
          aria-label={action + ' ' + label.toLowerCase()} onClick={() => setVisible(value => !value)}>{action}</button>
      </div>
    </div>
  );
}
