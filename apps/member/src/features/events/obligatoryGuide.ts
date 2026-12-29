/** Obligatory-day guidance (20260101985100): the editor keeps one idea per line; empty lines are dropped. */
export function ideasFromText(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
