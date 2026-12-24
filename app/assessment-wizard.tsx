"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type StepKey = "profile" | "body" | "activity";
type Goal = "lose_weight" | "maintain" | "gain_weight";
type Gender = "female" | "male" | "other" | "prefer_not_to_say";
type AgeBand = "18_29" | "30_39" | "40_49" | "50_plus";
type BodyBuild = "slim" | "mid_sized" | "plus_sized" | "significantly_overweight";
type Frequency = "sedentary" | "light" | "moderate" | "high";
type Answer = Record<string, string | number>;
type Session = { sessionId: string; status: string; version: number; answers: Partial<Record<StepKey, Answer>>; contact?: { email?: string | null; emailConsent?: boolean } | null };
type Result = {
  access: "preview" | "full";
  member: boolean;
  bmi: number;
  bmiCategory: "underweight" | "normal" | "overweight";
  targetBmi: number;
  targetBmiCategory: "underweight" | "normal" | "overweight";
  recommendedCalories: number;
  targetDate?: string | null;
  trajectory?: Array<{ week: number; weightKg: number; bmi: number; date: string }>;
  algorithmVersion: string;
};
type PreviewResult = Result & { previewCurve?: { start: { bmi: number }; target: { bmi: number } } };
type Offer = { offerExposureId: string; planKey: string; displayName: string; periodDays: number; listPriceMinor: number; discountPercent: number; finalPriceMinor: number; currency: "CNY"; isMockPrice: true; content: { diet?: string; exercise?: string; note?: string } };
type Order = { orderId: string; status: string; provider: "alipay" | "wechat_pay"; amountMinor: number; currency: string; simulated: boolean };
type Entitlement = { key: string; status: string; content?: { diet?: string; exercise?: string; note?: string } };

type QuestionKey = "gender" | "ageBand" | "goal" | "currentBuild" | "targetBuild" | "bodyMeasurements" | "weightKg" | "targetWeightKg" | "frequency";
const QUESTION_KEYS: QuestionKey[] = ["gender", "ageBand", "goal", "currentBuild", "targetBuild", "bodyMeasurements", "weightKg", "targetWeightKg", "frequency"];
const questionTitles: Record<QuestionKey, string> = {
  gender: "先从你开始",
  ageBand: "你的年龄段是？",
  goal: "你目前最关注什么？",
  currentBuild: "你觉得自己目前的体型是？",
  targetBuild: "你希望达到怎样的体型？",
  bodyMeasurements: "补充两个身体数据",
  weightKg: "你目前的体重是多少？",
  targetWeightKg: "你的目标体重是多少？",
  frequency: "你一周的活动频率如何？",
};
function nextQuestionIndex(answers: Session["answers"]): number {
  const profile = answers.profile ?? {};
  const body = answers.body ?? {};
  const activity = answers.activity ?? {};
  if (!profile.gender) return 0;
  if (!profile.ageBand) return 1;
  if (!profile.goal) return 2;
  if (!profile.currentBuild) return 3;
  if (!profile.targetBuild) return 4;
  if (body.age === undefined || body.heightCm === undefined) return 5;
  if (body.weightKg === undefined) return 6;
  if (body.targetWeightKg === undefined) return 7;
  if (!activity.frequency) return 8;
  return QUESTION_KEYS.length - 1;
}
const questionHints: Record<QuestionKey, string> = {
  gender: "选择后继续，后面的内容会根据你的回答逐步展开。",
  ageBand: "我们只用它来理解你的测评背景。",
  goal: "选择最符合你现在想改变的方向。",
  currentBuild: "凭直觉选择即可，不需要精确测量。",
  targetBuild: "选择一个让你感觉舒服、可实现的方向。",
  bodyMeasurements: "年龄和身高会一起保存，用于估算 BMI。",
  weightKg: "请输入当前体重，支持一位小数。",
  targetWeightKg: "请输入希望达到的体重，支持一位小数。",
  frequency: "选择最接近日常一周情况的一项即可。",
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new HttpError(response.status, payload?.error?.message || `请求失败（${response.status}）`);
  return payload as T;
}

