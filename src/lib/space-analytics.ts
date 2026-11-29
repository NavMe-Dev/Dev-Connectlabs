export type CountryVisits = {
  country: string | null;
  inspections: number;
};

export type LanguageVisits = {
  language: string | null;
  inspections: number;
};

export type InspectionBucket = CountryVisits & LanguageVisits;

export type SpaceVisits = {
  space_id: string;
  office_number: string | null;
  name: string | null;
  inspections: number;
  countries: CountryVisits[];
  inspection_breakdown?: InspectionBucket[];
};

function inspectionBuckets(space: SpaceVisits) {
  if (space.inspection_breakdown) return space.inspection_breakdown;

  const legacy = space.countries
    .filter(({ inspections }) => inspections > 0)
    .map(({ country, inspections }): InspectionBucket => ({
      country,
      inspections,
      language: null,
    }));
  const unclassified =
    space.inspections -
    legacy.reduce((total, entry) => total + entry.inspections, 0);
  if (unclassified > 0) {
    legacy.push({ country: null, language: null, inspections: unclassified });
  }
  return legacy;
}

function addCount(
  counts: Map<string | null, number>,
  value: string | null,
  inspections: number,
) {
  if (inspections > 0) {
    counts.set(value, (counts.get(value) ?? 0) + inspections);
  }
}

function rank(counts: Map<string | null, number>) {
  return [...counts.entries()].sort(([first, a], [second, b]) => {
    if (a !== b || first === second) return b - a;
    if (first === null) return 1;
    if (second === null) return -1;
    return first < second ? -1 : 1;
  });
}

function countriesFrom(counts: Map<string | null, number>): CountryVisits[] {
  return rank(counts).map(([country, inspections]) => ({
    country,
    inspections,
  }));
}

export function summarizeAnalytics(spaces: readonly SpaceVisits[]) {
  let inspections = 0;
  let activeSpaces = 0;
  const countries = new Map<string | null, number>();
  const languages = new Map<string | null, number>();

  for (const space of spaces) {
    inspections += space.inspections;
    if (space.inspections > 0) activeSpaces++;
    for (const entry of inspectionBuckets(space)) {
      addCount(countries, entry.country, entry.inspections);
      addCount(languages, entry.language, entry.inspections);
    }
  }

  const unknownLanguage = languages.get(null);
  languages.delete(null);
  const rankedLanguages = rank(languages).map(
    ([language, inspections]): LanguageVisits => ({ language, inspections }),
  );
  if (unknownLanguage)
    rankedLanguages.push({ language: null, inspections: unknownLanguage });

  return {
    inspections,
    activeSpaces,
    countries: countriesFrom(countries),
    languages: rankedLanguages,
  };
}

export function filterAnalyticsSpaces(
  spaces: SpaceVisits[],
  {
    country = "all",
    language = "all",
    includeUninspected = false,
  }: { country?: string; language?: string; includeUninspected?: boolean } = {},
) {
  const filtered = country !== "all" || language !== "all";
  return spaces.flatMap((space) => {
    const breakdown = inspectionBuckets(space).filter(
      (entry) =>
        entry.inspections > 0 &&
        (country === "all" || (entry.country ?? "unknown") === country) &&
        (language === "all" || (entry.language ?? "unknown") === language),
    );
    const counts = new Map<string | null, number>();
    let inspections = 0;
    for (const entry of breakdown) {
      addCount(counts, entry.country, entry.inspections);
      inspections += entry.inspections;
    }
    if (filtered && !inspections && !includeUninspected) return [];
    return {
      ...space,
      inspections: filtered ? inspections : space.inspections,
      countries: countriesFrom(counts),
      inspection_breakdown: breakdown,
    };
  });
}
