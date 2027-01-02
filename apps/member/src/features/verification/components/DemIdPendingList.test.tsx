import { describe, expect, it, vi } from 'vitest';

import { ConflictError } from '@/data/errors';
import { repositories } from '@/data/registry';
import type { DemIdPendingRow } from '@/domain';
import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import VerificationQueuePage from '../pages/VerificationQueuePage';

const ROW: DemIdPendingRow = {
  userId: 'u-nodem',
  displayName: { en: 'Nova Nodem', bg: 'Нова Нодем' },
  chapterId: 'ch-1',
  memberType: 'active',
  status: 'active',
  createdAt: '2027-01-02T10:00:00.000Z',
  viaInvitation: true,
};

function renderDemId(
  persona: 'national_coordinator' | 'chapter_chairman' = 'national_coordinator',
) {
  return renderWithProviders(<VerificationQueuePage />, {
    route: '/verification?view=demId',
    path: '/verification',
    persona,
  });
}

describe('DeM ID pending (owner 2027-01-02)', () => {
  it('lists members without a DeM ID for a national verifier, accessibly', async () => {
    vi.spyOn(repositories.verifications, 'listDemIdPending').mockResolvedValue([ROW]);
    const { container } = renderDemId();
    expect(await screen.findByText('1 account has no DeM ID yet.')).toBeInTheDocument();
    const card = screen
      .getByRole('heading', { level: 2, name: 'Nova Nodem' })
      .closest('article') as HTMLElement;
    expect(within(card).getByText(/Invited/)).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('adds the ID, and asks before linking a registry record that holds it', async () => {
    vi.spyOn(repositories.verifications, 'listDemIdPending').mockResolvedValue([ROW]);
    const set = vi
      .spyOn(repositories.verifications, 'setDemId')
      .mockRejectedValueOnce(new ConflictError('accounts.errors.demIdRecordExists'))
      .mockResolvedValueOnce({
        userId: 'u-nodem',
        demId: 'DEM-ND-0001',
        personId: 'p-1',
        linked: true,
      });
    const { user } = renderDemId();
    await user.click(await screen.findByRole('button', { name: 'Add a DeM ID for Nova Nodem' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Add DeM ID' });
    await user.type(within(dialog).getByLabelText('DeM ID'), 'dem-nd-0001');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    const link = await screen.findByRole('alertdialog', { name: 'Link the registry record?' });
    expect(within(link).getByText(/already holds DEM-ND-0001/)).toBeInTheDocument();
    await user.click(within(link).getByRole('button', { name: 'Link the record' }));
    expect(set).toHaveBeenLastCalledWith({
      userId: 'u-nodem',
      demId: 'DEM-ND-0001',
      linkRecord: true,
    });
    expect(set).toHaveBeenCalledWith({
      userId: 'u-nodem',
      demId: 'DEM-ND-0001',
      linkRecord: false,
    });
  });

  it('is not offered to a chapter chairman', async () => {
    renderDemId('chapter_chairman');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'DeM ID pending' })).not.toBeInTheDocument();
    expect(screen.queryByText(/has no DeM ID yet/)).not.toBeInTheDocument();
  });
});
