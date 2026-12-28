import { describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';

import { CHAT_SEED_IDS } from '../seed/chat';
import { auditEntries, notificationsOf, signInAs, signInAsUser } from '../testing';
import { createMockChatRepository, mayStart } from './chatRepository';

const chat = createMockChatRepository();
const reject = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  );
const group1 = CHAT_SEED_IDS.group('ch-1');

describe('seed and listing', () => {
  it('lists the chapter group, the national group and own direct threads, with unread counts', async () => {
    signInAs('active_member');
    const list = await chat.list();
    const ids = list.map((c) => c.id);
    expect(ids).toContain(group1);
    expect(ids).toContain(CHAT_SEED_IDS.national);
    expect(ids).toContain(CHAT_SEED_IDS.memberAdvisor);
    expect(ids).not.toContain(CHAT_SEED_IDS.members);
    expect(ids).not.toContain(CHAT_SEED_IDS.group('ch-2'));
    const direct = list.find((c) => c.id === CHAT_SEED_IDS.memberAdvisor)!;
    expect(direct.other?.id).toBe('u-advisor');
    expect(direct.unread).toBe(1);
  });

  it('masks another person direct thread as not found', async () => {
    signInAs('active_member');
    expect(await reject(chat.get(CHAT_SEED_IDS.members))).toBeInstanceOf(NotFoundError);
  });

  it('opening a thread moves the read pointer', async () => {
    signInAs('active_member');
    await chat.get(CHAT_SEED_IDS.memberAdvisor);
    const after = await chat.list();
    expect(after.find((c) => c.id === CHAT_SEED_IDS.memberAdvisor)!.unread).toBe(0);
  });
});

describe('hidden messages', () => {
  it('shows a placeholder to members and the text and reason to moderators', async () => {
    signInAs('active_member');
    const member = await chat.get(group1);
    const hidden = member.messages.find((m) => m.hidden)!;
    expect(hidden.body).toBeNull();
    expect(hidden.sender).toBeNull();
    expect(member.canModerate).toBe(false);

    signInAs('chapter_chairman');
    const chairman = await chat.get(group1);
    const seen = chairman.messages.find((m) => m.hidden)!;
    expect(seen.body).not.toBeNull();
    expect(seen.hiddenReason).toBe('abuse');
    expect(chairman.canModerate).toBe(true);
  });
});

describe('direct rules', () => {
  it('lets a member write to a member of the same chapter and to an advisor', () => {
    expect(mayStart('u-member', 'u-s01')).toBe(true);
    expect(mayStart('u-member', 'u-advisor')).toBe(true);
  });

  it('never lets a member write to a parent, and a parent only to an advisor of the child chapter', () => {
    expect(mayStart('u-member', 'u-parent')).toBe(false);
    expect(mayStart('u-parent', 'u-member')).toBe(false);
    expect(mayStart('u-parent', 'u-advisor')).toBe(true);
  });

  it('requires the safety notice before the first new conversation', async () => {
    signInAs('parent');
    expect((await chat.state()).noticeAcked).toBe(false);
    expect(await reject(chat.startDirect('u-advisor'))).toBeInstanceOf(ConflictError);
    await chat.ackNotice();
    const started = await chat.startDirect('u-advisor');
    expect(started.kind).toBe('direct');
    expect(started.other?.id).toBe('u-advisor');
  });

  it('refuses a conversation the rules do not allow', async () => {
    signInAs('active_member');
    const error = await reject(chat.startDirect('u-parent'));
    expect(error).toBeInstanceOf(ForbiddenError);
  });

  it('returns the existing pair instead of a second conversation', async () => {
    signInAs('active_member');
    const again = await chat.startDirect('u-advisor');
    expect(again.id).toBe(CHAT_SEED_IDS.memberAdvisor);
  });
});

