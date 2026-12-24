import test from "node:test";
import assert from "node:assert/strict";
import { ageBandForAge, calculateAssessment, classifyBmi, validateAssessment, validateStep, type AssessmentInput } from "../src/domain.ts";

const assessment: AssessmentInput = {
  profile: { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" },
  body: { age: 28, heightCm: 180, weightKg: 80, targetWeightKg: 72 },
  activity: { frequency: "moderate" },
};

test("calculates BMI, calorie estimate and a deterministic target date", () => {
  const result = calculateAssessment(assessment, new Date("2026-04-01T00:00:00.000Z"));
  assert.equal(result.bmi, 24.7);
  assert.equal(result.targetBmi, 22.2);
  assert.equal(result.bmiCategory, "normal");
  assert.equal(result.targetBmiCategory, "normal");
  assert.equal(result.recommendedCalories, 2346);
  assert.equal(result.algorithmVersion, "demo-1.2");
  assert.equal(result.trajectory[0].weightKg, 80);
  assert.equal(result.trajectory.at(-1)?.weightKg, 72);
  assert.equal(result.trajectory[0].bmi, result.bmi);
  assert.equal(result.trajectory.at(-1)?.bmi, result.targetBmi);
  assert.equal(result.trajectory.length, 21);
  assert.equal(result.targetDate, result.trajectory.at(-1)?.date);
});

test("returns no target date for a maintenance goal", () => {
  const result = calculateAssessment({
    ...assessment,
    profile: { ...assessment.profile, goal: "maintain", targetBuild: "plus_sized" },
    body: { ...assessment.body, targetWeightKg: 81 },
  }, new Date("2026-04-01T00:00:00.000Z"));
  assert.equal(result.targetDate, null);
  assert.equal(result.trajectory.length, 1);
});

test("rejects missing, non-finite, non-numeric and out-of-range inputs", () => {
  assert.throws(() => validateAssessment({ profile: assessment.profile, activity: assessment.activity }), /required/);
  for (const field of ["age", "heightCm", "weightKg", "targetWeightKg"] as const) {
    const body: Record<string, unknown> = { ...assessment.body };
    delete body[field];
    assert.throws(() => validateAssessment({ ...assessment, body }), new RegExp(field), `missing ${field}`);
  }
  assert.throws(() => validateStep("body", { age: 17, heightCm: 180, weightKg: 80, targetWeightKg: 72 }), /age/);
  assert.throws(() => validateStep("body", { age: 28.5, heightCm: 180, weightKg: 80, targetWeightKg: 72 }), /age/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: Number.NaN, weightKg: 80, targetWeightKg: 72 }), /heightCm/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: Number.POSITIVE_INFINITY, weightKg: 80, targetWeightKg: 72 }), /heightCm/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: 180, weightKg: "80", targetWeightKg: 72 }), /weightKg/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: 170.01, weightKg: 80, targetWeightKg: 72 }), /one decimal/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: 180, weightKg: 80, targetWeightKg: 72, isMember: true }), /unsupported fields/);
  assert.throws(() => validateStep("profile", { gender: "unknown", ageBand: "18_29", goal: "lose_weight", currentBuild: "plus_sized", targetBuild: "mid_sized" }), /gender/);
  assert.throws(() => validateStep("profile", { gender: "female", ageBand: "18_29", goal: "lose_weight", currentBuild: "unknown", targetBuild: "mid_sized" }), /currentBuild/);
  assert.throws(() => validateStep("body", { age: 101, heightCm: 180, weightKg: 80, targetWeightKg: 72 }), /age/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: 119.9, weightKg: 80, targetWeightKg: 72 }), /heightCm/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: 230.1, weightKg: 80, targetWeightKg: 72 }), /heightCm/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: 180, weightKg: 29.9, targetWeightKg: 30 }), /weightKg/);
  assert.throws(() => validateStep("body", { age: 28, heightCm: 180, weightKg: 80, targetWeightKg: 300.1 }), /targetWeightKg/);
});

test("accepts documented adult and measurement bounds", () => {
  const minimum = validateAssessment({
    profile: { gender: "prefer_not_to_say", ageBand: "18_29", goal: "maintain", currentBuild: "slim", targetBuild: "slim" },
    body: { age: 18, heightCm: 120, weightKg: 30, targetWeightKg: 30 },
    activity: { frequency: "sedentary" },
  });
  assert.equal(minimum.body.age, 18);
  const maximum = validateAssessment({
    profile: { gender: "other", ageBand: "50_plus", goal: "maintain", currentBuild: "significantly_overweight", targetBuild: "significantly_overweight" },
    body: { age: 100, heightCm: 230, weightKg: 300, targetWeightKg: 300 },
    activity: { frequency: "high" },
  });
  assert.equal(maximum.body.age, 100);
});

