import { createContext, useContext } from 'react';

export interface IntroContextValue {
  /** Opens the welcome page (More and Help). */
  openWelcome: () => void;
  /** Opens the install guide (More and Help). */
  openInstall: () => void;
}

export const IntroContext = createContext<IntroContextValue | null>(null);

/** The welcome page and install guide openers, or null outside the signed-in shell. */
export function useIntro(): IntroContextValue | null {
  return useContext(IntroContext);
}
