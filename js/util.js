// Dates au format "YYYY-MM-DD" (heure locale) et formatage français.
const Util = (() => {
  const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

  function toKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function fromKey(key) {
    return new Date(`${key}T12:00:00`);
  }

  function today() {
    return toKey(new Date());
  }

  function addDays(key, n) {
    const d = fromKey(key);
    d.setDate(d.getDate() + n);
    return toKey(d);
  }

  function diffDays(from, to) {
    return Math.round((fromKey(to) - fromKey(from)) / 86400000);
  }

  function shortDate(key) {
    const [, m, d] = key.split("-");
    return `${d}/${m}`;
  }

  function monthLabel(key) {
    const [y, m] = key.split("-");
    return `${MONTHS[parseInt(m, 10) - 1]} ${y.slice(2)}`;
  }

  function longDate(key) {
    const label = fromKey(key).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  function fmtTemp(value) {
    return value.toFixed(2).replace(".", ",");
  }

  // Accepte la virgule comme séparateur décimal. NaN si la saisie n'est pas un nombre.
  function parseTemp(text) {
    const cleaned = text.trim().replace(",", ".");
    if (!/^\d+(\.\d*)?$/.test(cleaned)) return NaN;
    return Math.round(parseFloat(cleaned) * 100) / 100;
  }

  return { toKey, fromKey, today, addDays, diffDays, shortDate, monthLabel, longDate, fmtTemp, parseTemp };
})();
