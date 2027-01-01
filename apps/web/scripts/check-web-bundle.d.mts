export const SCANNED: string[];
export const FIXTURE_NEEDLES: string[];
export function scan(files: { file: string; text: string }[]): { file: string; problem: string }[];
