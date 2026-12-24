import { test, expect } from "@playwright/test";

test("funnel saves progress, resumes after reload, and unlocks the full result after checkout", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "先从你开始" })).toBeVisible();

  // Step 1: gender is saved immediately; the next question is the age band.
  await page.getByText("女性", { exact: true }).click();
  await page.getByRole("button", { name: /继续/ }).click();
  await expect(page.getByRole("heading", { name: "你的年龄段是？" })).toBeVisible();

  // Simulate closing/reopening the page: the backend must restore progress.
  await page.reload();
  await expect(page.getByRole("heading", { name: "你的年龄段是？" })).toBeVisible();
  await expect(page.getByText("第 2 步", { exact: true })).toBeVisible();

  await page.locator('select[name="ageBand"]').selectOption("18_29");
  await page.getByRole("button", { name: /继续/ }).click();
  await expect(page.getByRole("heading", { name: "你目前最关注什么？" })).toBeVisible();

  await page.locator('select[name="goal"]').selectOption("lose_weight");
  await page.getByRole("button", { name: /继续/ }).click();
  await expect(page.getByRole("heading", { name: "你觉得自己目前的体型是？" })).toBeVisible();

  await page.locator('select[name="currentBuild"]').selectOption("plus_sized");
  await page.getByRole("button", { name: /继续/ }).click();
  await expect(page.getByRole("heading", { name: "你希望达到怎样的体型？" })).toBeVisible();

  await page.locator('select[name="targetBuild"]').selectOption("mid_sized");
  await page.getByRole("button", { name: /继续/ }).click();
  await expect(page.getByRole("heading", { name: "补充两个身体数据" })).toBeVisible();

  await page.locator('input[name="age"]').fill("28");
  await page.locator('input[name="heightCm"]').fill("168");
  await page.getByRole("button", { name: /继续/ }).click();
  await expect(page.getByRole("heading", { name: "你目前的体重是多少？" })).toBeVisible();

  await page.locator('input[name="weightKg"]').fill("70");
  await page.getByRole("button", { name: /继续/ }).click();
  await expect(page.getByRole("heading", { name: "你的目标体重是多少？" })).toBeVisible();

  await page.locator('input[name="targetWeightKg"]').fill("64");
  await page.getByRole("button", { name: /继续/ }).click();
  await expect(page.getByRole("heading", { name: "你一周的活动频率如何？" })).toBeVisible();

  await page.locator('select[name="frequency"]').selectOption("moderate");
  await page.getByText("我同意将本次填写的健康数据用于生成本次测评结果", { exact: true }).click();
  await page.getByRole("button", { name: /生成我的评估/ }).click();

  // Free preview: summary is visible, paid-only date and trajectory are not.
  await expect(page.getByRole("heading", { name: "你的健康习惯画像" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("你的目标预测已准备好")).toBeVisible();
  await expect(page.getByText("预计目标日期：")).toHaveCount(0);
  await expect(page.getByText("体重与 BMI 预测曲线")).toHaveCount(0);

  // Checkout via the real UI path: contact -> offers -> order -> mock payment.
  await page.getByRole("button", { name: /查看计划与支付方式/ }).click();
  await expect(page.getByRole("heading", { name: "留下收件邮箱" })).toBeVisible();
  await page.locator('input[type="email"]').fill("e2e@example.com");
  await page.getByText("接收方案进度通知", { exact: true }).click();
  await page.getByRole("button", { name: /查看你的计划/ }).click();

  await expect(page.getByRole("heading", { name: "选择你的方案" })).toBeVisible();
  await page.getByRole("button", { name: "选择", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "确认支付" })).toBeVisible();
  await page.getByRole("button", { name: "确认支付", exact: true }).click();

  // Paid result: target date and the weekly trajectory are now rendered.
  await expect(page.getByText("预计目标日期：")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("体重与 BMI 预测曲线")).toBeVisible();
  await expect(page.getByText("计划权益已激活")).toBeVisible();

  // A full page reload after payment must still show the unlocked result.
  await page.reload();
  await expect(page.getByText("预计目标日期：")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("体重与 BMI 预测曲线")).toBeVisible();
});
