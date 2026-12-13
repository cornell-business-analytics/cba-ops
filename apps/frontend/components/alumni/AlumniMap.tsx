"use client";

import { useMemo, useState } from "react";
import { geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { FeatureCollection, Geometry } from "geojson";
import type { GeometryCollection, Topology } from "topojson-specification";
import statesTopo from "us-atlas/states-albers-10m.json";
import { US_STATES } from "@/lib/us-location";

// One hue, light -> dark (sequential): more alumni = darker green. States with
// nobody stay the neutral surface so "zero" never reads as "a few".
const RAMP = ["#d8eedf", "#a6d8b6", "#6dbb8a", "#2f9558", "#1a7a3c", "#0f5228"];
const EMPTY = "#eef0ef";
const STROKE = "#ffffff";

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
  // Upper bounds for each colour step; small clubs get one step per person.
  if (max <= RAMP.length) return RAMP.map((_, i) => i + 1);
  const step = Math.ceil(max / RAMP.length);
  return RAMP.map((_, i) => (i + 1) * step);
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
  const max = Math.max(0, ...Object.values(counts));
  const edges = useMemo(() => bins(max), [max]);
  const color = (n: number) => (n <= 0 ? EMPTY : RAMP[Math.max(0, edges.findIndex((e) => n <= e))]);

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
              fill={color(n)}
              stroke={isSel ? "#0b1f14" : STROKE}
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
          className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border bg-white px-2.5 py-1.5 text-xs shadow-md"
          style={{ left: hover.x + 12, top: hover.y + 12 }}
        >
          <span className="font-semibold tabular-nums">{counts[hover.code] ?? 0}</span>{" "}
          <span className="text-muted-foreground">
            {(counts[hover.code] ?? 0) === 1 ? "alum" : "alumni"} · {hover.name}
          </span>
        </div>
      )}

      {/* Legend */}
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="h-2.5 w-4 rounded-sm border" style={{ background: EMPTY }} /> 0
        </span>
        <span className="flex items-center">
          {RAMP.map((c, i) => (
            <span key={c} className="flex flex-col items-center">
              <span className="h-2.5 w-7" style={{ background: c, marginRight: 1 }} />
              <span className="tabular-nums">
                {i === 0 ? 1 : edges[i - 1] + 1 === edges[i] ? edges[i] : `${edges[i - 1] + 1}–${edges[i]}`}
              </span>
            </span>
          )).slice(0, max <= RAMP.length ? Math.max(1, max) : RAMP.length)}
        </span>
        <span className="ml-auto">Click a state to filter</span>
      </div>
    </div>
  );
}