export default function AssessmentWizard() {
  const [session, setSession] = useState<Session | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [checkoutStage, setCheckoutStage] = useState<"contact" | "offers" | "payment">("contact");
  const [offers, setOffers] = useState<Offer[]>([]);
  const [contactEmail, setContactEmail] = useState("");
  const [emailConsent, setEmailConsent] = useState(false);
  const [paymentProvider, setPaymentProvider] = useState<"alipay" | "wechat_pay">("alipay");
  const [pendingOrder, setPendingOrder] = useState<Order | null>(null);
  const [entitlements, setEntitlements] = useState<Entitlement[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const booted = useRef(false);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void boot();
  }, []);

  async function loadResult(): Promise<void> {
    const nextResult = await api<PreviewResult>("/api/sessions/current/result");
    setResult(nextResult);
    if (nextResult.member) {
      const response = await api<{ entitlements: Entitlement[] }>("/api/sessions/current/entitlements");
      setEntitlements(response.entitlements);
    } else {
      setEntitlements([]);
    }
  }

  async function boot(): Promise<void> {
    setLoading(true);
    setError("");
    try {
      let current: Session;
      try {
        current = await api<Session>("/api/sessions/current");
      } catch (cause) {
        if (!(cause instanceof HttpError) || cause.status !== 401) throw cause;
        const created = await api<Omit<Session, "answers">>("/api/sessions", { method: "POST", body: "{}" });
        current = { ...created, answers: {} };
      }
      setSession(current);
      if (current.status === "completed") {
        await loadResult();
      } else {
        const nextIndex = nextQuestionIndex(current.answers);
        setQuestionIndex(nextIndex);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "暂时无法加载测评");
    } finally {
      setLoading(false);
    }
  }

  async function startNewSession(): Promise<void> {
    setBusy(true);
    setError("");
    try {
      const created = await api<Omit<Session, "answers">>("/api/sessions", { method: "POST", body: "{}" });
      setSession({ ...created, answers: {} });
      setResult(null);
      setEntitlements([]);
      setQuestionIndex(0);
      setPayOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法创建新的测评");
    } finally {
      setBusy(false);
    }
  }

  async function submitStep(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!session || busy) return;
    setBusy(true);
    setError("");
    const question = QUESTION_KEYS[questionIndex];
    const data = new FormData(event.currentTarget);
    let answer: Answer;
    let step: StepKey;
    if (["gender", "ageBand", "goal", "currentBuild", "targetBuild"].includes(question)) {
      const field = question as "gender" | "ageBand" | "goal" | "currentBuild" | "targetBuild";
      answer = {
        [field]: String(data.get(field)),
      };
      step = "profile";
    } else if (question === "bodyMeasurements") {
      answer = {
        age: Number(data.get("age")),
        heightCm: Number(data.get("heightCm")),
      };
      step = "body";
    } else if (question === "weightKg" || question === "targetWeightKg") {
      answer = { [question]: Number(data.get(question)) };
      step = "body";
    } else {
      answer = { frequency: String(data.get("frequency")) };
      step = "activity";
    }

    if (questionIndex === QUESTION_KEYS.length - 1 && data.get("healthConsent") !== "on") {
      setBusy(false);
      setError("请先同意健康数据处理说明，再生成评估结果");
      return;
    }

    try {
      const saved = await api<{ version: number }>(`/api/sessions/current/steps/${step}`, {
        method: "PUT",
        body: JSON.stringify({ version: session.version, data: answer }),
      });
      const nextSession = { ...session, version: saved.version, answers: { ...session.answers, [step]: { ...(session.answers[step] ?? {}), ...answer } } };
      setSession(nextSession);
      if (questionIndex < QUESTION_KEYS.length - 1) {
        setQuestionIndex(questionIndex + 1);
      } else {
        setAnalyzing(true);
        await api("/api/sessions/current/health-consents", {
          method: "POST",
          body: JSON.stringify({ consentType: "health_data", policyVersion: "demo-privacy-v1", consentPlace: "assessment-wizard" }),
        });
        await api("/api/sessions/current/complete", {
          method: "POST",
          body: JSON.stringify({ version: nextSession.version }),
        });
        await new Promise((resolve) => window.setTimeout(resolve, 1400));
        await loadResult();
        setAnalyzing(false);
      }
    } catch (cause) {
      setAnalyzing(false);
      setError(cause instanceof Error ? cause.message : "保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function confirmPayment(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || !pendingOrder) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/orders/${pendingOrder.orderId}/simulate-payment`, { method: "POST", body: "{}" });
      setPayOpen(false);
      await loadResult();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "支付失败");
    } finally {
      setBusy(false);
    }
  }

  async function openCheckout(): Promise<void> {
    setPayOpen(true);
    setCheckoutStage("contact");
    setOffers([]);
    setPendingOrder(null);
    setError("");
    if (session?.contact && typeof session.contact.email === "string") {
      setContactEmail(session.contact.email);
      setEmailConsent(Boolean(session.contact.emailConsent));
    }
  }

  async function saveContactAndLoadOffers(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/sessions/current/contact", { method: "POST", body: JSON.stringify({ email: contactEmail, emailConsent }) });
      const response = await api<{ offers: Offer[] }>("/api/sessions/current/offers", { method: "POST", body: "{}" });
      setOffers(response.offers);
      setCheckoutStage("offers");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法保存联系信息");
    } finally {
      setBusy(false);
    }
  }

  async function selectOffer(offer: Offer): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const order = await api<Order>("/api/sessions/current/orders", {
        method: "POST",
        body: JSON.stringify({ offerExposureId: offer.offerExposureId, provider: paymentProvider }),
      });
      setPendingOrder(order);
      setCheckoutStage("payment");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法创建订单");
    } finally {
      setBusy(false);
    }
  }

  const back = () => { setError(""); setQuestionIndex((index) => Math.max(0, index - 1)); };
  const profile = session?.answers.profile ?? {};
  const body = session?.answers.body ?? {};
  const activity = session?.answers.activity ?? {};

  return (
    <>
      <section className="card" aria-live="polite">
        <div className="app-panel">
          {loading || analyzing ? (
            <ReportLoader restoring={loading && !analyzing} />
          ) : result ? (
            <ResultPanel result={result} entitlements={entitlements} busy={busy} error={error} onPay={() => void openCheckout()} onRestart={() => void startNewSession()} />
          ) : error && !session ? (
            <div className="error-box">暂时无法加载测评：{error}</div>
          ) : (
            <>
              <div className="step-meta"><strong>第 {questionIndex + 1} 步</strong><span>共 {QUESTION_KEYS.length} 步</span></div>
              <div className="progress-track"><div className="progress-fill" style={{ width: `${((questionIndex + 1) / QUESTION_KEYS.length) * 100}%` }} /></div>
              <h2 className="step-title">{questionTitles[QUESTION_KEYS[questionIndex]]}</h2>
              <p className="step-hint">{questionHints[QUESTION_KEYS[questionIndex]]}</p>
              <form onSubmit={(event) => void submitStep(event)}>
                {QUESTION_KEYS[questionIndex] === "gender" ? (
                  <>
                    <fieldset className="field fieldset">
                      <legend className="field-label">性别</legend>
                      <div className="choice-grid">
                        {([["female", "女性"], ["male", "男性"], ["other", "其他"], ["prefer_not_to_say", "不愿透露"]] as Array<[Gender, string]>).map(([value, label]) => (
                          <label className="choice" key={value}>
                            <input required type="radio" name="gender" value={value} defaultChecked={profile.gender === value}  />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </>
                ) : QUESTION_KEYS[questionIndex] === "ageBand" ? (
                  <label className="field"><span className="field-label">年龄区间</span><select className="select" name="ageBand" defaultValue={String(profile.ageBand ?? "")} required><option value="" disabled>选择年龄区间</option><option value="18_29">18–29 岁</option><option value="30_39">30–39 岁</option><option value="40_49">40–49 岁</option><option value="50_plus">50 岁以上</option></select></label>
                ) : QUESTION_KEYS[questionIndex] === "goal" ? (
                  <label className="field"><span className="field-label">你目前最关注什么？</span><select className="select" name="goal" defaultValue={String(profile.goal ?? "")} required><option value="" disabled>请选择一个方向</option><option value="lose_weight">体重管理 · 减重</option><option value="maintain">保持目前状态</option><option value="gain_weight">体重管理 · 增重</option></select></label>
                ) : QUESTION_KEYS[questionIndex] === "currentBuild" ? (
                  <label className="field"><span className="field-label">当前体型</span><select className="select" name="currentBuild" defaultValue={String(profile.currentBuild ?? "")} required><option value="" disabled>选择当前体型</option><option value="slim">偏瘦</option><option value="mid_sized">中等</option><option value="plus_sized">偏丰满</option><option value="significantly_overweight">明显偏重</option></select></label>
                ) : QUESTION_KEYS[questionIndex] === "targetBuild" ? (
                  <label className="field"><span className="field-label">目标体型</span><select className="select" name="targetBuild" defaultValue={String(profile.targetBuild ?? "")} required><option value="" disabled>选择目标体型</option><option value="slim">偏瘦</option><option value="mid_sized">中等</option><option value="plus_sized">偏丰满</option><option value="significantly_overweight">明显偏重</option></select></label>
                ) : QUESTION_KEYS[questionIndex] === "bodyMeasurements" ? (
                  <div className="form-grid">
                    <NumberField label="年龄" unit="岁" name="age" min={18} max={100} step={1} placeholder="例如 28" value={body.age} />
                    <NumberField label="身高" unit="cm" name="heightCm" min={120} max={230} step={0.1} placeholder="例如 168" value={body.heightCm} />
                  </div>
                ) : QUESTION_KEYS[questionIndex] === "weightKg" ? (
                  <NumberField label="当前体重" unit="kg" name="weightKg" min={30} max={300} step={0.1} placeholder="例如 65" value={body.weightKg} />
                ) : QUESTION_KEYS[questionIndex] === "targetWeightKg" ? (
                  <NumberField label="目标体重" unit="kg" name="targetWeightKg" min={30} max={300} step={0.1} placeholder="例如 60" value={body.targetWeightKg} />
                ) : (
                  <>
                    <label className="field">
                      <span className="field-label">你一周的活动频率</span>
                      <select className="select" name="frequency" defaultValue={String(activity.frequency ?? "")} required>
                        <option value="" disabled>请选择一项</option>
                        <option value="sedentary">较少活动 · 久坐为主</option>
                        <option value="light">轻度活动 · 偶尔散步或锻炼</option>
                        <option value="moderate">中等活动 · 每周规律锻炼</option>
                        <option value="high">高频活动 · 训练量较大</option>
                      </select>
                    </label>
                    <label className="consent-check"><input type="checkbox" name="healthConsent" required /><span>我同意将本次填写的健康数据用于生成本次测评结果</span></label>
                    <div className="locked-card"><p className="locked-title">你的回答会逐步保存</p><p className="locked-copy">离开后重新打开本页，当前浏览器 session 会恢复已提交的步骤。</p></div>
                  </>
                )}
                <div className="actions">
                  {questionIndex > 0 ? <button className="button button-secondary" type="button" onClick={back}>上一步</button> : <span />}
                  <button className="button button-primary" type="submit" disabled={busy}>
                    {busy ? "正在保存…" : questionIndex === QUESTION_KEYS.length - 1 ? "生成我的评估" : "继续"}<span aria-hidden="true">→</span>
                  </button>
                </div>
                {error && <p className="error-box" role="alert">{error}</p>}
              </form>
            </>
          )}
        </div>
      </section>
      {payOpen && result && !result.member && (
        <div className="dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setPayOpen(false); }}>
          <section className="pay-sheet" role="dialog" aria-modal="true" aria-labelledby="pay-title">
            <button className="dialog-close" type="button" aria-label="关闭" onClick={() => setPayOpen(false)}>×</button>
            <p className="eyebrow">YOUR FULL PLAN · 你的计划</p>
            {checkoutStage === "contact" ? (
              <>
                <h2 className="step-title" id="pay-title">留下收件邮箱</h2>
                <p className="result-copy">填写邮箱，接收方案进度通知。</p>
                <form onSubmit={(event) => void saveContactAndLoadOffers(event)}>
                  <label className="field"><span className="field-label">邮箱</span><input className="input" type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} /></label>
                  <label className="consent-check"><input type="checkbox" checked={emailConsent} onChange={(event) => setEmailConsent(event.target.checked)} /><span>接收方案进度通知</span></label>
                  <button className="button button-primary full-width" type="submit" disabled={busy}>{busy ? "正在保存…" : "查看你的计划"} <span aria-hidden="true">→</span></button>
                </form>
              </>
            ) : checkoutStage === "offers" ? (
              <>
                <h2 className="step-title" id="pay-title">选择你的方案</h2>
                <p className="result-copy">选择适合你的方案与支付渠道。</p>
                {result.previewCurve && <div className="checkout-preview-inline"><PreviewCurve points={[result.previewCurve.start, result.previewCurve.target]} /></div>}
                <fieldset className="field fieldset">
                  <legend className="field-label">选择支付方式</legend>
                  <div className="choice-grid">
                    <label className="choice"><input type="radio" name="mock-provider" checked={paymentProvider === "alipay"} onChange={() => setPaymentProvider("alipay")} /><span>支付宝</span></label>
                    <label className="choice"><input type="radio" name="mock-provider" checked={paymentProvider === "wechat_pay"} onChange={() => setPaymentProvider("wechat_pay")} /><span>微信支付</span></label>
                  </div>
                </fieldset>
                <div className="offer-list">{offers.map((offer) => <article className="offer-option" key={offer.offerExposureId}>
                  <span className="offer-discount">{offer.discountPercent.toFixed(0)}% OFF</span>
                  <div><strong>{offer.displayName}</strong><p className="locked-copy">{offer.periodDays} 天 · 健康习惯方案</p><p className="locked-copy">饮食：{offer.content.diet}；运动：{offer.content.exercise}</p></div>
                  <div className="offer-price"><s>¥{(offer.listPriceMinor / 100).toFixed(2)}</s><strong>¥{(offer.finalPriceMinor / 100).toFixed(2)}</strong></div>
                  <button className="button button-secondary" type="button" disabled={busy} onClick={() => void selectOffer(offer)}>选择</button>
                </article>)}</div>
              </>
            ) : (
              <>
                <h2 className="step-title" id="pay-title">确认支付</h2>
                <p className="result-copy">订单 {pendingOrder?.orderId} · ¥{((pendingOrder?.amountMinor ?? 0) / 100).toFixed(2)} 方案金额</p>
                {result.previewCurve && <div className="checkout-preview-inline"><PreviewCurve points={[result.previewCurve.start, result.previewCurve.target]} /></div>}
                <div className="mock-pay-placeholder"><strong>{pendingOrder?.provider === "alipay" ? "支付宝" : "微信支付"}支付确认</strong><p>支付信息已准备好。</p></div>
                <form onSubmit={(event) => void confirmPayment(event)}><button className="button button-primary full-width" type="submit" disabled={busy}>{busy ? "正在确认…" : "确认支付"} <span aria-hidden="true">→</span></button></form>
              </>
            )}
            {error && <p className="error-box" role="alert">{error}</p>}
          </section>
        </div>
      )}
    </>
  );
}

function NumberField({ label, unit, name, min, max, step, placeholder, value }: {
  label: string; unit: string; name: string; min: number; max: number; step: number; placeholder: string; value?: string | number;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}<small>{unit}</small></span>
      <input className="input" required name={name} type="number" min={min} max={max} step={step} placeholder={placeholder} defaultValue={value ?? ""} />
    </label>
  );
}

