# @demolay-bg/brand

The shared brand of `apps/member` and `apps/web`. The rules are in [docs/DESIGN-SYSTEM.md](../../docs/DESIGN-SYSTEM.md).

| Path | What |
|---|---|
| `tokens.css` | The colour tokens and their Tailwind theme (light theme). Import before `base.css` |
| `base.css` | Focus rings, touch targets, headings, the Bulgarian display rule, reduced motion |
| `fonts.css`, `fonts/lato` | The self-hosted typefaces |
| `logos/` | The official marks. Never recolour, stretch, rotate or outline them |
| `photos/` | CC0 photos of Bulgarian landmarks (Wikimedia Commons). Never present them as DeMolay events, members or venues |

The member app serves `/brand/*` and `/images/*` from its own `public` folder, because its seed data and its
offline cache name those addresses. Those files must stay byte-identical to the ones here:
`apps/member/src/lib/brand.test.ts` checks it.
