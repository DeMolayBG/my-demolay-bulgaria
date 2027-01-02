import { MailIcon, PhoneIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';

import {
  ConfirmDialog,
  ErrorState,
  InfoNotice,
  KeyValueList,
  PageHeader,
  PageStack,
  Section,
} from '@/components/common';
import { PlainTextBody } from '@/components/common/PlainTextBody';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useDeleteEnquiry, useEnquiry, useSetEnquiryStatus } from '@/data/hooks';
import type { EnquiryDetail, EnquiryStatus } from '@/data/repositories';
import { useAllLanguages, useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import {
  contactOf,
  enquirerLabel,
  enquiryName,
  isUnder14,
  mailtoHref,
  statusTone,
  telHref,
} from '../enquiryView';

/** One enquiry (M5.7): the details, how to answer it, and marking it answered. */
export default function EnquiryDetailPage() {
  const { t } = useTranslation();
  useAllLanguages();
  const { enquiryId = '' } = useParams();
  const query = useEnquiry(enquiryId);
  const back = { to: paths.enquiries(), label: t('enquiries.detail.back') };

  if (query.isPending) {
    return <PageHeader title={t('enquiries.detail.title')} backLink={back} />;
  }
  if (query.isError) {
    return (
      <>
        <PageHeader title={t('enquiries.detail.title')} backLink={back} />
        <ErrorState
          error={query.error}
          title={t('enquiries.detail.notFound')}
          onRetry={() => void query.refetch()}
        />
      </>
    );
  }
  return <EnquiryView enquiry={query.data} back={back} />;
}

const DONE_KEY: Record<EnquiryStatus, string> = {
  answered: 'enquiries.detail.markedAnswered',
  closed: 'enquiries.detail.markedClosed',
  new: 'enquiries.detail.reopened',
};

function EnquiryView({
  enquiry: e,
  back,
}: {
  enquiry: EnquiryDetail;
  back: { to: string; label: string };
}) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const format = useFormatters();
  const navigate = useNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const setStatus = useSetEnquiryStatus();
  const remove = useDeleteEnquiry();
  const contact = contactOf(e);

  const fail = (caught: unknown) => {
    const { key, params } = errorMessageKey(caught);
    toast.error(t(key, params));
  };
  const change = async (status: EnquiryStatus, undoable = false) => {
    try {
      await setStatus.mutateAsync({ id: e.id, status });
      toast.success(
        t(DONE_KEY[status]),
        undoable
          ? { action: { label: t('enquiries.detail.undo'), onClick: () => void change('new') } }
          : undefined,
      );
    } catch (caught) {
      fail(caught);
    }
  };

  return (
    <>
      <PageHeader
        title={enquiryName(e)}
        backLink={back}
        meta={
          <>
            <Badge variant={statusTone(e.status)}>{t(`enquiries.status.${e.status}`)}</Badge>
            <span className="text-sm text-muted-foreground">
              {enquirerLabel(t, e)} ·{' '}
              {e.chapterName ? text(e.chapterName) : t('enquiries.noChapter')}
            </span>
          </>
        }
      />

      {isUnder14(e) ? (
        <InfoNotice className="mb-6">{t('enquiries.detail.under14')}</InfoNotice>
      ) : null}

      <div className="mb-8 flex flex-wrap gap-2">
        {contact.email ? (
          <Button asChild variant="outline">
            <a href={mailtoHref(e, contact.email, window.location.origin)}>
              <MailIcon aria-hidden="true" />
              {t('enquiries.detail.writeEmail')}
            </a>
          </Button>
        ) : null}
        {contact.phone ? (
          <Button asChild variant="outline">
            <a href={telHref(contact.phone)}>
              <PhoneIcon aria-hidden="true" />
              {t('enquiries.detail.call')}
            </a>
          </Button>
        ) : null}
        {e.status === 'new' ? (
          <Button disabled={setStatus.isPending} onClick={() => void change('answered', true)}>
            {t('enquiries.detail.markAnswered')}
          </Button>
        ) : (
          <Button disabled={setStatus.isPending} onClick={() => void change('new')}>
            {t('enquiries.detail.reopen')}
          </Button>
        )}
        {e.status !== 'closed' ? (
          <Button
            variant="outline"
            disabled={setStatus.isPending}
            onClick={() => void change('closed')}
          >
            {t('enquiries.detail.close')}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={() => setDeleteOpen(true)}>
          {t('enquiries.detail.delete')}
        </Button>
      </div>

      <PageStack>
        <Section title={t('enquiries.detail.message')}>
          {e.message ? (
            <PlainTextBody text={e.message} />
          ) : (
            <p className="text-muted-foreground">{t('enquiries.detail.noMessage')}</p>
          )}
        </Section>

        <Section title={t('enquiries.detail.details')}>
          <KeyValueList
            layout="grid"
            items={[
              { id: 'first', label: t('enquiries.detail.firstName'), value: e.firstName },
              { id: 'last', label: t('enquiries.detail.lastName'), value: e.lastName },
              { id: 'who', label: t('enquiries.detail.enquirer'), value: enquirerLabel(t, e) },
              {
                id: 'age',
                label: t('enquiries.detail.ageBand'),
                value: e.ageBand ? t(`enquiries.ageBand.${e.ageBand}`) : null,
                hidden: !e.ageBand,
              },
              {
                id: 'chapter',
                label: t('enquiries.detail.chapter'),
                value: e.chapterName ? text(e.chapterName) : t('enquiries.noChapter'),
              },
              { id: 'email', label: t('enquiries.detail.email'), value: e.email },
              { id: 'phone', label: t('enquiries.detail.phone'), value: e.phone },
              {
                id: 'parentEmail',
                label: t('enquiries.detail.parentEmail'),
                value: e.parentEmail,
                hidden: !isUnder14(e),
              },
              {
                id: 'parentPhone',
                label: t('enquiries.detail.parentPhone'),
                value: e.parentPhone,
                hidden: !isUnder14(e),
              },
              {
                id: 'language',
                label: t('enquiries.detail.language'),
                value: t(`enquiries.detail.languages.${e.locale}`),
              },
              {
                id: 'received',
                label: t('enquiries.detail.received'),
                value: format.dateTime(e.createdAt),
              },
              {
                id: 'answeredAt',
                label: t('enquiries.detail.answeredAt'),
                value: e.answeredAt ? format.dateTime(e.answeredAt) : null,
                hidden: !e.answeredAt,
              },
              {
                id: 'answeredBy',
                label: t('enquiries.detail.answeredBy'),
                value: e.answeredBy ? text(e.answeredBy.displayName) : null,
                hidden: !e.answeredBy,
              },
            ]}
          />
        </Section>
      </PageStack>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t('enquiries.detail.deleteTitle')}
        description={t('enquiries.detail.deleteDescription')}
        confirmLabel={t('enquiries.detail.delete')}
        variant="destructive"
        onConfirm={async () => {
          await remove.mutateAsync(e.id);
          toast.success(t('enquiries.detail.deleted'));
          await navigate(paths.enquiries());
        }}
      />
    </>
  );
}
