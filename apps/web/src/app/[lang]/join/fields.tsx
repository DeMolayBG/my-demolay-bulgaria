'use client';

import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@web/lib/cn';

export const fieldId = (name: string) => `enquiry-${name}`;

const control =
  'block min-h-11 w-full rounded-md border border-input bg-card px-3 py-2 text-base text-foreground aria-[invalid=true]:border-2 aria-[invalid=true]:border-destructive';

function ErrorText({ id, children }: { id: string; children?: ReactNode }) {
  return children ? (
    <p id={id} className="mt-1 text-sm font-bold text-destructive">
      {children}
    </p>
  ) : null;
}

/** What a control needs to be tied to its hint and its error. */
function describe(name: string, hint?: ReactNode, error?: ReactNode, extra?: string) {
  const id = fieldId(name);
  const ids = [hint && `${id}-hint`, error && `${id}-error`, extra].filter(Boolean).join(' ');
  return { id, name, 'aria-invalid': !!error, 'aria-describedby': ids || undefined };
}

interface Common {
  name: string;
  label: string;
  hint?: ReactNode;
  error?: string;
}

function Shell({ name, label, hint, error, children }: Common & { children: ReactNode }) {
  const id = fieldId(name);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-bold">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="mb-1 text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {children}
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  );
}

export function TextField({
  describedBy,
  onValue,
  ...props
}: Common &
  Omit<ComponentProps<'input'>, 'name' | 'onChange'> & {
    describedBy?: string;
    onValue: (value: string) => void;
  }) {
  const { name, label, hint, error, ...input } = props;
  return (
    <Shell name={name} label={label} hint={hint} error={error}>
      <input
        {...input}
        {...describe(name, hint, error, describedBy)}
        className={control}
        onChange={(event) => onValue(event.target.value)}
      />
    </Shell>
  );
}

export function TextArea({
  onValue,
  ...props
}: Common &
  Omit<ComponentProps<'textarea'>, 'name' | 'onChange'> & {
    onValue: (value: string) => void;
  }) {
  const { name, label, hint, error, ...area } = props;
  return (
    <Shell name={name} label={label} hint={hint} error={error}>
      <textarea
        {...area}
        {...describe(name, hint, error)}
        rows={5}
        className={control}
        onChange={(event) => onValue(event.target.value)}
      />
    </Shell>
  );
}

export function SelectField({
  onValue,
  children,
  ...props
}: Common & { value: string; onValue: (value: string) => void; children: ReactNode }) {
  const { name, label, hint, error, value } = props;
  return (
    <Shell name={name} label={label} hint={hint} error={error}>
      <select
        {...describe(name, hint, error)}
        value={value}
        className={control}
        onChange={(event) => onValue(event.target.value)}
      >
        {children}
      </select>
    </Shell>
  );
}

const choice = 'flex min-h-11 cursor-pointer items-center gap-3 py-1';
const box = 'size-5 shrink-0 accent-primary';

/** One question with a few answers. The first one carries the field's id, for the error summary. */
export function RadioGroup<T extends string>({
  name,
  label,
  error,
  value,
  options,
  onValue,
}: Common & { value: T | ''; options: [T, string][]; onValue: (value: T) => void }) {
  const id = fieldId(name);
  return (
    <fieldset aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-1 font-bold">{label}</legend>
      {options.map(([option, text], index) => (
        <label key={option} className={choice}>
          <input
            type="radio"
            id={index === 0 ? id : `${id}-${option}`}
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onValue(option)}
            className={box}
          />
          {text}
        </label>
      ))}
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </fieldset>
  );
}

export function Checkbox({
  name,
  label,
  error,
  checked,
  onValue,
}: Common & { checked: boolean; onValue: (value: boolean) => void }) {
  return (
    <div>
      <label className={cn(choice, 'font-bold')}>
        <input
          type="checkbox"
          {...describe(name, undefined, error)}
          aria-required="true"
          checked={checked}
          onChange={(event) => onValue(event.target.checked)}
          className={box}
        />
        {label}
      </label>
      <ErrorText id={`${fieldId(name)}-error`}>{error}</ErrorText>
    </div>
  );
}