describe('sending', () => {
  it('sends, trims and notifies the other side without the message text', async () => {
    signInAs('active_member');
    const sent = await chat.send(CHAT_SEED_IDS.memberAdvisor, '  Благодаря!  ');
    expect(sent.body).toBe('Благодаря!');
    expect(sent.mine).toBe(true);
    const note = notificationsOf('u-advisor').find(
      (n) => n.category === 'chat' && n.link?.entityId === CHAT_SEED_IDS.memberAdvisor,
    );
    expect(note).toBeDefined();
    expect(JSON.stringify(note)).not.toContain('Благодаря');
  });

  it('rejects an empty or too long body', async () => {
    signInAs('active_member');
    expect(await reject(chat.send(group1, '   '))).toBeInstanceOf(ValidationError);
    expect(await reject(chat.send(group1, 'x'.repeat(2001)))).toBeInstanceOf(ValidationError);
  });

  it('blocks stop sending both ways, and the block list shows the blocked person', async () => {
    signInAs('active_member');
    await chat.block('u-advisor');
    expect((await chat.blocks()).map((b) => b.id)).toEqual(['u-advisor']);
    expect(await reject(chat.send(CHAT_SEED_IDS.memberAdvisor, 'hi'))).toBeInstanceOf(
      ForbiddenError,
    );
    signInAs('chapter_chairman');
    expect(await reject(chat.send(CHAT_SEED_IDS.memberAdvisor, 'hi'))).toBeInstanceOf(
      ForbiddenError,
    );
    signInAs('active_member');
    await chat.unblock('u-advisor');
    await expect(chat.send(CHAT_SEED_IDS.memberAdvisor, 'hi')).resolves.toBeTruthy();
  });
});

describe('reports', () => {
  it('a member can report even after blocking, and the reviewer reads it with an audit entry', async () => {
    signInAs('active_member');
    await chat.block('u-advisor');
    const report = await chat.report(CHAT_SEED_IDS.memberAdvisor, 'harassment', 'note');
    expect(report.status).toBe('open');
    expect(auditEntries('chat.conversation_reported')).toHaveLength(1);

    signInAs('sysadmin');
    const queue = await chat.reports('open');
    expect(queue.map((r) => r.id)).toContain(report.id);
    const read = await chat.readReported(report.id);
    expect(read.messages.length).toBeGreaterThan(0);
    expect(auditEntries('chat.report_read')).toHaveLength(1);
    await chat.readReported(report.id);
    expect(auditEntries('chat.report_read')).toHaveLength(2);

    const closed = await chat.closeReport(report.id, 'no_action');
    expect(closed.status).toBe('closed');
    expect(await reject(chat.closeReport(report.id, 'no_action'))).toBeInstanceOf(ConflictError);
  });

  it('only reviewers see the queue', async () => {
    signInAs('chapter_chairman');
    expect(await reject(chat.reports('open'))).toBeInstanceOf(ForbiddenError);
  });
});

describe('moderation', () => {
  it('a chairman hides and unhides a message in their chapter group, with audit', async () => {
    signInAs('chapter_chairman');
    const page = await chat.get(group1);
    const target = page.messages.find((m) => !m.hidden && !m.mine)!;
    await chat.hide(target.id, 'spam');
    expect(auditEntries('chat.message_hidden').length).toBeGreaterThan(0);
    await chat.unhide(target.id);
    expect(auditEntries('chat.message_unhidden').length).toBeGreaterThan(0);
  });

  it('a muted member cannot post until the mute ends or is lifted', async () => {
    signInAs('chapter_chairman');
    const muted = await chat.mute(group1, 'u-member', 24, 'spam');
    expect(muted.mutedUntil).toBeTruthy();
    signInAs('active_member');
    expect(await reject(chat.send(group1, 'hi'))).toBeInstanceOf(ForbiddenError);
    expect((await chat.get(group1)).mutedUntil).toBeTruthy();
    signInAs('chapter_chairman');
    await chat.unmute(group1, 'u-member');
    signInAs('active_member');
    await expect(chat.send(group1, 'hi')).resolves.toBeTruthy();
  });

  it('a member cannot moderate', async () => {
    signInAs('active_member');
    expect(await reject(chat.hide(1, 'spam'))).toBeInstanceOf(ForbiddenError);
  });
});

describe('group members', () => {
  it('lists the chapter group with roles', async () => {
    signInAsUser('u-s01');
    const members = await chat.groupMembers(group1);
    expect(members.some((m) => m.person.id === 'u-member')).toBe(true);
    expect(members.find((m) => m.person.id === 'u-advisor')?.role).toBe('chairman');
    expect(db.count('chatMessages')).toBeGreaterThan(0);
  });
});
