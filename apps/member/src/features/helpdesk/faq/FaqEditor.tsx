import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ConfirmDialog, ErrorState, ListSkeleton, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { errorMessageKey } from '@/data/errors';
import { useDeleteFaq, useFaqAll, useReorderFaq, useUpsertFaq } from '@/data/hooks';
import { FAQ_MAX_ITEMS, type FaqItem } from '@/domain';
import { WelcomeTextsEditor } from '@/features/intro/components/WelcomeTextsEditor';
import { useLocale } from '@/i18n/public';

import { FaqEditDialog } from './FaqEditDialog';
import { moveId } from './faqView';

import { SupportEmailField } from './SupportEmailField';

/**
 * The system administrator's editor: every question in both languages, a Published switch,
 * Move up and Move down (keyboard-first; no drag-only control), Edit, Delete, Add (up to 60), and
 * the support address.
 */
export function FaqEditor({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const all = useFaqAll({ enabled: true });
  const upsert = useUpsertFaq();
  const reorder = useReorderFaq();
  const remove = useDeleteFaq();
  const [editing, setEditing] = useState<FaqItem | 'new' | null>(null);
  const [deleting, setDeleting] = useState<FaqItem | null>(null);

  const fail = (caught: unknown) => {
    const { key, params } = errorMessageKey(caught);
    toast.error(t(key, params));
  };
  const items = all.data ?? [];
  const full = items.length >= FAQ_MAX_ITEMS;

  const move = async (index: number, delta: -1 | 1) => {
    try {
      await reorder.mutateAsync(
        moveId(
          items.map((i) => i.id),
          index,
          delta,
        ),
      );
      toast.success(t('faq.editor.moved'));
    } catch (caught) {
      fail(caught);
    }
  };
  const togglePublished = async (item: FaqItem, published: boolean) => {
    try {
      await upsert.mutateAsync({
        id: item.id,
        input: {
          questionBg: item.question.bg,
          questionEn: item.question.en,
          answerBg: item.answer.bg,
          answerEn: item.answer.en,
          published,
        },
      });
    } catch (caught) {
      fail(caught);
    }
  };

  return (
    <Section
      title={t('faq.editor.title')}
      description={t('faq.editor.description')}
      actions={
        <>
          <Button variant="outline" onClick={onBack}>
            <ArrowLeftIcon aria-hidden="true" />
            {t('faq.editor.back')}
          </Button>
          <Button onClick={() => setEditing('new')} disabled={full}>
            <PlusIcon aria-hidden="true" />
            {t('faq.editor.add')}
          </Button>
        </>
      }
    >
      <SupportEmailField />
      <WelcomeTextsEditor />
      <p className="text-sm text-muted-foreground">
        {full
          ? t('faq.editor.full', { max: FAQ_MAX_ITEMS })
          : t('faq.editor.count', { count: items.length, max: FAQ_MAX_ITEMS })}
      </p>
      {all.isPending ? (
        <ListSkeleton rows={4} label={t('faq.editor.listLabel')} />
      ) : all.error ? (
        <ErrorState error={all.error} onRetry={() => void all.refetch()} />
      ) : (
        <ol aria-label={t('faq.editor.listLabel')} className="flex flex-col gap-2">
          {items.map((item, index) => {
            const question = item.question[lang];
            return (
              <li key={item.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-semibold">
                      {item.position}. {item.question.bg}
                    </span>
                    <span lang="en" className="text-sm text-muted-foreground">
                      {item.question.en}
                    </span>
                  </div>
                  <Badge variant={item.published ? 'success' : 'neutral'}>
                    {item.published ? t('faq.editor.published') : t('faq.editor.unpublished')}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <Switch
                      checked={item.published}
                      onCheckedChange={(value) => void togglePublished(item, value)}
                      aria-label={t('faq.editor.publishedToggle', { question })}
                      disabled={upsert.isPending}
                    />
                    <span aria-hidden="true">{t('faq.editor.published')}</span>
                  </label>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    onClick={() => void move(index, -1)}
                    disabled={index === 0 || reorder.isPending}
                  >
                    <ArrowUpIcon aria-hidden="true" />
                    {t('faq.editor.moveUp')}
                    <span className="sr-only">: {question}</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    onClick={() => void move(index, 1)}
                    disabled={index === items.length - 1 || reorder.isPending}
                  >
                    <ArrowDownIcon aria-hidden="true" />
                    {t('faq.editor.moveDown')}
                    <span className="sr-only">: {question}</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    onClick={() => setEditing(item)}
                  >
                    <PencilIcon aria-hidden="true" />
                    {t('faq.editor.edit')}
                    <span className="sr-only">: {question}</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    onClick={() => setDeleting(item)}
                  >
                    <Trash2Icon aria-hidden="true" />
                    {t('faq.editor.delete')}
                    <span className="sr-only">: {question}</span>
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {editing ? (
        <FaqEditDialog
          key={editing === 'new' ? 'new' : editing.id}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          item={editing === 'new' ? null : editing}
        />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          title={t('faq.editor.deleteTitle')}
          description={t('faq.editor.deleteDescription', { question: deleting.question[lang] })}
          confirmLabel={t('faq.editor.delete')}
          variant="destructive"
          onConfirm={async () => {
            await remove.mutateAsync(deleting.id);
            toast.success(t('faq.editor.deleted'));
          }}
        />
      ) : null}
    </Section>
  );
}
