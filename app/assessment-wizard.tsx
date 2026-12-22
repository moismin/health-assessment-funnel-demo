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
type PreviewResult = Result & { previewCurve?: { start: { week: number; bmi: number }; target: { week: number; bmi: number } } };
type Offer = { offerExposureId: string; planKey: string; displayName: string; periodDays: number; listPriceMinor: number; discountPercent: number; finalPriceMinor: number; currency: "CNY"; isMockPrice: true; content: { diet?: string; exercise?: string; note?: string } };
type Order = { orderId: string; status: string; provider: "alipay" | "wechat_pay"; amountMinor: number; currency: string; simulated: boolean };
type Entitlement = { key: string; status: string; content?: { diet?: string; exercise?: string; note?: string } };

const STEP_KEYS: StepKey[] = ["profile", "body", "activity"];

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
  const [genderChoice, setGenderChoice] = useState<Gender | "">("");
  const [stepIndex, setStepIndex] = useState(0);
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
      const savedGender = current.answers?.profile?.gender;
      if (typeof savedGender === "string" && ["female", "male", "other", "prefer_not_to_say"].includes(savedGender)) {
        setGenderChoice(savedGender as Gender);
      }
      if (current.status === "completed") {
        await loadResult();
      } else {
        const nextIndex = STEP_KEYS.findIndex((key) => !current.answers?.[key]);
        setStepIndex(nextIndex < 0 ? STEP_KEYS.length - 1 : nextIndex);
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
      setGenderChoice("");
      setResult(null);
      setEntitlements([]);
      setStepIndex(0);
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
    const key = STEP_KEYS[stepIndex];
    const data = new FormData(event.currentTarget);
    let answer: Answer;
    if (key === "profile") {
      answer = {
        gender: String(data.get("gender")),
        ageBand: String(data.get("ageBand")),
        goal: String(data.get("goal")),
        currentBuild: String(data.get("currentBuild")),
        targetBuild: String(data.get("targetBuild")),
      };
    } else if (key === "body") {
      answer = {
        age: Number(data.get("age")),
        heightCm: Number(data.get("heightCm")),
        weightKg: Number(data.get("weightKg")),
        targetWeightKg: Number(data.get("targetWeightKg")),
      };
    } else {
      answer = { frequency: String(data.get("frequency")) };
    }

    try {
      const saved = await api<{ version: number }>(`/api/sessions/current/steps/${key}`, {
        method: "PUT",
        body: JSON.stringify({ version: session.version, data: answer }),
      });
      const nextSession = { ...session, version: saved.version, answers: { ...session.answers, [key]: answer } };
      setSession(nextSession);
      if (stepIndex < STEP_KEYS.length - 1) {
        setStepIndex(stepIndex + 1);
      } else {
        await api("/api/sessions/current/complete", {
          method: "POST",
          body: JSON.stringify({ version: nextSession.version }),
        });
        await loadResult();
      }
    } catch (cause) {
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
      setError(cause instanceof Error ? cause.message : "模拟支付失败");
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
      setError(cause instanceof Error ? cause.message : "无法创建演示订单");
    } finally {
      setBusy(false);
    }
  }

  const back = () => { setError(""); setStepIndex((index) => Math.max(0, index - 1)); };
  const profile = session?.answers.profile ?? {};
  const body = session?.answers.body ?? {};
  const activity = session?.answers.activity ?? {};

  return (
    <>
      <section className="card" aria-live="polite">
        <div className="app-panel">
          {loading ? (
            <div className="loading"><span className="spinner" />正在恢复你的测评进度…</div>
          ) : result ? (
            <ResultPanel result={result} entitlements={entitlements} busy={busy} error={error} onPay={() => void openCheckout()} onRestart={() => void startNewSession()} />
          ) : error && !session ? (
            <div className="error-box">暂时无法加载测评：{error}</div>
          ) : (
            <>
              <div className="step-meta"><strong>第 {stepIndex + 1} 步</strong><span>共 {STEP_KEYS.length} 步</span></div>
              <div className="progress-track"><div className="progress-fill" style={{ width: `${((stepIndex + 1) / STEP_KEYS.length) * 100}%` }} /></div>
              <h2 className="step-title">{["先从你的目标开始", "补充一些身体数据", "说说你的日常活动"][stepIndex]}</h2>
              <p className="step-hint">{[
                "这能帮助我们理解你希望关注的方向。",
                "请输入你目前掌握的数据，数字会按公制单位保存。",
                "选择最接近日常一周情况的一项即可。",
              ][stepIndex]}</p>
              <form onSubmit={(event) => void submitStep(event)}>
                {stepIndex === 0 ? (
                  <>
                    <fieldset className="field fieldset">
                      <legend className="field-label">性别</legend>
                      <div className="choice-grid">
                        {([["female", "女性"], ["male", "男性"], ["other", "其他"], ["prefer_not_to_say", "不愿透露"]] as Array<[Gender, string]>).map(([value, label]) => (
                          <label className="choice" key={value}>
                            <input required type="radio" name="gender" value={value} defaultChecked={profile.gender === value} onChange={() => setGenderChoice(value)} />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <ProfileCharacter gender={genderChoice} />
                    <label className="field"><span className="field-label">年龄区间</span>
                      <select className="select" name="ageBand" defaultValue={String(profile.ageBand ?? "")} required>
                        <option value="" disabled>选择年龄区间</option>
                        <option value="18_29">18–29 岁</option>
                        <option value="30_39">30–39 岁</option>
                        <option value="40_49">40–49 岁</option>
                        <option value="50_plus">50 岁以上</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="field-label">你目前最关注什么？</span>
                      <select className="select" name="goal" defaultValue={String(profile.goal ?? "")} required>
                        <option value="" disabled>请选择一个方向</option>
                        <option value="lose_weight">体重管理 · 减重</option>
                        <option value="maintain">保持目前状态</option>
                        <option value="gain_weight">体重管理 · 增重</option>
                      </select>
                    </label>
                    <div className="form-grid">
                      <label className="field"><span className="field-label">当前体型</span><select className="select" name="currentBuild" defaultValue={String(profile.currentBuild ?? "")} required><option value="" disabled>选择当前体型</option><option value="slim">偏瘦</option><option value="mid_sized">中等</option><option value="plus_sized">偏丰满</option><option value="significantly_overweight">明显偏重</option></select></label>
                      <label className="field"><span className="field-label">目标体型</span><select className="select" name="targetBuild" defaultValue={String(profile.targetBuild ?? "")} required><option value="" disabled>选择目标体型</option><option value="slim">偏瘦</option><option value="mid_sized">中等</option><option value="plus_sized">偏丰满</option><option value="significantly_overweight">明显偏重</option></select></label>
                    </div>
                    <p className="fine-print">体型偏好仅用于问卷画像展示，不影响后续流程分支，也不作为 BMI 计算输入。</p>
                  </>
                ) : stepIndex === 1 ? (
                  <div className="form-grid">
                    <NumberField label="年龄" unit="岁" name="age" min={18} max={100} step={1} placeholder="例如 28" value={body.age} />
                    <NumberField label="身高" unit="cm" name="heightCm" min={120} max={230} step={0.1} placeholder="例如 168" value={body.heightCm} />
                    <NumberField label="当前体重" unit="kg" name="weightKg" min={30} max={300} step={0.1} placeholder="例如 65" value={body.weightKg} />
                    <NumberField label="目标体重" unit="kg" name="targetWeightKg" min={30} max={300} step={0.1} placeholder="例如 60" value={body.targetWeightKg} />
                  </div>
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
                    <div className="locked-card"><p className="locked-title">你的回答会逐步保存</p><p className="locked-copy">离开后重新打开本页，当前浏览器 session 会恢复已提交的步骤。</p></div>
                  </>
                )}
                <div className="actions">
                  {stepIndex > 0 ? <button className="button button-secondary" type="button" onClick={back}>上一步</button> : <span />}
                  <button className="button button-primary" type="submit" disabled={busy}>
                    {busy ? "正在保存…" : stepIndex === STEP_KEYS.length - 1 ? "生成我的评估" : "继续"}<span aria-hidden="true">→</span>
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
            <p className="eyebrow">YOUR FULL PLAN · 演示结账</p>
            {checkoutStage === "contact" ? (
              <>
                <h2 className="step-title" id="pay-title">留下收件邮箱</h2>
                <p className="result-copy">仅记录通知流程；该演示不会发送邮件。</p>
                <form onSubmit={(event) => void saveContactAndLoadOffers(event)}>
                  <label className="field"><span className="field-label">邮箱</span><input className="input" type="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} /></label>
                  <label className="consent-check"><input type="checkbox" checked={emailConsent} onChange={(event) => setEmailConsent(event.target.checked)} /><span>同意接收此次模拟支付的结果通知（不实际发送）</span></label>
                  <button className="button button-primary full-width" type="submit" disabled={busy}>{busy ? "正在保存…" : "查看演示方案"} <span aria-hidden="true">→</span></button>
                </form>
              </>
            ) : checkoutStage === "offers" ? (
              <>
                <h2 className="step-title" id="pay-title">选择演示方案</h2>
                <p className="result-copy">下列为项目内模拟展示价，不是竞品报价；不会产生真实扣款。</p>
                <fieldset className="field fieldset">
                  <legend className="field-label">选择模拟支付渠道</legend>
                  <div className="choice-grid">
                    <label className="choice"><input type="radio" name="mock-provider" checked={paymentProvider === "alipay"} onChange={() => setPaymentProvider("alipay")} /><span>支付宝（模拟）</span></label>
                    <label className="choice"><input type="radio" name="mock-provider" checked={paymentProvider === "wechat_pay"} onChange={() => setPaymentProvider("wechat_pay")} /><span>微信支付（模拟）</span></label>
                  </div>
                </fieldset>
                <div className="offer-list">{offers.map((offer) => <article className="offer-option" key={offer.offerExposureId}>
                  <div><strong>{offer.displayName}</strong><p className="locked-copy">{offer.periodDays} 天 · 示例价（非真实报价）</p><p className="locked-copy">饮食：{offer.content.diet}；运动：{offer.content.exercise}</p></div>
                  <strong>¥{(offer.finalPriceMinor / 100).toFixed(2)}</strong>
                  <button className="button button-secondary" type="button" disabled={busy} onClick={() => void selectOffer(offer)}>选择</button>
                </article>)}</div>
              </>
            ) : (
              <>
                <h2 className="step-title" id="pay-title">模拟支付确认</h2>
                <p className="result-copy">订单 {pendingOrder?.orderId} · ¥{((pendingOrder?.amountMinor ?? 0) / 100).toFixed(2)} 示例金额；不会请求支付平台或扣款。</p>
                <div className="mock-pay-placeholder"><strong>{pendingOrder?.provider === "alipay" ? "支付宝" : "微信支付"}模拟确认</strong><p>已按上一步选择的渠道创建订单；确认按钮只记录模拟支付事件。</p></div>
                <form onSubmit={(event) => void confirmPayment(event)}><button className="button button-primary full-width" type="submit" disabled={busy}>{busy ? "正在确认…" : "确认模拟支付（不扣款）"} <span aria-hidden="true">→</span></button></form>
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

function ProfileCharacter({ gender }: { gender: Gender | "" }) {
  const label = gender === "female" ? "女性" : gender === "male" ? "男性" : gender ? "中性" : "示意";
  const top = gender === "female" ? "#d5ad95" : gender === "male" ? "#99b8ab" : "#adbba8";
  return (
    <div className="profile-character-card">
      <div className="profile-character-art" role="img" aria-label={`${label}人物插图，仅为界面示意`}>
        <svg viewBox="0 0 120 130" width="96" height="104" aria-hidden="true">
          <circle cx="60" cy="62" r="53" fill="#edf3eb" />
          <path d="M21 104c3-19 14-29 27-32h24c13 3 24 13 27 32" fill="#c6d7c7" />
          {gender === "female" && <path d="M40 27c4-12 32-14 39 2 6 13 3 34-3 42l-8-16H46l-8 16c-7-11-9-32-5-43" fill="#66514c" />}
          {gender === "male" && <path d="M42 34c1-15 10-22 20-22 13 0 20 8 20 22l-9-7H51z" fill="#574c47" />}
          {!gender && <path d="M42 33c2-14 12-19 19-19 11 0 18 7 19 19l-8-6H50z" fill="#71645b" />}
          <ellipse cx="60" cy="42" rx="17" ry="21" fill="#d7a884" />
          <path d="M49 45h4m14 0h4" stroke="#473c38" strokeWidth="2" strokeLinecap="round" />
          <path d="M57 54c2 2 4 2 6 0" stroke="#925f53" strokeWidth="2" strokeLinecap="round" fill="none" />
          <path d="M45 70h30l8 34H37z" fill={top} />
          {gender === "female" ? <path d="M44 91h32l11 16H33z" fill="#9c7180" /> : <path d="M48 100h10v16H48zm15 0h10v16H63z" fill="#697d77" />}
        </svg>
      </div>
      <div><strong>{label}人物示意</strong><p>问卷展示分支由所选性别决定；其余画像字段不改变后续题目路径。</p></div>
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
      <div className="result-heading"><div><h2 className="step-title">你的测评摘要</h2><p className="result-copy">{isMember ? "完整评估已解锁。" : "这是基于当前答案生成的初步参考。"}</p></div></div>
      <div className="metric-grid">
        <div className="metric"><span className="metric-label">当前 BMI · {bmiLabel[result.bmiCategory]}</span><span className="metric-value">{Number(result.bmi).toFixed(1)}</span></div>
        <div className="metric"><span className="metric-label">目标 BMI · {bmiLabel[result.targetBmiCategory]}</span><span className="metric-value">{Number(result.targetBmi).toFixed(1)}</span></div>
        <div className="metric"><span className="metric-label">每日建议摄入估值</span><span className="metric-value">{Number(result.recommendedCalories).toLocaleString("zh-CN")}<span className="metric-unit">千卡</span></span></div>
      </div>
      {isMember ? (
        <>
          <div className="locked-card"><p className="locked-title">{result.targetDate ? `预计目标日期：${dateText}` : dateText}</p><p className="locked-copy">预测基于已填写的数据和演示算法，仅供参考。</p></div>
          <Trajectory points={result.trajectory ?? []} />
        </>
      ) : (
        <>
          {result.previewCurve && <PreviewCurve points={[result.previewCurve.start, result.previewCurve.target]} />}
          <div className="locked-card"><p className="locked-title">你的目标预测已准备好</p><p className="locked-copy">解锁后可查看预计目标日期和完整的按周体重 / BMI 趋势。</p></div>
        </>
      )}
      <p className="fine-print">该计算为演示用粗略估算，不是医疗建议。算法版本：{result.algorithmVersion || "demo"}。</p>
      {isMember && <EntitlementCard entitlements={entitlements} />}
      <div className="actions">
        {isMember ? <><button className="button button-secondary" type="button" onClick={onRestart} disabled={busy}>重新开始</button><span className="badge">模拟权益已激活</span></> : <><button className="button button-primary" type="button" onClick={onPay} disabled={busy}>查看模拟计划与支付方式 <span aria-hidden="true">→</span></button><button className="subtle-link" type="button" onClick={onRestart} disabled={busy}>重新测评</button></>}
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
      <small>{content.note ?? "本示例仅为概念内容，不是个性化营养或运动处方。"}</small>
    </div>
  );
}

const bmiLabel = { underweight: "偏瘦", normal: "正常", overweight: "偏重" } as const;

function PreviewCurve({ points }: { points: Array<{ week: number; bmi: number }> }) {
  if (points.length !== 2) return null;
  const min = Math.min(...points.map((point) => point.bmi));
  const range = Math.max(1, Math.max(...points.map((point) => point.bmi)) - min);
  const path = points.map((point, index) => `${index * 260 + 20},${74 - ((point.bmi - min) / range) * 44}`).join(" ");
  return (
    <div className="preview-curve-card">
      <strong>BMI 变化预览</strong>
      <div className="preview-curve-plot" role="img" aria-label={`当前 BMI ${points[0].bmi}，目标 BMI ${points[1].bmi}`}>
        <svg viewBox="0 0 300 84" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={path} fill="none" stroke="#729e7b" strokeWidth="3" strokeLinecap="round" />
          {points.map((point, index) => <circle key={index} cx={index * 260 + 20} cy={74 - ((point.bmi - min) / range) * 44} r="5" fill="#47795b" />)}
        </svg>
      </div>
      <div className="preview-curve-labels"><span>当前 {points[0].bmi}</span><span>目标 {points[1].bmi}</span></div>
      <p className="locked-copy">只展示当前与目标摘要点，完整按周轨迹仅在解锁后返回。</p>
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
  const bmiPoints = points.map((point, index) => {
    const x = 8 + (index / Math.max(1, points.length - 1)) * 304;
    const y = 79 - ((point.bmi - minBmi) / bmiRange) * 63;
    return `${x},${y}`;
  }).join(" ");
  return (
    <div className="trajectory">
      <strong>体重与 BMI 预测曲线</strong>
      <div className="trajectory-plot" role="img" aria-label={`${points.length} 个按周体重与 BMI 预测点`}>
        <svg className="bmi-curve" viewBox="0 0 320 84" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={bmiPoints} fill="none" stroke="#d08152" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        {points.map((point, index) => {
          const height = 22 + ((point.weightKg - low) / range) * 37;
          const opacity = 0.48 + (index / Math.max(1, points.length - 1)) * 0.45;
          return <span className="trajectory-bar" key={point.week} title={`第 ${point.week} 周 · BMI ${point.bmi} · ${point.weightKg} kg`} style={{ height: `${height}px`, opacity, left: `${(index / Math.max(1, points.length - 1)) * 100}%` }} />;
        })}
      </div>
      <div className="chart-legend"><span><i className="legend-swatch weight-swatch" />体重估算（柱）</span><span><i className="legend-swatch bmi-swatch" />BMI 估算（线）</span></div>
      <p className="locked-copy">BMI/体重按演示算法估算，实际变化会有差异，不代表医学预测。</p>
    </div>
  );
}
