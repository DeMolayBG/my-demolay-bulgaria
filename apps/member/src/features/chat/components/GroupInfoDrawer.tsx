import { VolumeXIcon, Volume2Icon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useSubject } from '@/auth';
import { ErrorState, ListSkeleton, SideDrawer } from '@/components/common';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useGroupMembers, useUnmuteMember } from '@/data/hooks';
import type { GroupMember, ID } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

import { MuteDialog } from './MuteDialog';

export interface GroupInfoDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: ID;
  title: string;
  moderator: boolean;
}

/** "Who is here": the group's derived members and their roles; moderators also see and manage mutes. */
export function GroupInfoDrawer({
  open,
  onOpenChange,
  conversationId,
  title,
  moderator,
}: GroupInfoDrawerProps) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const format = useFormatters();
  const subject = useSubject();
  const members = useGroupMembers(conversationId, open);
  const unmute = useUnmuteMember();
  const [muting, setMuting] = useState<GroupMember | null>(null);

  const lift = async (member: GroupMember) => {
    try {
      await unmute.mutateAsync({ conversationId, userId: member.person.id });
      toast.success(t('chat.group.unmuted'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('chat.group.title')}
      description={`${title}. ${t('chat.group.description')}`}
    >
      {members.isPending ? (
        <ListSkeleton rows={4} />
      ) : members.error ? (
        <ErrorState error={members.error} onRetry={() => void members.refetch()} />
      ) : members.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('chat.group.empty')}</p>
      ) : (
        <ul className="flex flex-col divide-y" aria-label={t('chat.group.title')}>
          {members.data.map((member) => {
            const name = text(member.person.displayName);
            const self = member.person.id === subject?.userId;
            return (
              <li key={member.person.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">
                    {self ? `${name} (${t('chat.you')})` : name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t(`chat.group.roles.${member.role}`)}
                    {member.mutedUntil
                      ? ` · ${t('chat.group.mutedUntil', { until: format.dateTime(member.mutedUntil) })}`
                      : ''}
                  </span>
                </span>
                {moderator && !self ? (
                  member.mutedUntil ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-11"
                      onClick={() => void lift(member)}
                      aria-label={t('chat.group.unmute', { name })}
                    >
                      <Volume2Icon aria-hidden="true" />
                      {t('chat.group.unmuteShort')}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-11"
                      onClick={() => setMuting(member)}
                      aria-label={t('chat.group.mute', { name })}
                    >
                      <VolumeXIcon aria-hidden="true" />
                      {t('chat.mute.confirm')}
                    </Button>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {muting ? (
        <MuteDialog
          open
          onOpenChange={(next) => {
            if (!next) setMuting(null);
          }}
          conversationId={conversationId}
          userId={muting.person.id}
          name={text(muting.person.displayName)}
        />
      ) : null}
    </SideDrawer>
  );
}
