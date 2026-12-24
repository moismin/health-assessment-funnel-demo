export type Gender = "female" | "male" | "other" | "prefer_not_to_say";
export type AgeBand = "18_29" | "30_39" | "40_49" | "50_plus";
export type BodyBuild = "slim" | "mid_sized" | "plus_sized" | "significantly_overweight";
export type Goal = "lose_weight" | "maintain" | "gain_weight";
export type Activity = "sedentary" | "light" | "moderate" | "high";

export interface ProfileAnswer {
  gender: Gender;
  ageBand: AgeBand;
  goal: Goal;
  currentBuild: BodyBuild;
  targetBuild: BodyBuild;
}

export interface BodyAnswer {
  age: number;
  heightCm: number;
  weightKg: number;
  targetWeightKg: number;
}

export interface ActivityAnswer {
  frequency: Activity;
}

export interface AssessmentInput {
  profile: ProfileAnswer;
  body: BodyAnswer;
  activity: ActivityAnswer;
}

export interface TrajectoryPoint {
  week: number;
  weightKg: number;
  bmi: number;
  date: string;
}

export interface AssessmentResult {
  bmi: number;
  bmiCategory: BmiCategory;
  targetBmi: number;
  targetBmiCategory: BmiCategory;
  recommendedCalories: number;
  targetDate: string | null;
  trajectory: TrajectoryPoint[];
  algorithmVersion: string;
  inputs: AssessmentInput;
}

export const ASSESSMENT_ALGORITHM_VERSION = "demo-1.2";

export type BmiCategory = "underweight" | "normal" | "overweight";
export const BMI_CATEGORY_THRESHOLDS: Record<Gender, { normalUpperExclusive: number }> = {
  // Product assumption used only for UI branching; not clinical guidance.
  female: { normalUpperExclusive: 25 },
  male: { normalUpperExclusive: 26 },
  other: { normalUpperExclusive: 25 },
  prefer_not_to_say: { normalUpperExclusive: 25 },
};

export function classifyBmi(bmi: number, gender: Gender): BmiCategory {
  if (!Number.isFinite(bmi) || bmi <= 0) {
    throw new AppError(422, "VALIDATION_ERROR", "BMI must be a finite positive number", { field: "bmi" });
  }
  if (bmi < 18.5) return "underweight";
  return bmi < BMI_CATEGORY_THRESHOLDS[gender].normalUpperExclusive ? "normal" : "overweight";
}

export function classifyBmiForProfile(bmi: number, gender: Gender, _ageBand: AgeBand): BmiCategory {
  return classifyBmi(bmi, gender);
}

export function ageBandForAge(age: number): AgeBand {
  return age < 30 ? "18_29" : age < 40 ? "30_39" : age < 50 ? "40_49" : "50_plus";
}

export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const values = {
  gender: ["female", "male", "other", "prefer_not_to_say"],
  ageBand: ["18_29", "30_39", "40_49", "50_plus"],
  goal: ["lose_weight", "maintain", "gain_weight"],
  currentBuild: ["slim", "mid_sized", "plus_sized", "significantly_overweight"],
  targetBuild: ["slim", "mid_sized", "plus_sized", "significantly_overweight"],
  frequency: ["sedentary", "light", "moderate", "high"],
} as const;

