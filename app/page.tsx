import AssessmentWizard from "./assessment-wizard";

export default function HomePage() {
  return (
    <>
      <header className="topbar">
        <a className="brand" href="/" aria-label="衡好首页">
          <span className="brand-mark">h</span>衡好
        </a>
        <span className="top-note"><span className="secure-dot" /> 私密测评 · 约 2 分钟</span>
      </header>
      <main className="page-shell">
        <section className="intro" aria-labelledby="page-title">
          <p className="eyebrow">YOUR WELLNESS CHECK-IN</p>
          <h1 id="page-title">先了解现在的你</h1>
          <p className="intro-copy">回答几个简单问题，我们会生成一份清晰的健康习惯参考。</p>
        </section>
        <AssessmentWizard />
        <p className="privacy-note"><span aria-hidden="true">✳</span> 你的回答会保存在当前浏览器关联的测评 session 中，可随时刷新继续。</p>
        <p className="medical-note">此演示仅用于展示软件流程和估算逻辑，不构成诊断或医疗建议。</p>
      </main>
      <footer className="footer">衡好 · 健康习惯测评演示</footer>
    </>
  );
}
