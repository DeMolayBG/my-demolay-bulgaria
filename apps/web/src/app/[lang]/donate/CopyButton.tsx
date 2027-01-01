'use client';

import { useState, useSyncExternalStore } from 'react';

import { actionClass } from '@web/components/blocks/ActionLink';

const never = () => () => {};

/** Copies `value` and says so to screen readers. Without JavaScript there is no button. */
export function CopyButton({
  value,
  label,
  copied,
  failed,
}: {
  value: string;
  label: string;
  copied: string;
  failed: string;
}) {
  const ready = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const [message, setMessage] = useState('');
  if (!ready) return null;

  const copy = async () => {
    setMessage('');
    try {
      await navigator.clipboard.writeText(value);
      setMessage(copied);
    } catch {
      setMessage(failed);
    }
  };

  return (
    <div className="mt-4">
      <button type="button" onClick={() => void copy()} className={actionClass('secondary')}>
        {label}
      </button>
      <p role="status" className="mt-2 min-h-6">
        {message}
      </p>
    </div>
  );
}
