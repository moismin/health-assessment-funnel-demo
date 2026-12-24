import { ASSESSMENT_ALGORITHM_VERSION } from "../src/domain.ts";
import { openStore } from "./connect-store.ts";

const profile = {
  gender: "female",
  ageBand: "18_29",
  goal: "lose_weight",
  currentBuild: "plus_sized",
  targetBuild: "mid_sized",
};
const body = { age: 28, heightCm: 168, weightKg: 70, targetWeightKg: 64 };

async function seedSession(store: Awaited<ReturnType<typeof openStore>>["store"], paid: boolean): Promise<string> {
  const created = await store.createSession(undefined, { isDemo: true });
  let version = 0;
  version = (await store.saveStep(created.token, "profile", profile, version) as { version: number }).version;
  version = (await store.saveStep(created.token, "body", body, version) as { version: number }).version;
  version = (await store.saveStep(created.token, "activity", { frequency: "moderate" }, version) as { version: number }).version;
  await store.saveHealthConsent(created.token, {
    consentType: "health_data",
    policyVersion: "demo-privacy-v1",
    consentPlace: "demo-seed",
  });
  await store.complete(created.token, version);
  if (paid) await store.pay(created.token);
  return created.session.id;
}

const { store, close } = await openStore();
try {
  const paidId = await seedSession(store, true);
  const unpaidId = await seedSession(store, false);
  console.log(`已创建 2 个演示 session（算法版本 ${ASSESSMENT_ALGORITHM_VERSION}，完整画像，已记录健康同意）：`);
  console.log("");
  console.log("| 状态 | sessionId |");
  console.log("| --- | --- |");
  console.log(`| 已支付（完整结果） | \`${paidId}\` |`);
  console.log(`| 已完成但未支付（预览） | \`${unpaidId}\` |`);
  console.log("");
  console.log(`对比接口：/api/demo/sessions/${paidId}/result 与 /api/demo/sessions/${paidId}/result?view=preview`);
} finally {
  await close();
}
