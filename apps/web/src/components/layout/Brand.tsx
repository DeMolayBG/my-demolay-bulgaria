import Image from 'next/image';

import logo from '@demolay-bg/brand/logos/demolay-international-logo.png';
import { cn } from '@web/lib/cn';

/**
 * DeMolay International's full-colour lockup on its own white plate: it may only stand on white or a
 * light neutral. The white file of DESIGN-SYSTEM.md §2 holds only the stars and the shield, without
 * the name, so it cannot stand for the lockup on Oxford Blue (DECISIONS 2026-12-31).
 */
export function LogoPlate({ alt, className }: { alt: string; className?: string }) {
  return (
    <span className={cn('inline-block shrink-0 rounded-md bg-white px-2.5 py-2', className)}>
      <Image
        src={logo}
        alt={alt}
        width={1220}
        height={393}
        sizes="200px"
        className="h-auto w-full"
      />
    </span>
  );
}
