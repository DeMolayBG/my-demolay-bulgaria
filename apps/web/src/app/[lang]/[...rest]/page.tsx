import { notFound } from 'next/navigation';

/** Every address under a language that no page has: a 404 inside the site's layout. */
export default function Page(): never {
  notFound();
}
