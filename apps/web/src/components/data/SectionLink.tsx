/** The link under a home-page section to the whole list. */
export function SectionLink({ href, children }: { href: string; children: string }) {
  return (
    <p className="mt-6">
      <a
        href={href}
        className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4"
      >
        {children}
      </a>
    </p>
  );
}
