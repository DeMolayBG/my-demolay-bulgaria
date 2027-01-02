import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import HomePage from '@/features/home/pages/HomePage';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import ChapterQuestionnairePage from './ChapterQuestionnairePage';

function switchOn() {
  db.setMeta('chapterQuestionnaireOn', true);
}

function renderApp(
  route: string,
  persona: 'active_member' | 'parent' = 'active_member',
  lang: 'en' | 'bg' = 'en',
) {
  return renderWithProviders(
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/chapter/questionnaire" element={<ChapterQuestionnairePage />} />
    </Routes>,
    { route, persona, lang },
  );
}

describe('chapter questionnaire', () => {
  it('says so when the beta switch is off', async () => {
    renderApp('/chapter/questionnaire');
    expect(
      await screen.findByText(/not open right now, or you do not belong to a chapter/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save my answers' })).not.toBeInTheDocument();
  });

  it('prefills what the app knows, saves optional answers and the Home card disappears', async () => {
    switchOn();
    const { user } = renderApp('/');
    const card = await screen.findByRole('heading', {
      level: 2,
      name: 'Help us complete the details of your chapter',
    });
    expect(card).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Answer' }));

    const place = await screen.findByRole('textbox', { name: 'Where does it meet?' });
    expect((place as HTMLInputElement).value).not.toBe('');
    await user.clear(place);
    await user.type(place, 'Fictional hall');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'On which day does the chapter usually meet?' }),
      'tuesday',
    );
    await user.click(screen.getByRole('button', { name: 'Add an event' }));
    const row = screen.getByRole('group', { name: 'Planned event 1' });
    await user.type(within(row).getByRole('textbox', { name: 'Title' }), 'Autumn camp');
    await user.type(
      screen.getByRole('textbox', {
        name: 'What else is missing or wrong in the app for the chapter?',
      }),
      'A photo is missing',
    );
    await user.click(screen.getByRole('radio', { name: 'No' }));
    await user.click(screen.getByRole('button', { name: 'Save my answers' }));

    await screen.findByRole('heading', {
      level: 1,
      name: /Good (morning|afternoon|evening), Martin/,
    });
    expect(db.get('questionnaireResponses', 'u-member:ch-1')?.input).toMatchObject({
      meetingPlace: 'Fictional hall',
      meetingDay: 'tuesday',
      plannedEvents: [{ title: 'Autumn camp' }],
      generalNote: 'A photo is missing',
      mayContact: false,
    });
    expect(
      screen.queryByRole('heading', {
        level: 2,
        name: 'Help us complete the details of your chapter',
      }),
    ).not.toBeInTheDocument();
  });

  it('shows a field error and keeps the answers when the server refuses one', async () => {
    switchOn();
    const { user } = renderApp('/chapter/questionnaire');
    const email = await screen.findByRole('textbox', { name: 'Contact email of the chapter' });
    await user.type(email, 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Save my answers' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(db.list('questionnaireResponses').some((r) => r.userId === 'u-member')).toBe(false);
  });

  it('"Later" hides the card for the session only', async () => {
    switchOn();
    const { user, unmount } = renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Later' }));
    expect(
      screen.queryByRole('heading', {
        level: 2,
        name: 'Help us complete the details of your chapter',
      }),
    ).not.toBeInTheDocument();
    expect(db.list('questionnaireResponses').some((r) => r.userId === 'u-member')).toBe(false);
    unmount();
    window.sessionStorage.clear();
    renderApp('/');
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Help us complete the details of your chapter',
      }),
    ).toBeInTheDocument();
  });

  it('speaks to a parent with "вие" and to a member with "ти"', async () => {
    switchOn();
    const parent = renderApp('/', 'parent', 'bg');
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Помогнете ни да допълним данните на обителта',
      }),
    ).toBeInTheDocument();
    parent.unmount();
    renderApp('/', 'active_member', 'bg');
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Помогни ни да допълним данните на твоята обител',
      }),
    ).toBeInTheDocument();
  });

  it('opens and saves for a parent when the switch is on (2027-01-02)', async () => {
    switchOn();
    const parentId = 'u-parent';
    const chapterId = db.require('members', parentId, 'member').chapterId;
    const { user } = renderApp('/chapter/questionnaire', 'parent', 'bg');
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Помогнете ни да допълним данните на обителта',
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Кажете ни какво знаете/)).toBeInTheDocument();
    expect(screen.queryByText(/не принадлежиш към обител/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Запази отговорите' }));
    await waitFor(() =>
      expect(db.get('questionnaireResponses', `${parentId}:${chapterId}`)).toBeTruthy(),
    );
  });

  it('gives a parent with children in two chapters one form per chapter (2027-01-02)', async () => {
    switchOn();
    const other = db.find(
      'members',
      (m) =>
        m.chapterId === 'ch-2' &&
        m.memberType === 'active' &&
        db.get('users', m.userId)?.status === 'active',
    )[0];
    db.update('members', 'u-parent', (m) => ({
      ...m,
      linkedMemberIds: [...m.linkedMemberIds, other?.userId ?? ''],
    }));
    const { user, container } = renderApp('/chapter/questionnaire', 'parent');
    const names = [db.require('chapters', 'ch-1').name.en, db.require('chapters', 'ch-2').name.en];
    for (const name of names) {
      expect(await screen.findByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    const saves = screen.getAllByRole('button', { name: 'Save my answers' });
    expect(saves).toHaveLength(2);
    await user.click(saves[1] as HTMLElement);
    await waitFor(() => expect(db.get('questionnaireResponses', 'u-parent:ch-2')).toBeTruthy());
    expect(db.get('questionnaireResponses', 'u-parent:ch-1')).toBeUndefined();
    expect(screen.getAllByRole('button', { name: 'Save my answers' })).toHaveLength(2);
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('has no axe violations', async () => {
    switchOn();
    const { container } = renderApp('/chapter/questionnaire');
    await screen.findByRole('button', { name: 'Save my answers' });
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});
