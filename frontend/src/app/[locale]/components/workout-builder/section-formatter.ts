import type {
  WorkoutSection,
  SingleMovementSection,
  ComplexSection,
  ConditioningSection,
  TextSection,
  MovementRowData,
} from "./types";

/**
 * Format a rest period in seconds to a human-readable string.
 * e.g. 120 → "2:00", 90 → "1:30", 60 → "1:00", 30 → "0:30"
 */
export function formatRest(seconds: number | null): string {
  if (!seconds && seconds !== 0) return "";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Parse a user-input rest value (Min:Sec or plain seconds) to total seconds.
 * e.g. "1:30" → 90, "2:00" → 120, "90" → 90
 */
export function parseRestToSeconds(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const colonMatch = trimmed.match(/^(\d+):(\d{1,2})$/);
  if (colonMatch) {
    const mm = parseInt(colonMatch[1], 10);
    const ss = parseInt(colonMatch[2], 10);
    return mm * 60 + ss;
  }
  return parseInt(trimmed, 10) || 0;
}

/**
 * Format weight as a human-readable string.
 * Accepts strings like "80kg", "80% 1RM", "BW", "BW+20kg", or numeric.
 */
export function formatWeight(weight: string | null): string {
  if (!weight) return "";
  return weight;
}

/**
 * Parse a user-input interval value into decimal minutes.
 * Accepts "2:30" → 2.5, "1:45" → 1.75, "3" → 3, "0:45" → 0.75
 * Returns NaN for invalid input.
 */
export function parseMinutes(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return NaN;
  // Try mm:ss format
  const colonMatch = trimmed.match(/^(\d+):(\d{1,2})$/);
  if (colonMatch) {
    const mm = parseInt(colonMatch[1], 10);
    const ss = parseInt(colonMatch[2], 10);
    if (ss >= 60) return NaN; // seconds can't exceed 59
    return mm + ss / 60;
  }
  // Try plain number (minutes)
  const num = parseFloat(trimmed);
  return isNaN(num) ? NaN : num;
}

/**
 * Format a decimal minute value for display.
 * 2.5 → "2:30", 3 → "3", 0.75 → "0:45"
 * Returns empty string for invalid input.
 */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes == null || isNaN(minutes)) return "";
  const totalSec = Math.round(minutes * 60);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (s === 0) return String(m);
  return `${m}:${String(s).padStart(2, "0")}`;
}

const SCORE_TYPE_LABELS: Record<string, string> = {
  rounds: "Rounds",
  cal: "Calories",
  meters: "Meters",
  time: "Finish time",
  reps: "Total reps",
  sets: "Sets",
  weight: "Weight",
};

function formatScoreType(scoreType: string | null, rankingDirection?: string | null): string {
  if (!scoreType) return "";
  const label = SCORE_TYPE_LABELS[scoreType] || scoreType;
  const dir = rankingDirection === "Higher" ? " ↑" : rankingDirection === "Lower" ? " ↓" : "";
  return `Score: ${label}${dir}`;
}

/**
 * Format RPE / Effort / Zone lines if present.
 */
function formatIntensity(
  rpe: string | null,
  effort: string | null,
  zone: string | null
): string[] {
  const parts: string[] = [];

  if (rpe) parts.push(`RPE : ${rpe}`);
  if (effort) parts.push(`EFFORT : ${effort}`);
  if (zone) parts.push(`ZONE : ${zone}`);

  return parts.length > 0 ? [parts.join(" - ")] : [];
}

const UNIT_LABELS: Record<string, string> = {
  reps: " Reps",
  cal: " Cal",
  m: "M",
  sec: " Sec",
  watts: " Watts",
  pace: " Pace",
  rpm: " RPM",
  "distance/time": " Dist/Time",
  "calories/time": " Cal/Time",
};

/**
 * Format a single movement row into display text.
 * Output: "Run 200m", "Bench Press 12 reps @ 80kg", "Plank 30 sec"
 */
export function formatMovementRow(
  row: MovementRowData,
  includeWeight: boolean = true
): string {
  let text = "";
  // Reps with unit after the movement name ("X" → "Max reps")
  if (row.reps) {
    const unit = row.unit || "reps";
    const suffix = UNIT_LABELS[unit] ?? ` ${unit}`;
    const repsDisplay = row.reps.toUpperCase() === "X" || row.reps === "Max" ? "Max" : row.reps;
    text += `${repsDisplay}${suffix} `;
  }
  text += row.movement_name;
  // Weight (handles "80kg", "50% 1RM", "BW", etc.)
  if (includeWeight && row.weight) {
    text += ` @ ${row.weight}`;
  }
  const rest = row.restSeconds?.trim();
  if (rest) {
    text += ` / rest ${formatRest(Number(rest))}`;
  }
  return text.trim();
}

