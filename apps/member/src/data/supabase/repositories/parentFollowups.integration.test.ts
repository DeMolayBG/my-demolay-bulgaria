/// <reference types="node" />
/**
 * Integration test of the follow-ups of M2g, M2h and M2j against the stack: comments on a parents'
 * post (20260101985010), a parent's phone switch for a linked minor (20260101990500) and the
 * obligatory-day guidance (20260101985100). The phone switch and the guide are put back at the end;
 * the fictional post and its comment stay.
 */
import { afterAll, describe, expect, it } from 'vitest';

import { ForbiddenError } from '@/data/errors';
import { idempotent } from '@/data/requestId';
import { personaTable } from '@/test/stack/env';

import { disposeAll, signIn } from '../testing/peopleStack';

afterAll(() => disposeAll());

describe('comments on a parents’ post', () => {
  it('lets a member comment on a published parents’ post and counts it', async () => {
    const parent = await signIn('u-parent');
    const admin = await signIn('u-admin');
    const member = await signIn('u-member');
    const post = await idempotent(() =>
      parent.parents.submit({
        kind: 'idea',
        title: 'Fictional integration idea',
        body: 'A fictional idea for the integration test.',
      }),
    );
    await idempotent(() => admin.parents.approve(post.id));
    expect((await member.parents.get(post.id)).status).toBe('published');

    const comment = await idempotent(() =>
      member.comments.add('parent_post', post.id, 'A fictional comment.'),
    );
    expect(comment.mine).toBe(true);
    const page = await member.comments.list('parent_post', post.id);
    expect(page.items.map((c) => c.id)).toContain(comment.id);
    expect(page.canHide).toBe(false);
    expect((await admin.comments.list('parent_post', post.id)).canHide).toBe(true);
    expect(await member.comments.counts('parent_post', [post.id])).toEqual({ [post.id]: 1 });
  });
});

describe('a parent’s phone switch for a linked minor', () => {
  it('turns a category off, the minor sees it, and it is put back', async () => {
    const parent = await signIn('u-parent');
    const member = await signIn('u-member');
    const childId = personaTable()['u-member']?.id ?? '';
    const [child] = await parent.parents.minorPushList();
    expect(child?.childId).toBe(childId);

    const saved = await idempotent(() => parent.parents.setMinorPush(childId, false, ['events']));
    expect(saved.offCategories).toEqual(['events']);
    expect((await member.engagement.pushStatus(null)).parentOff).toEqual({
      allOff: false,
      categories: ['events'],
    });
    await expect(
      idempotent(() => member.parents.setMinorPush(childId, true, [])),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await idempotent(() => parent.parents.setMinorPush(childId, false, []));
    expect((await member.engagement.pushStatus(null)).parentOff).toBeNull();
  });
});

describe('obligatory-day guidance', () => {
  it('reads the seven days; only a system administrator changes one', async () => {
    const member = await signIn('u-member');
    const admin = await signIn('u-admin');
    const guides = await member.events.obligatoryDayGuides();
    expect(guides.map((g) => g.day)).toEqual([
      'frank_land',
      'comfort',
      'patriots',
      'devotional',
      'educational',
      'parents',
      'government',
    ]);
    const comfort = guides[1]!;
    const input = { window: comfort.window, ideas: comfort.ideas };
    await expect(
      idempotent(() => member.events.setObligatoryDayGuide('comfort', input)),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const changed = await idempotent(() =>
      admin.events.setObligatoryDayGuide('comfort', {
        ...input,
        window: { bg: 'Целия декември', en: 'All of December' },
      }),
    );
    expect(changed[1]?.window.en).toBe('All of December');
    const restored = await idempotent(() => admin.events.setObligatoryDayGuide('comfort', input));
    expect(restored[1]?.window).toEqual(comfort.window);

    // Ideas (20260101985110): a member proposes, a national officer approves, the guidance shows it.
    const officer = await signIn('u-national-officer');
    const mine = await idempotent(() =>
      member.events.proposeObligatoryDayIdea('comfort', 'Integration idea'),
    );
    expect(mine[0]).toMatchObject({ body: 'Integration idea', status: 'pending', proposer: null });
    await expect(member.events.obligatoryDayIdeaQueue()).rejects.toBeInstanceOf(ForbiddenError);
    const queue = await officer.events.obligatoryDayIdeaQueue();
    const proposal = queue.find((idea) => idea.id === mine[0]!.id);
    expect(proposal?.proposer?.id).toBeTruthy();
    await idempotent(() =>
      officer.events.decideObligatoryDayIdea(mine[0]!.id, {
        kind: 'approve',
        bg: 'Идея от теста',
        en: 'Integration idea',
      }),
    );
    const after = await member.events.obligatoryDayGuides();
    expect(after[1]?.ideas.en.at(-1)).toBe('Integration idea');
    expect((await member.events.myObligatoryDayIdeas())[0]?.status).toBe('approved');
    await idempotent(() => admin.events.setObligatoryDayGuide('comfort', input));
  });
});
