"use client";

import { useMemo, useState } from "react";
import { geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { FeatureCollection, Geometry } from "geojson";
import type { GeometryCollection, Topology } from "topojson-specification";
import statesTopo from "us-atlas/states-albers-10m.json";
import { US_STATES } from "@/lib/us-location";
import { useTheme } from "@/lib/theme";

// One hue, light -> dark (sequential): more alumni = darker green. States with
// nobody stay the neutral surface so "zero" never reads as "a few".
// Even the lightest step is ~2:1 against white so a state with one alum
// clearly reads as "some", not as empty.
const RAMP_LIGHT = ["#7bc394", "#55aa76", "#36955f", "#1f7a46", "#135f35", "#0a4325"];
// On a dark page "more" has to mean brighter, so the dark ramp runs the other way.
const RAMP_DARK = ["#1f5a37", "#25724a", "#2f9558", "#4cb174", "#7cc898", "#b2e2c1"];
const RAMP = RAMP_LIGHT; // length and bins are the same for both
const EMPTY = "var(--map-empty)";
const STROKE = "var(--map-stroke)";

const NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATES).map(([code, name]) => [name, code]),
);

type StateFeature = { code: string; name: string; d: string };

const topo = statesTopo as unknown as Topology<{ states: GeometryCollection<{ name: string }> }>;
// The atlas is already projected (Albers USA, 975 x 610), so no projection here.
const STATES: StateFeature[] = (
  feature(topo, topo.objects.states) as unknown as FeatureCollection<Geometry, { name: string }>
).features.map((f) => ({
  code: NAME_TO_CODE[f.properties.name] ?? f.properties.name,
  name: f.properties.name,
  d: geoPath()(f) ?? "",
}));

function bins(max: number): number[] {
  // Upper bounds for each colour step. Up to 6 alumni: one step per person.
  // Beyond that, steps grow geometrically so one big state (New York) doesn't
  // push every other state into the lightest shade.
  if (max <= RAMP.length) return RAMP.map((_, i) => i + 1);
  const edges: number[] = [];
  RAMP.forEach((_, i) => {
    const e = Math.max((edges[i - 1] ?? 0) + 1, Math.ceil(max ** ((i + 1) / RAMP.length)));
    edges.push(i === RAMP.length - 1 ? max : e);
  });
  return edges;
}

export default function AlumniMap({
  counts,
  selected,
  onSelect,
}: {
  counts: Record<string, number>;
  selected: string | null;
  onSelect: (code: string | null) => void;
}) {
  const [hover, setHover] = useState<{ code: string; name: string; x: number; y: number } | null>(null);
  const ramp = useTheme().resolved === "dark" ? RAMP_DARK : RAMP_LIGHT;
  const max = Math.max(0, ...Object.values(counts));
  const edges = useMemo(() => bins(max), [max]);
  const color = (n: number) => (n <= 0 ? EMPTY : ramp[Math.max(0, edges.findIndex((e) => n <= e))]);

  return (
    <div className="relative">
      <svg
        viewBox="0 0 975 610"
        className="h-auto w-full"
        role="img"
        aria-label="Map of the United States shaded by number of alumni in each state"
        onMouseLeave={() => setHover(null)}
      >
        {STATES.map((s) => {
          const n = counts[s.code] ?? 0;
          const isSel = selected === s.code;
          return (
            <path
              key={s.code}
              d={s.d}
              style={{ fill: color(n), stroke: isSel ? "hsl(var(--foreground))" : STROKE }}
              strokeWidth={isSel ? 2.5 : 1}
              className={n > 0 ? "cursor-pointer transition-opacity hover:opacity-80" : ""}
              tabIndex={n > 0 ? 0 : -1}
              aria-label={`${s.name}: ${n} alumni`}
              onMouseMove={(e) => {
                const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setHover({ code: s.code, name: s.name, x: e.clientX - box.left, y: e.clientY - box.top });
              }}
              onFocus={() => setHover({ code: s.code, name: s.name, x: 16, y: 16 })}
              onBlur={() => setHover(null)}
              onClick={() => n > 0 && onSelect(isSel ? null : s.code)}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && n > 0) {
                  e.preventDefault();
                  onSelect(isSel ? null : s.code);
                }
              }}
            />
          );
        })}
      </svg>

      {hover && (
        <div
          className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border bg-card px-2.5 py-1.5 text-xs shadow-md"
          style={{ left: hover.x + 12, top: hover.y + 12 }}
        >
          <span className="font-semibold tabular-nums">{counts[hover.code] ?? 0}</span>{" "}
          <span className="text-muted-foreground">
            {(counts[hover.code] ?? 0) === 1 ? "alum" : "alumni"} in {hover.name}
          </span>
        </div>
      )}

      {/* Legend */}
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-4 rounded-sm border" style={{ background: EMPTY }} /> 0
        </span>
        <span className="flex items-center">
          {ramp.map((c, i) => (
            <span key={c} className="flex flex-col items-center">
              <span className="h-2.5 w-10" style={{ background: c, marginRight: 1 }} />
              <span className="tabular-nums">
                {(() => {
                  const lo = i === 0 ? 1 : edges[i - 1] + 1;
                  return lo === edges[i] ? lo : `${lo}–${edges[i]}`;
                })()}
              </span>
            </span>
          )).slice(0, max <= RAMP.length ? Math.max(1, max) : RAMP.length)}
        </span>
        <span className="ml-auto">Click a state to filter</span>
      </div>
    </div>
  );
}
