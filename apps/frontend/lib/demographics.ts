/** Shared labels for the optional diversity questions (see apps/backend/app/modules/ops/demographics.py). */

export type Gender = "woman" | "man" | "non_binary" | "self_describe" | "prefer_not";
export type RaceAnswer =
  | "asian" | "black" | "hispanic" | "white" | "native_american" | "pacific_islander" | "mena" | "prefer_not";

export interface MyDemographics {
  gender: Gender | null;
  race: RaceAnswer[];
  is_international: boolean | null;
}

export const GENDER_LABELS: Record<Gender, string> = {
  woman: "Woman",
  man: "Man",
  non_binary: "Non-binary",
  self_describe: "Another identity",
  prefer_not: "Prefer not to say",
};

export const RACE_LABELS: Record<RaceAnswer, string> = {
  asian: "Asian",
  black: "Black or African American",
  hispanic: "Hispanic or Latino",
  white: "White",
  native_american: "American Indian or Alaska Native",
  pacific_islander: "Native Hawaiian or Pacific Islander",
  mena: "Middle Eastern or North African",
  prefer_not: "Prefer not to say",
};

/** Buckets in the summary: one per person, the way Cornell reports. */
export const RACE_BUCKET_LABELS: Record<string, string> = {
  asian: "Asian",
  white: "White",
  hispanic: "Hispanic or Latino",
  black: "Black",
  two_or_more: "Two or more races",
  international: "International",
  native_american: "American Indian / Alaska Native",
  pacific_islander: "Pacific Islander",
  mena: "Middle Eastern / North African",
  unknown: "Not reported",
};

export interface DemographicsSummary {
  active_members: number;
  responded: number;
  min_group: number;
  /** null = fewer than min_group (hidden so no one can be singled out). */
  gender: Record<string, number | null>;
  race: Record<string, number | null>;
  cornell: { source: string; gender: Record<string, number>; race: Record<string, number> };
  estimate: { source: string; n: number; manual?: boolean; gender: Record<string, number>; race: Record<string, number> };
}
