import { useTranslation } from 'react-i18next';

import { COUNTRY_SHAPES, LAND_PATHS, MAP_HEIGHT, MAP_WIDTH } from '../europeOutline';
import { JURISDICTIONS, groupPatternId, groupsInUse } from '../jurisdictions';
import { GroupSwatch } from './GroupPatterns';

/**
 * The bundled map of Europe from Natural Earth (owner, 2026-12-28; Decision 15: no tiles, no third-party
 * request). Every country of the frame is drawn with its borders; each listed country is a link to its
 * jurisdiction's site (new tab), named on the map in the interface language, and its group is shown by
 * colour, pattern and the legend below.
 */
export function EuropeMap({ patternPrefix }: { patternPrefix: string }) {
  const { t } = useTranslation();
  const legendId = `${patternPrefix}-legend`;
  const noteId = `${patternPrefix}-note`;

  return (
    <figure className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-lg border bg-info-soft/40">
        <svg
          role="group"
          aria-label={t('abroad.map.label')}
          aria-describedby={noteId}
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          className="block h-auto w-full"
        >
          <g aria-hidden="true" className="fill-card stroke-muted-foreground/40" strokeWidth="0.8">
            {LAND_PATHS.map((country) => (
              <path key={country.code} d={country.path} strokeLinejoin="round" />
            ))}
          </g>
          {JURISDICTIONS.map((jurisdiction) => {
            const shape = COUNTRY_SHAPES[jurisdiction.code];
            const name = t(`abroad.countries.${jurisdiction.code}`);
            return (
              <a
                key={jurisdiction.code}
                href={jurisdiction.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('abroad.map.countryLink', {
                  name,
                  group: t(`abroad.groups.${jurisdiction.group}`),
                })}
                className="group/country outline-none"
              >
                <path
                  d={shape.path}
                  fill={`url(#${groupPatternId(patternPrefix, jurisdiction.group)})`}
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                  className="stroke-foreground transition-[stroke-width] group-hover/country:stroke-[3] group-focus-visible/country:stroke-ring group-focus-visible/country:stroke-[5]"
                />
              </a>
            );
          })}
          {/* The names on top of every shape, so a neighbour drawn later never hides one (Albania). */}
          <g
            aria-hidden="true"
            className="pointer-events-none fill-foreground stroke-card text-[21px] font-semibold [paint-order:stroke] md:text-[17px]"
            strokeWidth="4"
          >
            {JURISDICTIONS.map((jurisdiction) => {
              const shape = COUNTRY_SHAPES[jurisdiction.code];
              return (
                <text
                  key={jurisdiction.code}
                  x={shape.labelX}
                  y={shape.labelY}
                  textAnchor={shape.labelAnchor}
                  dominantBaseline="middle"
                >
                  {t(`abroad.countries.${jurisdiction.code}`)}
                </text>
              );
            })}
          </g>
        </svg>
      </div>
      <figcaption id={noteId} className="text-sm text-muted-foreground">
        {t('abroad.map.note')}
      </figcaption>
      <div>
        <h3 id={legendId} className="text-sm font-semibold">
          {t('abroad.map.legend')}
        </h3>
        <ul
          aria-labelledby={legendId}
          className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-5"
        >
          {groupsInUse().map((group) => (
            <li key={group} className="flex items-center gap-2 text-sm">
              <GroupSwatch prefix={patternPrefix} group={group} />
              <span>{t(`abroad.groups.${group}`)}</span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}
