const app = document.querySelector("#app");
const STEP_KEYS = ["profile", "body", "activity"];
const state = { session: null, index: 0, busy: false };

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || `请求失败（${response.status}）`);
    error.status = response.status;
    error.code = payload?.error?.code;
    error.details = payload?.error?.details;
    throw error;
  }
  return payload;
}

function showError(message) {
  const box = document.querySelector("#error-box");
  if (!box) return;
  box.hidden = false;
  box.textContent = message;
}

function setBusy(busy, button) {
  state.busy = busy;
  if (button) {
    button.disabled = busy;
    button.dataset.label ||= button.textContent;
    button.textContent = busy ? "正在保存…" : button.dataset.label;
  }
}

function checked(value, expected) { return value === expected ? "checked" : ""; }

function renderStep() {
  const key = STEP_KEYS[state.index];
  const saved = state.session.answers?.[key] || {};
  const titles = ["先从你的目标开始", "补充一些身体数据", "说说你的日常活动"];
  const hints = [
    "这能帮助我们理解你希望关注的方向。",
    "请输入你目前掌握的数据，数字会按公制单位保存。",
    "选择最接近日常一周情况的一项即可。",
  ];
  let fields = "";

  if (key === "profile") {
    fields = `
      <label class="field"><span class="field-label">性别</span>
        <span class="choice-grid">
          <label class="choice"><input required type="radio" name="gender" value="female" ${checked(saved.gender, "female")}><span>女性</span></label>
          <label class="choice"><input required type="radio" name="gender" value="male" ${checked(saved.gender, "male")}><span>男性</span></label>
          <label class="choice"><input required type="radio" name="gender" value="other" ${checked(saved.gender, "other")}><span>其他</span></label>
          <label class="choice"><input required type="radio" name="gender" value="prefer_not_to_say" ${checked(saved.gender, "prefer_not_to_say")}><span>不愿透露</span></label>
        </span>
      </label>
      <label class="field"><span class="field-label">你目前最关注什么？</span>
        <select class="select" name="goal" required>
          <option value="" disabled ${saved.goal ? "" : "selected"}>请选择一个方向</option>
          <option value="lose_weight" ${saved.goal === "lose_weight" ? "selected" : ""}>体重管理 · 减重</option>
          <option value="maintain" ${saved.goal === "maintain" ? "selected" : ""}>保持目前状态</option>
          <option value="gain_weight" ${saved.goal === "gain_weight" ? "selected" : ""}>体重管理 · 增重</option>
        </select>
      </label>`;
  } else if (key === "body") {
    fields = `
      <div class="form-grid">
        <label class="field"><span class="field-label">年龄 <small>岁</small></span><input class="input" required name="age" type="number" min="18" max="100" step="1" placeholder="例如 28" value="${saved.age ?? ""}"></label>
        <label class="field"><span class="field-label">身高 <small>cm</small></span><input class="input" required name="heightCm" type="number" min="120" max="230" step="0.1" placeholder="例如 168" value="${saved.heightCm ?? ""}"></label>
        <label class="field"><span class="field-label">当前体重 <small>kg</small></span><input class="input" required name="weightKg" type="number" min="30" max="300" step="0.1" placeholder="例如 65" value="${saved.weightKg ?? ""}"></label>
        <label class="field"><span class="field-label">目标体重 <small>kg</small></span><input class="input" required name="targetWeightKg" type="number" min="30" max="300" step="0.1" placeholder="例如 60" value="${saved.targetWeightKg ?? ""}"></label>
      </div>`;
  } else {
    fields = `
      <label class="field"><span class="field-label">你一周的活动频率</span>
        <select class="select" name="frequency" required>
          <option value="" disabled ${saved.frequency ? "" : "selected"}>请选择一项</option>
          <option value="sedentary" ${saved.frequency === "sedentary" ? "selected" : ""}>较少活动 · 久坐为主</option>
          <option value="light" ${saved.frequency === "light" ? "selected" : ""}>轻度活动 · 偶尔散步或锻炼</option>
          <option value="moderate" ${saved.frequency === "moderate" ? "selected" : ""}>中等活动 · 每周规律锻炼</option>
          <option value="high" ${saved.frequency === "high" ? "selected" : ""}>高频活动 · 训练量较大</option>
        </select>
      </label>
      <div class="locked-card"><p class="locked-title">你的回答会逐步保存</p><p class="locked-copy">离开后重新打开本页，当前浏览器 session 会恢复已提交的步骤。</p></div>`;
  }

  const progress = ((state.index + 1) / STEP_KEYS.length) * 100;
  const backButton = state.index > 0 ? `<button class="button button-secondary" type="button" id="back-button">上一步</button>` : `<span></span>`;
  const nextText = state.index === STEP_KEYS.length - 1 ? "生成我的评估" : "继续";
  app.innerHTML = `
    <div class="step-meta"><strong>第 ${state.index + 1} 步</strong><span>共 ${STEP_KEYS.length} 步</span></div>
    <div class="progress-track"><div class="progress-fill" style="width:${progress}%"></div></div>
    <h2 class="step-title">${titles[state.index]}</h2>
    <p class="step-hint">${hints[state.index]}</p>
    <form id="wizard-form">${fields}
      <div class="actions">${backButton}<button class="button button-primary" type="submit" id="next-button">${nextText}<span aria-hidden="true">→</span></button></div>
      <div class="error-box" id="error-box" hidden></div>
    </form>`;

  document.querySelector("#back-button")?.addEventListener("click", () => { state.index -= 1; renderStep(); });
  document.querySelector("#wizard-form").addEventListener("submit", submitStep);
}