function ReportLoader({ restoring }: { restoring: boolean }) {
  return (
    <div className="report-loader" role="status" aria-live="polite">
      <div className="report-loader-orbit"><span /><span /><span /></div>
      <h2>{restoring ? "正在恢复你的测评…" : "正在生成你的分析报告…"}</h2>
      <p>{restoring ? "正在读取已保存的回答" : "我们正在整理你的画像、BMI 变化和目标趋势"}</p>
      <div className="report-loader-steps"><span>整理回答</span><span>计算趋势</span><span>生成建议</span></div>
    </div>
  );
}

function ResultPanel({ result, entitlements, busy, error, onPay, onRestart }: {
  result: PreviewResult; entitlements: Entitlement[]; busy: boolean; error: string; onPay: () => void; onRestart: () => void;
}) {
  const isMember = result.member;
  const dateText = result.targetDate
    ? new Date(`${result.targetDate}T00:00:00.000Z`).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
    : "以维持当前状态为目标";
  return (
    <>
      <div className="result-heading"><div><h2 className="step-title">你的健康习惯画像</h2><p className="result-copy">{isMember ? "完整计划已生成。" : "你的健康习惯画像"}</p></div></div>
      <div className="metric-grid">
        <div className="metric"><span className="metric-label">当前 BMI · {bmiLabel[result.bmiCategory]}</span><span className="metric-value">{Number(result.bmi).toFixed(1)}</span></div>
        <div className="metric"><span className="metric-label">目标 BMI · {bmiLabel[result.targetBmiCategory]}</span><span className="metric-value">{Number(result.targetBmi).toFixed(1)}</span></div>
        <div className="metric"><span className="metric-label">每日建议摄入估值</span><span className="metric-value">{Number(result.recommendedCalories).toLocaleString("zh-CN")}<span className="metric-unit">千卡</span></span></div>
      </div>
      {isMember ? (
        <>
          <div className="locked-card"><p className="locked-title">{result.targetDate ? `预计目标日期：${dateText}` : dateText}</p><p className="locked-copy">根据你的数据生成的目标趋势</p></div>
          <Trajectory points={result.trajectory ?? []} />
        </>
      ) : (
        <>
          {result.previewCurve && <PreviewCurve points={[result.previewCurve.start, result.previewCurve.target]} />}
          <div className="locked-card"><p className="locked-title">你的目标预测已准备好</p><p className="locked-copy">查看完整目标趋势与习惯计划。</p></div>
        </>
      )}
      <p className="fine-print">你的 BMI 与习惯趋势算法版本：{result.algorithmVersion || "demo"}。</p>
      {isMember && <EntitlementCard entitlements={entitlements} />}
      <div className="actions">
        {isMember ? <><button className="button button-secondary" type="button" onClick={onRestart} disabled={busy}>重新开始</button><span className="badge">计划权益已激活</span></> : <><button className="button button-primary" type="button" onClick={onPay} disabled={busy}>查看计划与支付方式 <span aria-hidden="true">→</span></button><button className="subtle-link" type="button" onClick={onRestart} disabled={busy}>重新测评</button></>}
      </div>
      {error && <p className="error-box" role="alert">{error}</p>}
    </>
  );
}

