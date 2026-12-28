import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { InfoNotice, ListSkeleton, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useSetWeekPlan, useWeekPlan } from '@/data/hooks';
import type { PointsConsole, PointsTactic, PointsWeekPlan } from '@/domain';
import { POINTS_MAX_TACTICS, POINTS_TACTIC_LENGTH } from '@/domain/rules/points';
import { useFormatters } from '@/i18n/public';

import { LeadLagPanel } from '../components/LeadLagPanel';
import { addDaysTo, dayOffset, mondayOf } from '../lib/dates';
import { percent } from '../lib/labels';
import { useSubmitState } from './useSubmitState';

/**
 * The plan tab (M2k.5): the MC's week plan (up to 15 tactics, ticked as done; the week's score is done ÷ planned) and
 * the lead and lag measures of the cycle. The four see it; only the MC changes the plan.
 */
export function PlanTab({ console }: { console: PointsConsole }) {
  const [weekStart, setWeekStart] = useState(() => mondayOf(dayOffset(0)));
  return (
    <div className="flex flex-col gap-8">
      <WeekPlan
        chapterId={console.chapterId}
        weekStart={weekStart}
        onWeek={setWeekStart}
        mc={console.capacities.includes('mc')}
      />
      <LeadLagPanel chapterId={console.chapterId} />
    </div>
  );
}

function WeekPlan({
  chapterId,
  weekStart,
  onWeek,
  mc,
}: {
  chapterId: string;
  weekStart: string;
  onWeek: (w: string) => void;
  mc: boolean;
}) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const plan = useWeekPlan(chapterId, weekStart);
  return (
    <Section
      title={t('points.plan.title')}
      description={t('points.plan.description')}
      actions={
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('points.plan.prev')}
            onClick={() => onWeek(addDaysTo(weekStart, -7))}
          >
            <ChevronLeftIcon aria-hidden="true" />
          </Button>
          <span className="text-sm font-medium">
            {t('points.plan.week', { date: fmt.date(`${weekStart}T12:00:00Z`) })}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('points.plan.next')}
            onClick={() => onWeek(addDaysTo(weekStart, 7))}
          >
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </div>
      }
    >
      {plan.data ? (
        <PlanEditor key={`${weekStart}-${plan.data.updatedAt ?? ''}`} plan={plan.data} mc={mc} />
      ) : (
        <ListSkeleton />
      )}
    </Section>
  );
}

let sequence = 0;
const newId = () => `t${Date.now().toString(36)}${(sequence++).toString(36)}`;

function PlanEditor({ plan, mc }: { plan: PointsWeekPlan; mc: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const save = useSetWeekPlan();
  const submit = useSubmitState();
  const [tactics, setTactics] = useState<PointsTactic[]>(plan.tactics);
  const editText = mc && plan.editable;
  const editDone = mc && (plan.editable || plan.doneEditable);
  const update = (index: number, patch: Partial<PointsTactic>) =>
    setTactics((list) => list.map((x, i) => (i === index ? { ...x, ...patch } : x)));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm font-medium">
        {plan.score === null
          ? t('points.plan.noScore')
          : t('points.plan.score', { score: percent(fmt.number, plan.score) })}
      </p>
      {!plan.editable ? (
        <InfoNotice tone="neutral">
          {plan.doneEditable ? t('points.plan.doneOnly') : t('points.plan.locked')}
        </InfoNotice>
      ) : null}
      {submit.alert}
      {tactics.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('points.plan.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {tactics.map((tactic, index) => (
            <li key={tactic.id} className="flex items-center gap-2">
              <Checkbox
                checked={tactic.done}
                disabled={!editDone}
                aria-label={t('points.plan.doneLabel', { n: index + 1 })}
                onCheckedChange={(v) => update(index, { done: v === true })}
              />
              <Input
                aria-label={t('points.plan.tactic', { n: index + 1 })}
                value={tactic.text}
                maxLength={POINTS_TACTIC_LENGTH}
                readOnly={!editText}
                onChange={(e) => update(index, { text: e.target.value })}
              />
              {editText ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('points.plan.remove', { n: index + 1 })}
                  onClick={() => setTactics((list) => list.filter((_, i) => i !== index))}
                >
                  <Trash2Icon aria-hidden="true" />
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {mc && (editText || editDone) ? (
        <div className="flex flex-wrap gap-2">
          {editText && tactics.length < POINTS_MAX_TACTICS ? (
            <Button
              variant="outline"
              onClick={() =>
                setTactics((list) => [...list, { id: newId(), text: '', done: false }])
              }
            >
              <PlusIcon aria-hidden="true" />
              {t('points.plan.add')}
            </Button>
          ) : null}
          <Button
            disabled={submit.busy}
            onClick={() =>
              void submit
                .run(() =>
                  save.mutateAsync({
                    chapterId: plan.chapterId,
                    weekStart: plan.weekStart,
                    tactics: tactics.map((x) => ({ ...x, text: x.text.trim() })),
                  }),
                )
                .then((ok) => ok && toast.success(t('points.plan.saved')))
            }
          >
            {t('points.plan.save')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