function formAnswer(key, form) {
  const data = new FormData(form);
  if (key === "profile") return { gender: data.get("gender"), goal: data.get("goal") };
  if (key === "body") return {
    age: Number(data.get("age")),
    heightCm: Number(data.get("heightCm")),
    weightKg: Number(data.get("weightKg")),
    targetWeightKg: Number(data.get("targetWeightKg")),
  };
  return { frequency: data.get("frequency") };
}

async function submitStep(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const key = STEP_KEYS[state.index];
  const answer = formAnswer(key, form);
  const button = document.querySelector("#next-button");
  setBusy(true, button);
  try {
    const saved = await api(`/api/sessions/current/steps/${key}`, {
      method: "PUT",
      body: JSON.stringify({ data: answer, version: state.session.version }),
    });
    state.session.version = saved.version;
    state.session.answers[key] = answer;
    if (state.index < STEP_KEYS.length - 1) {
      state.index += 1;
      renderStep();
      return;
    }
    button.dataset.label = "正在生成…";
    button.textContent = "正在生成…";
    await api("/api/sessions/current/complete", { method: "POST", body: JSON.stringify({ version: state.session.version }) });
    await loadResult();
  } catch (error) {
    showError(error.message);
  } finally {
    if (document.querySelector("#next-button")) setBusy(false, document.querySelector("#next-button"));
  }
}

function renderChart(points) {
  if (!Array.isArray(points) || points.length === 0) return "";
  const values = points.map((point) => point.weightKg);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const range = Math.max(1, high - low);
  const bars = points.map((point, index) => {
    const height = 22 + ((point.weightKg - low) / range) * 37;
    const opacity = .48 + (index / Math.max(1, points.length - 1)) * .45;
    return `<span class="trajectory-bar" title="第 ${point.week} 周 · ${point.weightKg} kg" style="height:${height}px;opacity:${opacity}"></span>`;
  }).join("");
  return `<div class="trajectory"><strong>预测体重趋势</strong><div class="trajectory-line" role="img" aria-label="${points.length} 个预测点">${bars}</div><p class="locked-copy">由当前数据估算，实际变化因人而异。</p></div>`;
}