function asObject(value: unknown, name: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new AppError(422, "VALIDATION_ERROR", `${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, allowed: string[], name: string): void {
  const unexpected = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unexpected.length) {
    throw new AppError(422, "VALIDATION_ERROR", `${name} contains unsupported fields`, { fields: unexpected });
  }
}

function choice<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new AppError(422, "VALIDATION_ERROR", `${field} is not an allowed value`, { field, allowed });
  }
  return value as T;
}

function numberInRange(value: unknown, field: string, min: number, max: number, integer = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new AppError(422, "VALIDATION_ERROR", `${field} must be ${integer ? "an integer " : "a number "}between ${min} and ${max}`, {
      field,
      min,
      max,
      integer,
    });
  }
  if (!integer && !hasAtMostOneDecimal(value)) {
    throw new AppError(422, "VALIDATION_ERROR", `${field} supports at most one decimal place`, { field, maxDecimalPlaces: 1 });
  }
  return value;
}

function hasAtMostOneDecimal(value: number): boolean {
  return Math.abs(value * 10 - Math.round(value * 10)) < 1e-7;
}

export function validateStep(step: string, raw: unknown): ProfileAnswer | BodyAnswer | ActivityAnswer {
  const data = asObject(raw, "data");
  if (step === "profile") {
    exactKeys(data, ["gender", "ageBand", "goal", "currentBuild", "targetBuild"], "profile");
    return {
      gender: choice(data.gender, values.gender, "gender"),
      ageBand: choice(data.ageBand, values.ageBand, "ageBand"),
      goal: choice(data.goal, values.goal, "goal"),
      currentBuild: choice(data.currentBuild, values.currentBuild, "currentBuild"),
      targetBuild: choice(data.targetBuild, values.targetBuild, "targetBuild"),
    };
  }
  if (step === "body") {
    exactKeys(data, ["age", "heightCm", "weightKg", "targetWeightKg"], "body");
    return {
      age: numberInRange(data.age, "age", 18, 100, true),
      heightCm: numberInRange(data.heightCm, "heightCm", 120, 230),
      weightKg: numberInRange(data.weightKg, "weightKg", 30, 300),
      targetWeightKg: numberInRange(data.targetWeightKg, "targetWeightKg", 30, 300),
    };
  }
  if (step === "activity") {
    exactKeys(data, ["frequency"], "activity");
    return { frequency: choice(data.frequency, values.frequency, "frequency") };
  }
  throw new AppError(404, "UNKNOWN_STEP", "This assessment step does not exist");
}

/** Validate a single question answer while a step is still being filled. */
export function validatePartialStep(step: string, raw: unknown): Partial<ProfileAnswer> | Partial<BodyAnswer> | Partial<ActivityAnswer> {
  const data = asObject(raw, "data");
  if (step === "profile") {
    exactKeys(data, ["gender", "ageBand", "goal", "currentBuild", "targetBuild"], "profile");
    const result: Partial<ProfileAnswer> = {};
    if (data.gender !== undefined) result.gender = choice(data.gender, values.gender, "gender");
    if (data.ageBand !== undefined) result.ageBand = choice(data.ageBand, values.ageBand, "ageBand");
    if (data.goal !== undefined) result.goal = choice(data.goal, values.goal, "goal");
    if (data.currentBuild !== undefined) result.currentBuild = choice(data.currentBuild, values.currentBuild, "currentBuild");
    if (data.targetBuild !== undefined) result.targetBuild = choice(data.targetBuild, values.targetBuild, "targetBuild");
    if (Object.keys(result).length === 0) throw new AppError(422, "VALIDATION_ERROR", "profile 至少需要一个回答");
    return result;
  }
  if (step === "body") {
    exactKeys(data, ["age", "heightCm", "weightKg", "targetWeightKg"], "body");
    const result: Partial<BodyAnswer> = {};
    if (data.age !== undefined) result.age = numberInRange(data.age, "age", 18, 100, true);
    if (data.heightCm !== undefined) result.heightCm = numberInRange(data.heightCm, "heightCm", 120, 230);
    if (data.weightKg !== undefined) result.weightKg = numberInRange(data.weightKg, "weightKg", 30, 300);
    if (data.targetWeightKg !== undefined) result.targetWeightKg = numberInRange(data.targetWeightKg, "targetWeightKg", 30, 300);
    if (Object.keys(result).length === 0) throw new AppError(422, "VALIDATION_ERROR", "body 至少需要一个回答");
    return result;
  }
  if (step === "activity") {
    exactKeys(data, ["frequency"], "activity");
    if (data.frequency === undefined) throw new AppError(422, "VALIDATION_ERROR", "frequency is required");
    return { frequency: choice(data.frequency, values.frequency, "frequency") };
  }
  throw new AppError(404, "UNKNOWN_STEP", "This assessment step does not exist");
}

export function validateAssessment(raw: unknown): AssessmentInput {
  const root = asObject(raw, "assessment");
  exactKeys(root, ["profile", "body", "activity"], "assessment");
  if (!root.profile || !root.body || !root.activity) {
    throw new AppError(422, "VALIDATION_ERROR", "All assessment steps are required", {
      missing: ["profile", "body", "activity"].filter((key) => !root[key]),
    });
  }
  const profile = validateStep("profile", root.profile) as ProfileAnswer;
  const body = validateStep("body", root.body) as BodyAnswer;
  const activity = validateStep("activity", root.activity) as ActivityAnswer;
  const ratio = body.targetWeightKg / body.weightKg;

  if (ratio < 0.7 || ratio > 1.3) {
    throw new AppError(422, "VALIDATION_ERROR", "目标体重请控制在当前体重的 70% 至 130% 之间", {
      field: "targetWeightKg",
      lowerBoundKg: Math.round(body.weightKg * 0.7 * 10) / 10,
      upperBoundKg: Math.round(body.weightKg * 1.3 * 10) / 10,
    });
  }
  if (profile.goal === "lose_weight" && body.targetWeightKg >= body.weightKg) {
    throw new AppError(422, "VALIDATION_ERROR", "减重目标应低于当前体重", { field: "targetWeightKg" });
  }
  if (profile.goal === "gain_weight" && body.targetWeightKg <= body.weightKg) {
    throw new AppError(422, "VALIDATION_ERROR", "增重目标应高于当前体重", { field: "targetWeightKg" });
  }
  if (profile.goal === "maintain" && Math.abs(body.targetWeightKg - body.weightKg) - body.weightKg * 0.03 > 1e-9) {
    throw new AppError(422, "VALIDATION_ERROR", "维持体重时，目标体重需与当前体重相差不超过 3%", { field: "targetWeightKg" });
  }
  if (ageBandForAge(body.age) !== profile.ageBand) {
    throw new AppError(422, "VALIDATION_ERROR", "年龄区间与精确年龄不一致", { field: "ageBand", expectedAgeBand: ageBandForAge(body.age) });
  }
  return { profile, body, activity };
}

const activityFactors: Record<Activity, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  high: 1.725,
};

const MIN_DAILY_CALORIES = 1200;
const MAX_DAILY_CALORIES = 4500;
const GOAL_CALORIE_ADJUSTMENT: Record<Goal, number> = {
  lose_weight: -300,
  maintain: 0,
  gain_weight: 300,
};

function estimateDailyCalories(input: AssessmentInput): number {
  const { age, heightCm, weightKg } = input.body;
  // Midpoint of the conventional Mifflin-St Jeor constants (+5 and -161).
  // The survey's gender answer is stored, but deliberately does not pick a sex coefficient.
  const restingEstimate = 10 * weightKg + 6.25 * heightCm - 5 * age - 78;
  const maintenanceEstimate = restingEstimate * activityFactors[input.activity.frequency];
  const adjusted = maintenanceEstimate + GOAL_CALORIE_ADJUSTMENT[input.profile.goal];
  return Math.round(Math.min(MAX_DAILY_CALORIES, Math.max(MIN_DAILY_CALORIES, adjusted)));
}

function predictedWeeklyRate(weightKg: number): number {
  return Math.min(0.75, Math.max(0.25, weightKg * 0.005));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function calculateAssessment(raw: unknown, now = new Date()): AssessmentResult {
  const input = validateAssessment(raw);
  const { body, profile } = input;
  const bmi = round1(body.weightKg / ((body.heightCm / 100) ** 2));
  const targetBmi = round1(body.targetWeightKg / ((body.heightCm / 100) ** 2));
  const recommendedCalories = estimateDailyCalories(input);

  const targetDate = profile.goal === "maintain" ? null : (() => {
    const difference = Math.abs(body.targetWeightKg - body.weightKg);
    const weeklyRate = predictedWeeklyRate(body.weightKg);
    const weeks = Math.max(1, Math.ceil(difference / weeklyRate));
    return new Date(now.getTime() + weeks * 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  })();

  const trajectory: TrajectoryPoint[] = [];
  if (profile.goal === "maintain") {
    trajectory.push({ week: 0, weightKg: round1(body.weightKg), bmi, date: now.toISOString().slice(0, 10) });
  } else {
    const difference = body.targetWeightKg - body.weightKg;
    const weeklyRate = predictedWeeklyRate(body.weightKg);
    const weeks = Math.max(1, Math.ceil(Math.abs(difference) / weeklyRate));
    for (let week = 0; week <= weeks; week += 1) {
      const progress = Math.min(1, (weeklyRate * week) / Math.abs(difference));
      const weightKg = week === weeks ? body.targetWeightKg : body.weightKg + difference * progress;
      const date = new Date(now.getTime() + week * 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const bmiAtWeek = round1(weightKg / ((body.heightCm / 100) ** 2));
      trajectory.push({ week, weightKg: round1(weightKg), bmi: bmiAtWeek, date });
    }
  }

  return {
    bmi,
    bmiCategory: classifyBmiForProfile(bmi, profile.gender, profile.ageBand),
    targetBmi,
    targetBmiCategory: classifyBmiForProfile(targetBmi, profile.gender, profile.ageBand),
    recommendedCalories,
    targetDate,
    trajectory,
    algorithmVersion: ASSESSMENT_ALGORITHM_VERSION,
    inputs: input,
  };
}
