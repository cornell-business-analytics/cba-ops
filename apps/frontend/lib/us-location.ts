// Turns free-text locations ("Boston, MA", "NYC", "San Francisco, California",
// "London, UK") into a US state, or flags them as outside the US.

export const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
  LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATES).map(([code, name]) => [name.toLowerCase(), code]),
);

// Common ways people write big US cities without a state.
const CITY_TO_CODE: Record<string, string> = {
  nyc: "NY", "new york city": "NY", manhattan: "NY", brooklyn: "NY", ithaca: "NY",
  sf: "CA", "san francisco": "CA", "bay area": "CA", "sf bay area": "CA", "los angeles": "CA", la: "CA",
  "palo alto": "CA", "menlo park": "CA", "mountain view": "CA", "san jose": "CA", "san diego": "CA",
  boston: "MA", cambridge: "MA", chicago: "IL", seattle: "WA", "washington dc": "DC",
  "washington, dc": "DC", "washington d.c.": "DC", dc: "DC", "d.c.": "DC", philadelphia: "PA", philly: "PA",
  pittsburgh: "PA", austin: "TX", dallas: "TX", houston: "TX", atlanta: "GA", miami: "FL",
  denver: "CO", "salt lake city": "UT", charlotte: "NC", nashville: "TN", minneapolis: "MN",
  detroit: "MI", phoenix: "AZ", portland: "OR", baltimore: "MD", "jersey city": "NJ", hoboken: "NJ",
  stamford: "CT", greenwich: "CT",
};

const NON_US = new Set([
  "uk", "united kingdom", "england", "london", "canada", "toronto", "vancouver", "montreal",
  "india", "china", "hong kong", "singapore", "japan", "tokyo", "korea", "seoul", "germany",
  "france", "paris", "spain", "madrid", "italy", "switzerland", "zurich", "netherlands",
  "amsterdam", "ireland", "dublin", "australia", "sydney", "brazil", "mexico", "israel", "uae",
  "dubai", "taiwan", "philippines", "vietnam", "indonesia", "nigeria", "south africa",
]);

export type Placed = { kind: "us"; state: string } | { kind: "abroad"; place: string } | { kind: "unknown" };

export function placeLocation(raw: string | null | undefined): Placed {
  if (!raw || !raw.trim()) return { kind: "unknown" };
  const text = raw.trim();
  const lower = text.toLowerCase().replace(/\s+/g, " ");
  if (CITY_TO_CODE[lower]) return { kind: "us", state: CITY_TO_CODE[lower] };

  const parts = lower.split(",").map((p) => p.trim()).filter(Boolean);
  // Look from the end: "Austin, TX, USA" -> TX.
  for (const part of [...parts].reverse()) {
    const p = part.replace(/\./g, "").replace(/^(usa|us|united states)$/, "");
    if (!p) continue;
    if (p.length === 2 && US_STATES[p.toUpperCase()]) return { kind: "us", state: p.toUpperCase() };
    if (NAME_TO_CODE[p]) return { kind: "us", state: NAME_TO_CODE[p] };
    if (CITY_TO_CODE[p]) return { kind: "us", state: CITY_TO_CODE[p] };
    if (NON_US.has(p)) return { kind: "abroad", place: text };
  }
  if (parts.length > 1 && !/\b(usa|us|united states)\b/.test(lower)) {
    // "City, Somewhere" we don't recognise as a state: treat as abroad.
    return { kind: "abroad", place: text };
  }
  return { kind: "unknown" };
}
