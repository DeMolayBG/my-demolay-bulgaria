import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { SectionCard } from '@/components/common';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useSetDonationPreferences } from '@/data/hooks';
import type { DonationPreferences } from '@/domain/types/donations';

import { useDonorVoice } from '../lib/voice';
import { ChoiceCheckbox } from './ChoiceCheckbox';

/**
 * The donor's choices (owner, 2026-12-29: "depends on what the donor wants"): whether the treasurer may see the name with
 * the gifts, and whether every gift gets a receipt. Both are off until the donor turns them on; they can change any time.
 */
export function DonorChoicesCard({ preferences }: { preferences: DonationPreferences }) {
  const { t } = useTranslation();
  const voice = useDonorVoice();
  const save = useSetDonationPreferences();
  const [draft, setDraft] = useState(preferences);
  const dirty =
    draft.showName !== preferences.showName || draft.wantsReceipt !== preferences.wantsReceipt;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const saved = await save.mutateAsync(draft);
      setDraft(saved);
      toast.success(t('donate.choices.saved', voice));
    } catch (error) {
      const { key, params } = errorMessageKey(error);
      toast.error(t(key, params));
    }
  };

  return (
    <SectionCard title={t('donate.choices.title', voice)}>
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <ChoiceCheckbox
          checked={draft.showName}
          onChange={(showName) => setDraft((d) => ({ ...d, showName }))}
          label={t('donate.choices.showName')}
          hint={t('donate.choices.showNameHint')}
        />
        <ChoiceCheckbox
          checked={draft.wantsReceipt}
          onChange={(wantsReceipt) => setDraft((d) => ({ ...d, wantsReceipt }))}
          label={t('donate.choices.wantsReceipt')}
          hint={t('donate.choices.wantsReceiptHint')}
        />
        <div>
          <Button type="submit" variant="outline" disabled={!dirty || save.isPending}>
            {t('donate.choices.save')}
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}