function EntitlementCard({ entitlements }: { entitlements: Entitlement[] }) {
  const active = entitlements.find((item) => item.status === "active");
  const content = active?.content ?? {};
  return (
    <div className="entitlement-card">
      <strong>付款后权益 · 轻量健康习惯计划</strong>
      <p>饮食：{content.diet ?? "规律三餐，优先安排蔬菜、蛋白质和适量主食。"}</p>
      <p>运动：{content.exercise ?? "每周安排舒适强度的活动，结合恢复与拉伸。"}</p>
      <small>{content.note ?? "为你整理的饮食与运动习惯建议。"}</small>
    </div>
  );
}

const bmiLabel = { underweight: "偏瘦", normal: "正常", overweight: "偏重" } as const;

function PreviewCurve({ points }: { points: Array<{ bmi: number }> }) {
  if (points.length !== 2) return null;
  const min = Math.min(...points.map((point) => point.bmi));
  const range = Math.max(1, Math.max(...points.map((point) => point.bmi)) - min);
  const startY = 74 - ((points[0].bmi - min) / range) * 44;
  const targetY = 74 - ((points[1].bmi - min) / range) * 44;
  const curvePoints = [{ x: 20, y: startY }, { x: 92, y: startY - (targetY - startY) * 0.18 }, { x: 178, y: targetY + (startY - targetY) * 0.12 }, { x: 280, y: targetY }];
  return (
    <div className="preview-curve-card">
      <strong>BMI 变化预览</strong>
      <div className="preview-curve-plot" role="img" aria-label={"当前 BMI " + points[0].bmi + "，目标 BMI " + points[1].bmi}>
        <svg viewBox="0 0 300 84" preserveAspectRatio="none" aria-hidden="true">
          <path d={smoothPath(curvePoints)} fill="none" stroke="#729e7b" strokeWidth="3" strokeLinecap="round" />
          <circle cx={20} cy={startY} r="5" fill="#47795b" />
          <circle cx={280} cy={targetY} r="5" fill="#47795b" />
        </svg>
      </div>
      <div className="preview-curve-labels"><span>当前 {points[0].bmi}</span><span>目标 {points[1].bmi}</span></div>
      <p className="locked-copy">当前与目标 BMI 趋势</p>
    </div>
  );
}

