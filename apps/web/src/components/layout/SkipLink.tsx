/** The first thing the keyboard reaches. A plain link, so it works without JavaScript. */
export function SkipLink({ label }: { label: string }) {
  return (
    <a
      href="#main-content"
      className="sr-only rounded-md bg-gold font-bold text-gold-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-3"
    >
      {label}
    </a>
  );
}
