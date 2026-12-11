import type { AgyModelInfo } from "../types";

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export interface ModelFamilyGroup {
  familyId: string;
  label: string;
  defaultModelId: string;
  variants: Partial<Record<EffortLevel, string>>;
  supportedEfforts: EffortLevel[];
}

const EFFORT_SUFFIXES: EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];

export function parseModelEffort(modelId?: string | null): {
  familyId: string;
  effort: EffortLevel | null;
} {
  const clean = (modelId || "").trim();
  const lower = clean.toLowerCase();
  for (const eff of EFFORT_SUFFIXES) {
    const suf = `-${eff}`;
    if (lower.endsWith(suf) && clean.length > suf.length) {
      return {
        familyId: clean.slice(0, clean.length - suf.length),
        effort: eff,
      };
    }
  }
  return { familyId: clean, effort: null };
}

function cleanFamilyLabel(rawLabel: string): string {
  return rawLabel
    .replace(/\s*\((low|medium|high|xhigh|max)\)\s*$/i, "")
    .trim();
}

export function groupAgyModels(models: AgyModelInfo[]): ModelFamilyGroup[] {
  const order: string[] = [];
  const map = new Map<string, ModelFamilyGroup>();

  for (const m of models) {
    const parsed = parseModelEffort(m.id);
    let grp = map.get(parsed.familyId);
    if (!grp) {
      grp = {
        familyId: parsed.familyId,
        label: cleanFamilyLabel(m.label || parsed.familyId),
        defaultModelId: m.id,
        variants: {},
        supportedEfforts: [],
      };
      map.set(parsed.familyId, grp);
      order.push(parsed.familyId);
    }

    if (parsed.effort) {
      grp.variants[parsed.effort] = m.id;
      if (!grp.supportedEfforts.includes(parsed.effort)) {
        grp.supportedEfforts.push(parsed.effort);
      }
      if (parsed.effort === "medium") {
        grp.defaultModelId = m.id;
      }
    } else {
      grp.defaultModelId = m.id;
    }
  }

  return order.map((k) => {
    const grp = map.get(k)!;
    grp.supportedEfforts.sort(
      (a, b) => EFFORT_LEVELS.indexOf(a) - EFFORT_LEVELS.indexOf(b)
    );
    if (grp.supportedEfforts.length > 0 && !grp.variants.medium) {
      grp.defaultModelId =
        grp.variants.high ||
        grp.variants[grp.supportedEfforts[0]] ||
        grp.defaultModelId;
    }
    return grp;
  });
}

export function resolveVariantForEffort(
  group: ModelFamilyGroup,
  effort: string | null | undefined
): { modelId: string; snappedEffort: EffortLevel | null } {
  if (group.supportedEfforts.length === 0) {
    return {
      modelId: group.defaultModelId,
      snappedEffort: (effort as EffortLevel) || null,
    };
  }

  const normalized = (effort || "medium").toLowerCase() as EffortLevel;
  if (group.variants[normalized]) {
    return { modelId: group.variants[normalized]!, snappedEffort: normalized };
  }

  const targetIdx = Math.max(0, EFFORT_LEVELS.indexOf(normalized));
  let best = group.supportedEfforts[0];
  let bestDist = Infinity;
  for (const cand of group.supportedEfforts) {
    const d = Math.abs(EFFORT_LEVELS.indexOf(cand) - targetIdx);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return {
    modelId: group.variants[best] || group.defaultModelId,
    snappedEffort: best,
  };
}

export function formatEffortLabel(effort?: string | null): string {
  switch ((effort || "").toLowerCase()) {
    case "low":
      return "Low";
    case "medium":
      return "Medium";
    case "high":
      return "High";
    case "xhigh":
      return "XHigh";
    case "max":
      return "Max";
    default:
      return "Auto";
  }
}
