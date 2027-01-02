import { describe, expect, it } from 'vitest';

import { renderWithProviders, screen } from '@/test';

import { MobileTopBar } from './MobileNav';

function topBarTitle(route: string) {
  const { container } = renderWithProviders(<MobileTopBar />, { route });
  const bar = container.querySelector('[data-slot="mobile-top-bar"]');
  return bar?.querySelector('p')?.textContent;
}

describe('MobileTopBar', () => {
  it('names the section on a section page', () => {
    expect(topBarTitle('/profile')).toBe('Profile');
  });

  it('names the welcome and onboarding flows, not the Profile section they sit in', () => {
    expect(topBarTitle('/welcome')).toBe('Welcome');
  });

  it('names the onboarding questions', () => {
    expect(topBarTitle('/onboarding')).toBe('Onboarding questions');
    expect(screen.queryByText('Profile')).not.toBeInTheDocument();
  });
});
