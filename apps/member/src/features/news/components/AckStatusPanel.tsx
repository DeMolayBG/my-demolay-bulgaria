import { DownloadIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { announcementTarget, usePolicy } from '@/auth';
import { EmptyState } from '@/components/common/EmptyState';
import { Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { errorMessageKey } from '@/data/errors';
import { useAckStatus, useExportAcks } from '@/data/hooks';
import type { AckPerson, AnnouncementView } from '@/domain';
import { toSofiaDateKey, useFormatters, useLocalized } from '@/i18n/public';
import { clock } from '@/lib/clock';
import { downloadTextFile } from '@/lib/download';

import { ackCsv } from '../lib/ackCsv';

const ALL = 'all';
const NONE = 'none';

function PeopleList({
  people,
  empty,
  showDate,
}: {
  people: AckPerson[];
  empty: string;
  showDate: boolean;
}) {
  const { text } = useLocalized();
  const { dateTime } = useFormatters();
  if (people.length === 0) return <EmptyState title={empty} variant="compact" icon={null} />;
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {people.map((person) => (
        <li
          key={person.userId}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5"
        >
          <span className="font-medium">{text(person.displayName)}</span>
          <span className="text-sm text-muted-foreground">
            {person.chapterName ? text(person.chapterName) : null}
            {showDate && person.ackedAt ? <> · {dateTime(person.ackedAt)}</> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Who has confirmed a post (M2j.2), for every reader of an important post (owner 2026-12-28) and
 * otherwise for its author and those who may publish to its audience: the
 * count with a progress bar and its text, the two lists by tab, a chapter filter, and the audited
 * CSV export for publishers. Readers without the named lists never see the panel.
 */
export function AckStatusPanel({ post }: { post: AnnouncementView }) {
  const { t } = useTranslation();
  const { text, pick } = useLocalized();
  const { dateTime } = useFormatters();
  const policy = usePolicy();
  const status = useAckStatus(post.id, post.ackRequired);
  const exportAcks = useExportAcks();
  const [chapter, setChapter] = useState<string>(ALL);

  const data = status.data;
  const chapters = useMemo(() => {
    const seen = new Map<string, string>();
    for (const person of [...(data?.ackedList ?? []), ...(data?.pendingList ?? [])]) {
      const id = person.chapterId ?? NONE;
      if (!seen.has(id)) {
        seen.set(id, person.chapterName ? text(person.chapterName) : t('ack.status.noChapter'));
      }
    }
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data, text, t]);

  if (!post.ackRequired || !data?.named) return null;

  const inChapter = (person: AckPerson) =>
    chapter === ALL || (person.chapterId ?? NONE) === chapter;
  const acked = (data.ackedList ?? []).filter(inChapter);
  const pending = (data.pendingList ?? []).filter(inChapter);
  const percent = data.audience === 0 ? 0 : Math.round((data.acked / data.audience) * 100);
  const progressText = t('ack.status.progress', { acked: data.acked, audience: data.audience });
  const canExport = policy.can('post.publish', announcementTarget(post));

  const onExport = () =>
    exportAcks.mutate(post.id, {
      onSuccess: (result) => {
        const csv = ackCsv(result, {
          headers: {
            name: t('ack.status.csv.name'),
            chapter: t('ack.status.csv.chapter'),
            status: t('ack.status.csv.status'),
            confirmedAt: t('ack.status.csv.confirmedAt'),
          },
          confirmed: t('ack.status.csv.confirmed'),
          notYet: t('ack.status.csv.notYet'),
          name: (person) => text(person.displayName),
          chapter: (person) => (person.chapterName ? text(person.chapterName) : ''),
          when: (value) => dateTime(value),
        });
        const title = pick(post.translations).value?.title ?? post.id;
        const slug = title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40) || 'post';
        downloadTextFile(
          `confirmations-${slug}-${toSofiaDateKey(clock.now())}.csv`,
          `\uFEFF${csv}`,
          'text/csv',
        );
        toast.success(t('ack.status.exported'));
      },
      onError: (caught) => {
        const { key, params } = errorMessageKey(caught);
        toast.error(t(key, params));
      },
    });

  return (
    <Section title={t('ack.status.title')} headingLevel={2}>
      <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
        <div className="flex flex-col gap-2">
          <p className="font-medium" id={`ack-progress-${post.id}`}>
            {progressText}
          </p>
          <Progress
            value={percent}
            aria-labelledby={`ack-progress-${post.id}`}
            aria-valuetext={progressText}
          />
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          {chapters.length > 1 ? (
            <div className="flex min-w-56 flex-col gap-1.5">
              <Label htmlFor={`ack-chapter-${post.id}`}>{t('ack.status.chapter')}</Label>
              <Select value={chapter} onValueChange={setChapter}>
                <SelectTrigger id={`ack-chapter-${post.id}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value={ALL}>{t('ack.status.allChapters')}</SelectItem>
                  {chapters.map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <span />
          )}
          {canExport ? (
            <Button
              type="button"
              variant="outline"
              disabled={exportAcks.isPending}
              onClick={onExport}
            >
              {exportAcks.isPending ? (
                <Spinner aria-hidden="true" />
              ) : (
                <DownloadIcon aria-hidden="true" />
              )}
              {t('ack.status.export')}
            </Button>
          ) : null}
        </div>
        <Tabs defaultValue="pending">
          <TabsList aria-label={t('ack.status.tabsLabel')}>
            <TabsTrigger value="pending">
              {t('ack.status.pending', { count: pending.length })}
            </TabsTrigger>
            <TabsTrigger value="acked">
              {t('ack.status.acked', { count: acked.length })}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="pending" className="pt-2">
            <PeopleList people={pending} empty={t('ack.status.emptyPending')} showDate={false} />
          </TabsContent>
          <TabsContent value="acked" className="pt-2">
            <PeopleList people={acked} empty={t('ack.status.emptyAcked')} showDate />
          </TabsContent>
        </Tabs>
      </div>
    </Section>
  );
}
