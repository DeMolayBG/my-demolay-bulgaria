import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { FilterSelect } from '@/components/common/FilterSelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  MINUTES_ATTENDANCE_STATUSES,
  MINUTES_GROUPS,
  type MinutesAttendanceRow,
  type MinutesAttendanceStatus,
  type MinutesGroup,
} from '@/domain/types/minutes';

import { attendanceCounts, fromKey, keyOf } from '../minutesView';

export interface PersonOption {
  value: string;
  label: string;
}

export interface AttendancePickerProps {
  rows: MinutesAttendanceRow[];
  onChange: (rows: MinutesAttendanceRow[]) => void;
  /** The chapter's people (`p:` or `u:` keys) with translated labels. */
  people: PersonOption[];
}

const NONE = 'none';

/**
 * The Присъствен списък (M2e.4): advisors, members and visitors, each present, absent or excused.
 * The counts of agenda item 1 come from here.
 */
export function AttendancePicker({ rows, onChange, people }: AttendancePickerProps) {
  const { t } = useTranslation();
  const ids = useId();
  const [group, setGroup] = useState<Exclude<MinutesGroup, 'visitor'>>('member');
  const [person, setPerson] = useState<string>(NONE);
  const [visitorName, setVisitorName] = useState('');
  const [visitorChapter, setVisitorChapter] = useState('');
  const listed = new Set(rows.map((r) => keyOf(r)).filter(Boolean));
  const labelOf = (row: MinutesAttendanceRow) =>
    row.visitor?.name ?? people.find((p) => p.value === keyOf(row))?.label ?? keyOf(row);
  const counts = attendanceCounts(rows);

  const setStatus = (index: number, status: MinutesAttendanceStatus) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, status } : r)));
  const remove = (index: number) => onChange(rows.filter((_, i) => i !== index));

  const addPerson = () => {
    if (person === NONE) return;
    onChange([
      ...rows,
      { ...fromKey(person), group, status: 'present', visitor: null, jurisdiction: null },
    ]);
    setPerson(NONE);
  };
  const addVisitor = () => {
    if (!visitorName.trim()) return;
    onChange([
      ...rows,
      {
        personId: null,
        userId: null,
        group: 'visitor',
        status: 'present',
        visitor: { name: visitorName.trim(), chapter: visitorChapter.trim() || null },
        jurisdiction: null,
      },
    ]);
    setVisitorName('');
    setVisitorChapter('');
  };

  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="text-sm text-muted-foreground">
        {t('minutes.attendanceCounts', counts)}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('minutes.attendance.empty')}</p>
      ) : null}
      {MINUTES_GROUPS.map((g) => {
        const inGroup = rows.map((row, index) => ({ row, index })).filter((x) => x.row.group === g);
        if (inGroup.length === 0) return null;
        return (
          <fieldset key={g} className="flex flex-col gap-2 rounded-md border p-3">
            <legend className="px-1 text-sm font-semibold">
              {t(`minutes.attendance.group.${g}`)}
            </legend>
            <ul className="flex flex-col gap-2">
              {inGroup.map(({ row, index }) => {
                const name = labelOf(row);
                return (
                  <li
                    key={`${keyOf(row) || row.visitor?.name}-${index}`}
                    className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between"
                  >
                    <div className="flex flex-col gap-1">
                      <span>{name}</span>
                      {row.visitor?.chapter ? (
                        <span className="text-sm text-muted-foreground">{row.visitor.chapter}</span>
                      ) : null}
                      {row.excuseApproved ? (
                        <Badge variant="success">{t('minutes.attendance.excuseApproved')}</Badge>
                      ) : null}
                    </div>
                    <div className="flex items-end gap-2">
                      <FilterSelect
                        label={t('minutes.attendance.statusOf', { name })}
                        hideLabel
                        value={row.status}
                        onValueChange={(status) => setStatus(index, status)}
                        options={MINUTES_ATTENDANCE_STATUSES.map((s) => ({
                          value: s,
                          label: t(`minutes.attendance.status.${s}`),
                        }))}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t('minutes.attendance.remove', { name })}
                        onClick={() => remove(index)}
                      >
                        <Trash2Icon aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        );
      })}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <FilterSelect
          label={t('minutes.attendance.groupLabel')}
          value={group}
          onValueChange={setGroup}
          options={(['member', 'advisor'] as const).map((g) => ({
            value: g,
            label: t(`minutes.attendance.group.${g}`),
          }))}
        />
        <FilterSelect
          label={t('minutes.attendance.person')}
          value={person}
          onValueChange={setPerson}
          options={[
            { value: NONE, label: t('minutes.stationEmpty') },
            ...people.filter((p) => !listed.has(p.value)),
          ]}
          className="sm:min-w-64"
        />
        <Button type="button" variant="outline" onClick={addPerson} disabled={person === NONE}>
          <PlusIcon aria-hidden="true" />
          {t('minutes.attendance.add')}
        </Button>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-vname`}>{t('minutes.attendance.visitorName')}</Label>
          <Input
            id={`${ids}-vname`}
            value={visitorName}
            maxLength={120}
            onChange={(e) => setVisitorName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-vchapter`}>{t('minutes.attendance.visitorChapter')}</Label>
          <Input
            id={`${ids}-vchapter`}
            value={visitorChapter}
            maxLength={120}
            onChange={(e) => setVisitorChapter(e.target.value)}
          />
        </div>
        <Button type="button" variant="outline" onClick={addVisitor} disabled={!visitorName.trim()}>
          <PlusIcon aria-hidden="true" />
          {t('minutes.attendance.addVisitor')}
        </Button>
      </div>
    </div>
  );
}