function Trajectory({ points }: { points: Array<{ week: number; weightKg: number; bmi: number; date: string }> }) {
  if (points.length === 0) return null;
  const values = points.map((point) => point.weightKg);
  const low = Math.min(...values);
  const range = Math.max(1, Math.max(...values) - low);
  const bmiValues = points.map((point) => point.bmi);
  const minBmi = Math.min(...bmiValues);
  const bmiRange = Math.max(1, Math.max(...bmiValues) - minBmi);
  const curvePoints = points.map((point, index) => ({ x: 8 + (index / Math.max(1, points.length - 1)) * 304, y: 79 - ((point.bmi - minBmi) / bmiRange) * 63 }));
  return (
    <div className="trajectory">
      <strong>体重与 BMI 预测曲线</strong>
      <div className="trajectory-plot" role="img" aria-label={points.length + " 个按周体重与 BMI 预测点"}>
        <svg className="bmi-curve" viewBox="0 0 320 84" preserveAspectRatio="none" aria-hidden="true">
          <path d={smoothPath(curvePoints)} fill="none" stroke="#d08152" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        {points.map((point, index) => {
          const height = 22 + ((point.weightKg - low) / range) * 37;
          const opacity = 0.48 + (index / Math.max(1, points.length - 1)) * 0.45;
          return <span className="trajectory-bar" key={point.week} title={"第 " + point.week + " 周 · BMI " + point.bmi + " · " + point.weightKg + " kg"} style={{ height: height + "px", opacity, left: (index / Math.max(1, points.length - 1)) * 100 + "%" }} />;
        })}
      </div>
      <div className="chart-legend"><span><i className="legend-swatch weight-swatch" />体重估算（柱）</span><span><i className="legend-swatch bmi-swatch" />BMI 估算（柔和曲线）</span></div>
      <p className="locked-copy">你的 BMI 与体重趋势已生成。</p>
    </div>
  );
}

function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return "M " + points[0].x + " " + points[0].y;
  let path = "M " + points[0].x + " " + points[0].y;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const midpoint = (previous.x + current.x) / 2;
    path += " C " + midpoint + " " + previous.y + ", " + midpoint + " " + current.y + ", " + current.x + " " + current.y;
  }
  return path;
}
