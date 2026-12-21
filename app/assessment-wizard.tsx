"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type StepKey = "profile" | "body" | "activity";
type Goal = "lose_weight" | "maintain" | "gain_weight";
type Gender = "female" | "male" | "other" | "prefer_not_to_say";
type Frequency = "sedentary" | "light" | "moderate" | "high";
type Answer = Record<string, string | number>;
type Session = { sessionId: string; status: string; version: number; answers: Partial<Record<StepKey, Answer>> };
type Result = {
  access: "preview" | "full";
  member: boolean;
  bmi: number;
  recommendedCalories: number;
  targetDate?: string | null;
  trajectory?: Array<{ week: number; weightKg: number; date: string }>;
  algorithmVersion: string;
};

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
  const [stepIndex, setStepIndex] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const booted = useRef(false);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void boot();
  }, []);

  async function loadResult(): Promise<void> {
    const nextResult = await api<Result>("/api/sessions/current/result");
    setResult(nextResult);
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
      setResult(null);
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
      answer = { gender: String(data.get("gender")), goal: String(data.get("goal")) };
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
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/pay", { method: "POST", body: "{}" });
      setPayOpen(false);
      await loadResult();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "模拟支付失败");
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
            <ResultPanel result={result} busy={busy} error={error} onPay={() => setPayOpen(true)} onRestart={() => void startNewSession()} />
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
                            <input required type="radio" name="gender" value={value} defaultChecked={profile.gender === value} />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <label className="field">
                      <span className="field-label">你目前最关注什么？</span>
                      <select className="select" name="goal" defaultValue={String(profile.goal ?? "")} required>
                        <option value="" disabled>请选择一个方向</option>
                        <option value="lose_weight">体重管理 · 减重</option>
                        <option value="maintain">保持目前状态</option>
                        <option value="gain_weight">体重管理 · 增重</option>
                      </select>
                    </label>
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
            <p className="eyebrow">YOUR FULL PLAN</p>
            <h2 className="step-title" id="pay-title">解锁完整预测计划</h2>
            <p className="result-copy">查看预计目标日期与完整体重趋势。本按钮只演示支付回调，不会产生真实扣款。</p>
            <div className="pay-includes"><span>✓ 目标日期估算</span><span>✓ 每周趋势曲线</span></div>
            <form onSubmit={(event) => void confirmPayment(event)}>
              <button className="button button-primary" type="submit" disabled={busy}>{busy ? "正在确认…" : "确认模拟支付"} <span aria-hidden="true">→</span></button>
            </form>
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

function ResultPanel({ result, busy, error, onPay, onRestart }: {
  result: Result; busy: boolean; error: string; onPay: () => void; onRestart: () => void;
}) {
  const isMember = result.member;
  const dateText = result.targetDate
    ? new Date(`${result.targetDate}T00:00:00.000Z`).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
    : "以维持当前状态为目标";
  return (
    <>
      <div className="result-heading"><div><h2 className="step-title">你的测评摘要</h2><p className="result-copy">{isMember ? "完整评估已解锁。" : "这是基于当前答案生成的初步参考。"}</p></div></div>
      <div className="metric-grid">
        <div className="metric"><span className="metric-label">BMI 估算值</span><span className="metric-value">{Number(result.bmi).toFixed(1)}</span></div>
        <div className="metric"><span className="metric-label">每日建议摄入估值</span><span className="metric-value">{Number(result.recommendedCalories).toLocaleString("zh-CN")}<span className="metric-unit">千卡</span></span></div>
      </div>
      {isMember ? (
        <>
          <div className="locked-card"><p className="locked-title">{result.targetDate ? `预计目标日期：${dateText}` : dateText}</p><p className="locked-copy">预测基于已填写的数据和演示算法，仅供参考。</p></div>
          <Trajectory points={result.trajectory ?? []} />
        </>
      ) : (
        <div className="locked-card"><p className="locked-title">你的目标预测已准备好</p><p className="locked-copy">解锁后可查看预计目标日期和完整的体重趋势曲线。</p></div>
      )}
      <p className="fine-print">该计算为演示用粗略估算，不是医疗建议。算法版本：{result.algorithmVersion || "demo"}。</p>
      <div className="actions">
        {isMember ? <><button className="button button-secondary" type="button" onClick={onRestart} disabled={busy}>重新开始</button><span className="badge">模拟会员已激活</span></> : <><button className="button button-primary" type="button" onClick={onPay} disabled={busy}>模拟解锁完整计划 <span aria-hidden="true">→</span></button><button className="subtle-link" type="button" onClick={onRestart} disabled={busy}>重新测评</button></>}
      </div>
      {error && <p className="error-box" role="alert">{error}</p>}
    </>
  );
}

function Trajectory({ points }: { points: Array<{ week: number; weightKg: number; date: string }> }) {
  if (points.length === 0) return null;
  const values = points.map((point) => point.weightKg);
  const low = Math.min(...values);
  const range = Math.max(1, Math.max(...values) - low);
  return (
    <div className="trajectory">
      <strong>预测体重趋势</strong>
      <div className="trajectory-line" role="img" aria-label={`${points.length} 个预测点`}>
        {points.map((point, index) => {
          const height = 22 + ((point.weightKg - low) / range) * 37;
          const opacity = 0.48 + (index / Math.max(1, points.length - 1)) * 0.45;
          return <span className="trajectory-bar" key={point.week} title={`第 ${point.week} 周 · ${point.weightKg} kg`} style={{ height: `${height}px`, opacity }} />;
        })}
      </div>
      <p className="locked-copy">由当前数据估算，实际变化因人而异。</p>
    </div>
  );
}