function renderResult(result) {
  const isMember = result.member === true;
  const dateText = result.targetDate ? new Date(`${result.targetDate}T00:00:00Z`).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : "以维持当前状态为目标";
  const privateContent = isMember
    ? `<div class="locked-card"><p class="locked-title">${result.targetDate ? `预计目标日期：${dateText}` : dateText}</p><p class="locked-copy">预测基于已填写的数据和演示算法，仅供参考。</p></div>${renderChart(result.trajectory)}`
    : `<div class="locked-card"><p class="locked-title">你的目标预测已准备好</p><p class="locked-copy">解锁后可查看预计目标日期和完整的体重趋势曲线。</p></div>`;
  const action = isMember
    ? `<button class="button button-secondary" id="restart-button" type="button">重新开始</button><span class="badge">模拟会员已激活</span>`
    : `<button class="button button-primary" id="pay-button" type="button">模拟解锁完整计划 <span aria-hidden="true">→</span></button><span class="badge">免费预览</span>`;

  app.innerHTML = `
    <div class="result-heading"><div><h2 class="step-title">你的测评摘要</h2><p class="result-copy">${isMember ? "完整评估已解锁。" : "这是基于当前答案生成的初步参考。"}</p></div></div>
    <div class="metric-grid">
      <div class="metric"><span class="metric-label">BMI 估算值</span><span class="metric-value">${Number(result.bmi).toFixed(1)}</span></div>
      <div class="metric"><span class="metric-label">每日建议摄入估值</span><span class="metric-value">${Number(result.recommendedCalories).toLocaleString("zh-CN")}<span class="metric-unit">千卡</span></span></div>
    </div>
    ${privateContent}
    <p class="fine-print">该计算为演示用粗略估算，不是医疗建议。算法版本：${result.algorithmVersion || "demo"}。</p>
    <div class="actions">${isMember ? action : `${action}<button class="subtle-link" id="restart-button" type="button">重新测评</button>`}</div>
    <dialog class="pay-dialog" id="pay-dialog">
      <div class="pay-sheet">
        <button class="dialog-close" id="close-pay" type="button" aria-label="关闭">×</button>
        <p class="eyebrow">YOUR FULL PLAN</p>
        <h2 class="step-title">解锁完整预测计划</h2>
        <p class="result-copy">查看预计目标日期与完整体重趋势。本按钮只演示支付回调，不会产生真实扣款。</p>
        <div class="pay-includes"><span>✓ 目标日期估算</span><span>✓ 每周趋势曲线</span></div>
        <form id="pay-confirm-form"><button class="button button-primary" id="confirm-pay" type="submit">确认模拟支付 <span aria-hidden="true">→</span></button></form>
        <div class="error-box" id="pay-dialog-error" hidden></div>
      </div>
    </dialog>
    <div class="error-box" id="error-box" hidden></div>`;

  document.querySelector("#pay-button")?.addEventListener("click", async (event) => {
    document.querySelector("#pay-dialog")?.showModal();
  });
  document.querySelector("#close-pay")?.addEventListener("click", () => document.querySelector("#pay-dialog")?.close());
  document.querySelector("#pay-confirm-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = document.querySelector("#confirm-pay");
    setBusy(true, button);
    try {
      await api("/api/pay", { method: "POST", body: "{}" });
      document.querySelector("#pay-dialog")?.close();
      await loadResult();
    } catch (error) {
      const message = document.querySelector("#pay-dialog-error");
      message.hidden = false;
      message.textContent = error.message;
    }
    finally { if (document.querySelector("#confirm-pay")) setBusy(false, document.querySelector("#confirm-pay")); }
  });
  document.querySelector("#restart-button")?.addEventListener("click", startNewSession);
}

async function loadResult() {
  const result = await api("/api/sessions/current/result");
  renderResult(result);
}

async function startNewSession() {
  app.innerHTML = `<div class="loading"><span class="spinner"></span>正在开启新的测评…</div>`;
  try {
    const created = await api("/api/sessions", { method: "POST", body: "{}" });
    state.session = { ...created, answers: {} };
    state.index = 0;
    renderStep();
  } catch (error) { app.innerHTML = `<div class="error-box">${error.message}</div>`; }
}

async function boot() {
  try {
    const current = await api("/api/sessions/current");
    state.session = current;
    if (current.hasResult) {
      await loadResult();
      return;
    }
    const nextIndex = STEP_KEYS.findIndex((key) => !current.answers?.[key]);
    state.index = nextIndex < 0 ? STEP_KEYS.length - 1 : nextIndex;
    renderStep();
  } catch (error) {
    if (error.status === 401) {
      await startNewSession();
      return;
    }
    app.innerHTML = `<div class="error-box">暂时无法加载测评：${error.message}</div>`;
  }
}

boot();