test("accepts the 70%/130% target bounds and the 3% maintenance band", () => {
  const minimumLoss = validateAssessment({
    ...assessment,
    body: { ...assessment.body, targetWeightKg: 56 },
  });
  assert.equal(minimumLoss.body.targetWeightKg, 56);

  const maximumGain = validateAssessment({
    ...assessment,
    profile: { ...assessment.profile, goal: "gain_weight" },
    body: { ...assessment.body, targetWeightKg: 104 },
  });
  assert.equal(maximumGain.body.targetWeightKg, 104);

  const maintenanceEdge = validateAssessment({
    ...assessment,
    profile: { ...assessment.profile, goal: "maintain" },
    body: { ...assessment.body, targetWeightKg: 82.4 },
  });
  assert.equal(maintenanceEdge.body.targetWeightKg, 82.4);
});

test("calorie output clamps to the documented lower and upper limits", () => {
  const low = calculateAssessment({
    profile: { gender: "female", ageBand: "50_plus", goal: "maintain", currentBuild: "slim", targetBuild: "slim" },
    body: { age: 100, heightCm: 120, weightKg: 30, targetWeightKg: 30 },
    activity: { frequency: "sedentary" },
  });
  assert.equal(low.recommendedCalories, 1200);

  const high = calculateAssessment({
    profile: { gender: "male", ageBand: "18_29", goal: "gain_weight", currentBuild: "plus_sized", targetBuild: "significantly_overweight" },
    body: { age: 18, heightCm: 230, weightKg: 250, targetWeightKg: 275 },
    activity: { frequency: "high" },
  });
  assert.equal(high.recommendedCalories, 4500);
});

test("uses the same sex-neutral calorie estimate regardless of the stored gender response", () => {
  const male = calculateAssessment({ ...assessment, profile: { ...assessment.profile, gender: "male" } });
  const female = calculateAssessment({ ...assessment, profile: { ...assessment.profile, gender: "female" } });
  assert.equal(male.recommendedCalories, female.recommendedCalories);
});

test("classifies current and target BMI using the illustrative gender thresholds", () => {
  assert.equal(classifyBmi(17.9, "female"), "underweight");
  assert.equal(classifyBmi(18.5, "female"), "normal");
  assert.equal(classifyBmi(25, "female"), "overweight");
  assert.throws(() => classifyBmi(Number.NaN, "female"), /finite positive/);
  assert.throws(() => validateAssessment({ ...assessment, profile: { ...assessment.profile, ageBand: "30_39" } }), /年龄区间与精确年龄不一致/);
  assert.equal(ageBandForAge(18), "18_29");
  assert.equal(ageBandForAge(29), "18_29");
  assert.equal(ageBandForAge(30), "30_39");
  assert.equal(ageBandForAge(50), "50_plus");

  const maleYoung = calculateAssessment({
    profile: { ...assessment.profile, gender: "male", ageBand: "18_29" },
    body: { ...assessment.body, age: 22, heightCm: 180, weightKg: 82.6, targetWeightKg: 72.6 },
    activity: assessment.activity,
  });
  assert.equal(maleYoung.bmi, 25.5);
  assert.equal(maleYoung.bmiCategory, "normal");
  assert.equal(maleYoung.targetBmi, 22.4);
  assert.equal(maleYoung.targetBmiCategory, "normal");
  const femaleSameBmi = calculateAssessment({
    profile: { ...assessment.profile, gender: "female", ageBand: "18_29" },
    body: { ...assessment.body, age: 22, heightCm: 180, weightKg: 82.6, targetWeightKg: 72.6 },
    activity: assessment.activity,
  });
  assert.equal(femaleSameBmi.bmiCategory, "overweight");
});

test("rejects targets that conflict with the selected goal or exceed the relative limit", () => {
  assert.throws(() => validateAssessment({
    ...assessment,
    body: { ...assessment.body, targetWeightKg: 81 },
  }), /减重目标/);
  assert.throws(() => validateAssessment({
    ...assessment,
    body: { ...assessment.body, targetWeightKg: 50 },
  }), /70% 至 130%/);
  assert.throws(() => validateAssessment({
    ...assessment,
    profile: { ...assessment.profile, goal: "maintain" },
    body: { ...assessment.body, targetWeightKg: 76 },
  }), /3%/);
  assert.throws(() => validateAssessment({
    profile: { ...assessment.profile, gender: "prefer_not_to_say" },
    body: { age: 25, heightCm: 160, weightKg: 30, targetWeightKg: 30 },
    activity: { frequency: "light" },
  }), /减重目标/);
  assert.throws(() => validateAssessment({
    profile: { gender: "prefer_not_to_say", ageBand: "18_29", goal: "gain_weight", currentBuild: "mid_sized", targetBuild: "plus_sized" },
    body: { age: 25, heightCm: 160, weightKg: 300, targetWeightKg: 300 },
    activity: { frequency: "light" },
  }), /增重目标/);
});
