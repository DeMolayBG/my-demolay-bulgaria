import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { FormErrorAlert } from '@/components/common';
import { errorMessageKey } from '@/data/errors';

/** A form's submit state: the server's message on failure, translated. */
export function useSubmitState() {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    run,
    setError,
    alert: <FormErrorAlert message={error} />,
  };
}