/**
 * Format a single movement section into display text.
 */
export function formatSingleMovementSection(
  section: SingleMovementSection
): string[] {
  const lines: string[] = [];

  lines.push(section.movement_name);
  
  // Use movement_sets if available (new multi-set format)
  const movementSets = section.movement_sets?.filter((ms) => ms.reps || ms.weight);
  if (movementSets && movementSets.length > 0) {
    for (let i = 0; i < movementSets.length; i++) {
      const ms = movementSets[i];
      let line = `  Set ${i + 1}: `;
      if (ms.reps) {
        const repsDisplay = ms.reps.toUpperCase() === "X" || ms.reps === "Max" ? "Max" : ms.reps;
        line += ` ${repsDisplay} x`;
      }
      if (ms.weight) line += ` @${ms.weight}`;
      lines.push(line);
    }
  } else {
    // Legacy format: single reps/weight
    const parts: string[] = [];
    if (section.sets) {
      parts.push(String(section.sets));
    }
    if (section.reps) {
      const repsDisplay = section.reps.toUpperCase() === "X" || section.reps === "Max" ? "Max" : section.reps;
      parts.push(`× ${repsDisplay}`);
    }
    if (section.weight) {
      parts.push(`@ ${section.weight}`);
    }
    if (parts.length > 0) {
      lines.push(parts.join(" "));
    }
  }

  if(section.tempo) {
    lines.push(`Tempo: ${section.tempo}`)
  }
  if (section.rest_seconds) {
    lines.push(`Rest: ${formatRest(section.rest_seconds)}`);
  }
  if (section.notes) {
    lines.push(section.notes);
  }

  // RPE / Effort / Zone (always at the end)
  const intensityLines = formatIntensity(section.rpe, section.effort, section.zone);
  lines.push(...intensityLines);

  return lines;
}

/**
 * Format a complex section into display text.
 */
export function formatComplexSection(section: ComplexSection): string[] {
  const lines: string[] = [];
  lines.push(section.complex_name);

  // List movements
  for (const mov of section.movements) {
    const reps = mov.reps ? `${mov.reps} ` : "";
    lines.push(`  ${reps}${mov.movement_name}`);
  }

  // Sets/weight line
  const parts: string[] = [];
  if (section.sets) {
    parts.push(`${section.sets} sets`);
  }
  if (section.weight) {
    parts.push(`@ ${section.weight}`);
  }
  if (parts.length > 0) {
    lines.push(parts.join(" "));
  }

  if (section.rest_seconds) {
    lines.push(`Rest: ${formatRest(section.rest_seconds)}`);
  }
  if (section.notes) {
    lines.push(section.notes);
  }

  // RPE / Effort / Zone
  const intensityLines = formatIntensity(section.rpe, section.effort, section.zone);
  lines.push(...intensityLines);

  return lines;
}

/**
 * Format a conditioning section into display text.
 */
