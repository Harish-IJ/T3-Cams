import { msg, type Msg } from "gt-react";

export const CAM_COLORS = [
  "sky",
  "emerald",
  "violet",
  "amber",
  "lime",
  "cyan",
  "indigo",
  "orange",
  "pink",
  "teal",
] as const;

export type CamColor = (typeof CAM_COLORS)[number];

const CAM_COLOR_SET: ReadonlySet<string> = new Set(CAM_COLORS);

export function isCamColor(value: unknown): value is CamColor {
  return typeof value === "string" && CAM_COLOR_SET.has(value);
}

export function pickRandomCamColor(
  usedColors?: Iterable<CamColor>,
  rng: () => number = Math.random,
): CamColor {
  const used = usedColors ? new Set(usedColors) : null;
  const unused = used ? CAM_COLORS.filter((color) => !used.has(color)) : CAM_COLORS;
  const pool = unused.length > 0 ? unused : CAM_COLORS;
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)));
  return pool[index]!;
}

interface CamColorStyle {
  readonly label: string | Msg;
  readonly dotClass: string;
  readonly textClass: string;
  readonly sendTextClass: string;
  readonly activeRingClass: string;
  readonly activeBorderClass: string;
  readonly activeHeaderBgClass: string;
  readonly swatchHex: string;
}

export const CAM_COLOR_STYLES: Record<CamColor, CamColorStyle> = {
  sky: {
    label: msg({ context: "colour name, cam colour" })`Sky`,
    dotClass: "bg-sky-500",
    textClass: "text-sky-500",
    sendTextClass: "text-zinc-950",
    activeRingClass: "ring-sky-500/70",
    activeBorderClass: "border-sky-500/60",
    activeHeaderBgClass: "bg-sky-500/12",
    swatchHex: "#0ea5e9",
  },
  emerald: {
    label: msg({ context: "colour name, cam colour" })`Emerald`,
    dotClass: "bg-emerald-500",
    textClass: "text-emerald-500",
    sendTextClass: "text-zinc-950",
    activeRingClass: "ring-emerald-500/70",
    activeBorderClass: "border-emerald-500/60",
    activeHeaderBgClass: "bg-emerald-500/12",
    swatchHex: "#10b981",
  },
  violet: {
    label: msg({ context: "colour name, cam colour" })`Violet`,
    dotClass: "bg-violet-500",
    textClass: "text-violet-500",
    sendTextClass: "text-white",
    activeRingClass: "ring-violet-500/70",
    activeBorderClass: "border-violet-500/60",
    activeHeaderBgClass: "bg-violet-500/12",
    swatchHex: "#7c3aed",
  },
  amber: {
    label: msg({ context: "colour name, cam colour" })`Amber`,
    dotClass: "bg-amber-500",
    textClass: "text-amber-500",
    sendTextClass: "text-zinc-950",
    activeRingClass: "ring-amber-500/70",
    activeBorderClass: "border-amber-500/60",
    activeHeaderBgClass: "bg-amber-500/12",
    swatchHex: "#f59e0b",
  },
  lime: {
    label: msg({ context: "colour name, cam colour" })`Lime`,
    dotClass: "bg-lime-500",
    textClass: "text-lime-500",
    sendTextClass: "text-zinc-950",
    activeRingClass: "ring-lime-500/70",
    activeBorderClass: "border-lime-500/60",
    activeHeaderBgClass: "bg-lime-500/12",
    swatchHex: "#84cc16",
  },
  cyan: {
    label: msg({ context: "colour name, cam colour" })`Cyan`,
    dotClass: "bg-cyan-500",
    textClass: "text-cyan-500",
    sendTextClass: "text-zinc-950",
    activeRingClass: "ring-cyan-500/70",
    activeBorderClass: "border-cyan-500/60",
    activeHeaderBgClass: "bg-cyan-500/12",
    swatchHex: "#06b6d4",
  },
  indigo: {
    label: msg({ context: "colour name, cam colour" })`Indigo`,
    dotClass: "bg-indigo-500",
    textClass: "text-indigo-500",
    sendTextClass: "text-white",
    activeRingClass: "ring-indigo-500/70",
    activeBorderClass: "border-indigo-500/60",
    activeHeaderBgClass: "bg-indigo-500/12",
    swatchHex: "#6366f1",
  },
  orange: {
    label: msg({ context: "colour name, cam colour" })`Orange`,
    dotClass: "bg-orange-500",
    textClass: "text-orange-500",
    sendTextClass: "text-zinc-950",
    activeRingClass: "ring-orange-500/70",
    activeBorderClass: "border-orange-500/60",
    activeHeaderBgClass: "bg-orange-500/12",
    swatchHex: "#f97316",
  },
  pink: {
    label: msg({ context: "colour name, cam colour" })`Pink`,
    dotClass: "bg-pink-500",
    textClass: "text-pink-500",
    sendTextClass: "text-white",
    activeRingClass: "ring-pink-500/70",
    activeBorderClass: "border-pink-500/60",
    activeHeaderBgClass: "bg-pink-500/12",
    swatchHex: "#db2777",
  },
  teal: {
    label: msg({ context: "colour name, cam colour" })`Teal`,
    dotClass: "bg-teal-500",
    textClass: "text-teal-500",
    sendTextClass: "text-zinc-950",
    activeRingClass: "ring-teal-500/70",
    activeBorderClass: "border-teal-500/60",
    activeHeaderBgClass: "bg-teal-500/12",
    swatchHex: "#14b8a6",
  },
};
