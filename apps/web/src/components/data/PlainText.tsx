/** Stored plain text: a paragraph per blank line, single line breaks kept. Never read as HTML. */
export function PlainText({ text }: { text: string }) {
  return text
    .split(/\r?\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph, index) => (
      <p key={index} className="whitespace-pre-line">
        {paragraph}
      </p>
    ));
}
