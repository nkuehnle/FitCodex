import { useEffect, useState } from "react";
import { api } from "../api";
import { usePrefs } from "../App";
import type { Sex } from "../bodyfat";

const CM_PER_IN = 2.54;

/** Your profile: sex, height and birth year, used by the body-fat estimates and comparisons. */
export function ProfileCard() {
  const { unit } = usePrefs();
  const [sex, setSex] = useState<Sex | null>(null);
  const [heightText, setHeightText] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const inches = unit === "lb";

  useEffect(() => {
    api.getSetting("sex").then((s) => setSex(s === "male" || s === "female" ? s : null));
    api.getSetting("birth_year").then((y) => setBirthYear(y ?? ""));
    api.getSetting("height_cm").then((h) => {
      const v = h ? Number(h) : null;
      if (v) setHeightText(String(Math.round((inches ? v / CM_PER_IN : v) * 10) / 10));
    });
  }, []);

  const saveHeight = (text: string) => {
    setHeightText(text);
    const v = Number(text);
    if (v) api.setSetting("height_cm", String(inches ? v * CM_PER_IN : v));
  };
  const saveSex = (v: Sex) => {
    setSex(v);
    api.setSetting("sex", v);
  };
  const saveBirthYear = (text: string) => {
    setBirthYear(text);
    if (/^(19|20)\d\d$/.test(text)) api.setSetting("birth_year", text);
  };

  return (
    <section className="card">
      <h2 className="section-title">Profile</h2>
      <div className="row">
        <span className="small muted">Your profile:</span>
        <div className="segmented">
          {(["male", "female"] as Sex[]).map((v) => (
            <button key={v} className={sex === v ? "active" : ""} onClick={() => saveSex(v)}>
              {v === "male" ? "Male" : "Female"}
            </button>
          ))}
        </div>
        <label className="row small">
          Height
          <input className="input small-input" inputMode="decimal" value={heightText} onChange={(e) => saveHeight(e.target.value)} />
          {inches ? "in" : "cm"}
        </label>
        <label className="row small">
          Born
          <input
            className="input small-input"
            inputMode="numeric"
            placeholder="year"
            value={birthYear}
            onChange={(e) => saveBirthYear(e.target.value.trim())}
          />
        </label>
      </div>
      <p className="muted small">
        Navy uses waist and neck{sex === "female" ? " and hips" : ""} measured within two weeks of each other; RFM uses waist
        only. Both are estimates, typically within ±3–4 % of a scan. Comparisons with other adults need your birth year, or pick age groups
        to compare with under Charts.
      </p>
    </section>
  );
}
