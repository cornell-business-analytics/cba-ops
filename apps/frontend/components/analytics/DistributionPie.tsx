"use client";

import { Tooltip, ResponsiveContainer, Cell, PieChart, Pie, Legend } from "recharts";

const PIE_COLORS = [
  "#1a7a3c", "#2a9e52", "#4DB8A0", "#818cf8", "#f59e0b",
  "#22d3ee", "#f43f5e", "#a78bfa", "#fb923c", "#34d399",
  "#60a5fa", "#e879f9", "#facc15", "#38bdf8", "#4ade80",
];

export interface PieDatum {
  name: string;
  value: number;
}

/** Recharts pie, loaded lazily by the analytics page (recharts is ~100 kB). */
export default function DistributionPie({
  data,
  height,
  radius,
  cy = "50%",
  variant,
}: {
  data: PieDatum[];
  height: number;
  radius: number;
  cy?: string;
  variant: "named" | "percent";
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          cx="50%"
          cy={cy}
          outerRadius={radius}
          label={({ name, percent }) =>
            variant === "named"
              ? `${name} (${(percent * 100).toFixed(0)}%)`
              : percent > 0.05
                ? `${(percent * 100).toFixed(0)}%`
                : ""
          }
          labelLine={false}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
          ))}
        </Pie>
        <Tooltip formatter={(v, name) => (variant === "named" ? [`${v} members`] : [`${v} members`, name])} />
        <Legend />
      </PieChart>
    </ResponsiveContainer>
  );
}
