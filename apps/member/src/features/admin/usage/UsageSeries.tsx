import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { UsageOverview } from '@/domain';
import { formatDate, formatNumber, useLocale } from '@/i18n/public';

import { seriesPoints } from './usageView';

const WIDTH = 600;
const HEIGHT = 140;

/**
 * Daily active people as bars, with a table alternative one tap away. The chart is described in
 * text (peak and total days), so nothing depends on colour or on seeing the bars.
 */
export function UsageSeries({ series }: { series: UsageOverview['series'] }) {
  const { t } = useTranslation();
  const { lang: locale } = useLocale();
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();
  const points = seriesPoints(series, WIDTH, HEIGHT);
  const peak = series.reduce((best, point) => (point.users > best.users ? point : best), {
    day: series[0]?.day ?? '',
    users: 0,
  });
  const barWidth = Math.max(1, (WIDTH / Math.max(series.length, 1)) * 0.7);
  const summary = t('adminUsage.series.summary', {
    days: series.length,
    peak: formatNumber(peak.users, locale),
    peakDay: peak.day ? formatDate(`${peak.day}T12:00:00Z`, locale) : '',
  });

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-sm text-muted-foreground">{summary}</figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-36 w-full"
        role="img"
        aria-label={`${t('adminUsage.series.title')}. ${summary}`}
        preserveAspectRatio="none"
      >
        <line x1="0" y1={HEIGHT} x2={WIDTH} y2={HEIGHT} className="stroke-border" />
        {points.map((point) => (
          <rect
            key={point.day}
            x={point.x - barWidth / 2}
            y={point.y}
            width={barWidth}
            height={point.height}
            className="fill-primary"
          />
        ))}
      </svg>
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => setShowTable((open) => !open)}
        >
          {showTable ? t('adminUsage.series.hideTable') : t('adminUsage.series.showTable')}
        </Button>
      </div>
      <div id={tableId} hidden={!showTable} className="max-h-80 overflow-y-auto">
        {showTable ? (
          <Table>
            <TableCaption className="sr-only">{t('adminUsage.series.title')}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>{t('adminUsage.columns.day')}</TableHead>
                <TableHead className="text-right">{t('adminUsage.columns.users')}</TableHead>
                <TableHead className="text-right">{t('adminUsage.columns.logins')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {series.map((point) => (
                <TableRow key={point.day}>
                  <TableCell>{formatDate(`${point.day}T12:00:00Z`, locale)}</TableCell>
                  <TableCell className="text-right">{formatNumber(point.users, locale)}</TableCell>
                  <TableCell className="text-right">{formatNumber(point.logins, locale)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </div>
    </figure>
  );
}