export function formatConditioningSection(
  section: ConditioningSection
): string[] {
  const lines: string[] = [];
  const fmt = section.format;

  if (fmt === "AMRAP") {
    lines.push(`AMRAP ${section.duration_minutes ?? ""}`.trim());
    for (const mov of section.movements) {
      lines.push(`  ${formatMovementRow(mov)}`);
    }
    const score = formatScoreType(section.score_type, section.ranking_direction);
    if (score) lines.push(`  ${score}`);
  } else if (fmt === "EMOM") {
    const interval = section.interval_minutes ?? 2;
    const rounds = section.rounds ?? 5;
    const intervalCount = (section.interval_groups?.length ?? 1);
    const perRound = interval * intervalCount;
    const totalDuration = perRound * rounds;
    lines.push(`Every ${formatMinutes(interval)} Minutes for ${formatMinutes(totalDuration)} Minutes (${rounds} rounds):`);
    // Use interval_groups if available (each is a sub-interval within a round),
    // otherwise fall back to flat movements
    if (section.interval_groups && section.interval_groups.length > 0) {
      for (const group of section.interval_groups) {
        lines.push(`${group.label}`);
        for (const mov of group.movements) {
          lines.push(`  ${formatMovementRow(mov)}`);
        }
      }
    } else {
      for (const mov of section.movements) {
        lines.push(`  ${formatMovementRow(mov)}`);
      }
    }
    const scoreEmom = formatScoreType(section.score_type, section.ranking_direction);
    if (scoreEmom) lines.push(`  ${scoreEmom}`);
  } else if (fmt === "FOR_TIME") {
    lines.push("FOR TIME");
    if (section.time_cap_minutes) {
      lines.push(`Time Cap: ${formatMinutes(section.time_cap_minutes)}`);
    }
    for (const mov of section.movements) {
      lines.push(`  ${formatMovementRow(mov)}`);
    }
    const scoreFt = formatScoreType(section.score_type, section.ranking_direction);
    if (scoreFt) lines.push(`  ${scoreFt}`);
  } else if (fmt === "RFT") {
    const header = `${section.rounds ?? "?"} ROUNDS FOR TIME`.trim();
    lines.push(section.time_cap_minutes ? `${header} / Time Cap ${section.time_cap_minutes} min` : header);
    for (const mov of section.movements) {
      lines.push(formatMovementRow(mov));
    }
    const scoreRft = formatScoreType(section.score_type, section.ranking_direction);
    if (scoreRft) lines.push(scoreRft);
  } else if (fmt === "TABATA") {
    lines.push("TABATA");
    lines.push(
      `${section.work_seconds ?? 20}s work / ${section.rest_seconds_interval ?? 10}s rest`
    );
    lines.push(`${section.rounds ?? 8} rounds`);
    for (const mov of section.movements) {
      lines.push(formatMovementRow(mov));
    }
    const scoreTabata = formatScoreType(section.score_type, section.ranking_direction);
    if (scoreTabata) lines.push(`  ${scoreTabata}`);
  } else if (fmt === "CHIPPER") {
    lines.push("CHIPPER");
    for (let i = 0; i < section.movements.length; i++) {
      const mov = section.movements[i];
      // Use repsSets if available (chipper multi-set), otherwise fall back to single reps
      const repsStr = mov.repsSets?.length
        ? mov.repsSets.filter(r => r.trim() !== "").join(" - ")
        : mov.reps;
      // Show unit after reps if not "reps" (e.g. "400 m")
      const unitSuffix = mov.unit && mov.unit !== "reps" ? ` ${mov.unit}` : "";
      let text = repsStr ? `${mov.movement_name} ${repsStr}${unitSuffix} ` : mov.movement_name;
      if (mov.weight) {
        text += ` @ ${mov.weight}`;
      }
      const rest = mov.restSeconds?.trim();
      if (rest) {
        text += ` / rest ${formatRest(Number(rest))}`;
      }
      lines.push(`${i + 1}. ${text}`);
    }
    const scoreChi = formatScoreType(section.score_type, section.ranking_direction);
    if (scoreChi) lines.push(`  ${scoreChi}`);
  }

  if (section.notes) {
    lines.push(section.notes);
  }

  // RPE / Effort / Zone
  const intensityLines = formatIntensity(section.rpe, section.effort, section.zone);
  lines.push(...intensityLines);

  return lines;
}

/**
 * Format any workout section into human-readable lines.
 * Used for live preview and athlete rendering.
 */
export function formatSection(section: WorkoutSection): string[] {
  if (!section.type || section.type === "text") {
    const text = section as TextSection;
    return text.content ? text.content.split("\n") : [];
  }

  switch (section.type) {
    case "single":
      return formatSingleMovementSection(
        section as SingleMovementSection
      );
    case "complex":
      return formatComplexSection(section as ComplexSection);
    case "conditioning":
      return formatConditioningSection(
        section as ConditioningSection
      );
    default:
      return [];
  }
}

/**
 * Generate a short human-readable summary of a section.
 * Used as a label/header in the editor.
 */
export function sectionSummary(section: WorkoutSection): string {
  if (!section.type || section.type === "text") {
    const lines = (section as TextSection).content?.split("\n") || [];
    return lines[0] || "Free text";
  }

  switch (section.type) {
    case "single":
      return (section as SingleMovementSection).movement_name || "Movement";
    case "complex":
      return (section as ComplexSection).complex_name || "Complex";
    case "conditioning":
      return (section as ConditioningSection).format || "Conditioning";
    default:
      return "Section";
  }
}

/**
 * Generate a client-side section ID.
 */
export function newSectionId(): string {
  return Math.random().toString(36).slice(2, 9);
}

/**
 * Generate a stable client-side row ID for MovementRowData.
 */
export function newRowId(): string {
  return "row_" + Math.random().toString(36).slice(2, 9);
}