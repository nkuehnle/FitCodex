import policy from "../../docs/privacy.html?raw";

// The published policy (docs/privacy.html) is also the one shown here, so the two can't differ.
const html = policy.slice(policy.indexOf("<main>") + 6, policy.indexOf("</main>"));

export default function PrivacyPage() {
  return (
    <div className="page narrow">
      <a href="#/settings">‹ Settings</a>
      <section className="card small" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
