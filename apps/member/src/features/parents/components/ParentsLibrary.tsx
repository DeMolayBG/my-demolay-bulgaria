import { DownloadIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { InfoNotice } from '@/components/common/InfoNotice';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ApiUnavailableError, errorMessageKey } from '@/data/errors';
import { useDownloadResource, useResources } from '@/data/hooks';
import type { ResourceView } from '@/domain';
import { fieldWithFallback } from '@/domain/rules/translations';
import { useFormatters, useLocale } from '@/i18n/public';

import { SubmitResourceDialog } from '@/features/resources/components/SubmitResourceDialog';

/** Starts the browser's own download of a signed URL. */
function startBrowserDownload(url: string, fileName: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

/**
 * The parents' library (M2g.9): the files of the category `parents`, and for parents "Add a file",
 * which opens the library's submit dialog with the section fixed. The file waits until a system
 * administrator approves it under Resources.
 */
export function ParentsLibrary({ canAdd }: { canAdd: boolean }) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const fmt = useFormatters();
  const files = useResources({ category: 'parents' });
  const download = useDownloadResource();
  const [adding, setAdding] = useState(false);
  const items = files.data ?? [];

  const onDownload = async (resource: ResourceView) => {
    try {
      const ticket = await download.mutateAsync(resource.id);
      if (ticket.url) startBrowserDownload(ticket.url, ticket.fileName);
      toast.success(
        t(ticket.simulated ? 'resources.toasts.downloaded' : 'resources.toasts.downloadStarted'),
      );
    } catch (caught) {
      if (caught instanceof ApiUnavailableError) {
        toast.error(t('common.errors.featureNotConnected'));
      } else {
        const { key, params } = errorMessageKey(caught);
        toast.error(t(key, params));
      }
    }
  };

  return (
    <section aria-labelledby="parents-library-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="parents-library-title" className="text-lg font-semibold">
          {t('parents.library.title')}
        </h2>
        {canAdd ? (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden="true" />
            {t('parents.library.add')}
          </Button>
        ) : null}
      </div>
      {canAdd ? <InfoNotice>{t('parents.library.notice')}</InfoNotice> : null}
      {files.isPending ? (
        <ListSkeleton rows={2} />
      ) : files.isError ? (
        <ErrorState error={files.error} onRetry={() => void files.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState variant="card" title={t('parents.library.empty')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((resource) => {
            const title = fieldWithFallback(resource.translations, 'title')[lang];
            const description = fieldWithFallback(resource.translations, 'description')[lang];
            return (
              <li key={resource.id}>
                <Card>
                  <CardContent className="flex flex-col gap-2">
                    <h3 className="font-semibold break-words">{title}</h3>
                    {description ? (
                      <p className="text-sm break-words text-muted-foreground">{description}</p>
                    ) : null}
                    <p className="text-sm text-muted-foreground">
                      {resource.fileType.toUpperCase()} · {fmt.fileSize(resource.fileSize)}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="self-start"
                      aria-label={`${t('parents.library.download')}: ${title}`}
                      disabled={download.isPending && download.variables === resource.id}
                      onClick={() => void onDownload(resource)}
                    >
                      <DownloadIcon aria-hidden="true" />
                      {t('parents.library.download')}
                    </Button>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {canAdd && adding ? (
        <SubmitResourceDialog open onOpenChange={setAdding} fixedCategory="parents" />
      ) : null}
    </section>
  );
}
