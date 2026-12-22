// Découpage en cycles et détection de l'ovulation.
// Un cycle commence au premier jour d'une série de jours de règles consécutifs.
const Cycle = (() => {
  // Règle "3 sur 6" : 3 températures consécutives au-dessus de la plus haute
  // des 6 précédentes (la ligne de base), dont une à +0,2 °C au moins.
  const BASELINE_WINDOW = 6;
  const RISE_THRESHOLD = 0.2;
  const EPSILON = 1e-9;

  function detectOvulation(temps) {
    for (let i = BASELINE_WINDOW; i <= temps.length - 3; i++) {
      const baseline = Math.max(...temps.slice(i - BASELINE_WINDOW, i).map((d) => d.temperature));
      const rise = temps.slice(i, i + 3);
      const allAbove = rise.every((d) => d.temperature > baseline + EPSILON);
      const strong = rise.some((d) => d.temperature >= baseline + RISE_THRESHOLD - EPSILON);
      if (allAbove && strong) {
        return {
          baseline,
          riseDates: rise.map((d) => d.date),
          confirmDate: rise[2].date,
        };
      }
    }
    return null;
  }

  // Retourne les cycles triés : { start, end, partial, ovulation }.
  // end vaut null pour le cycle en cours. partial marque les relevés antérieurs
  // au premier jour de règles connu (début de cycle inconnu).
  function split(days) {
    const periodDates = new Set(days.filter((d) => d.period).map((d) => d.date));
    const starts = [...periodDates].filter((d) => !periodDates.has(Util.addDays(d, -1))).sort();

    const segments = [];
    if (days.length > 0 && (starts.length === 0 || days[0].date < starts[0])) {
      segments.push({
        start: days[0].date,
        end: starts.length ? Util.addDays(starts[0], -1) : null,
        partial: true,
      });
    }
    starts.forEach((start, i) => {
      segments.push({
        start,
        end: i + 1 < starts.length ? Util.addDays(starts[i + 1], -1) : null,
        partial: false,
      });
    });

    return segments.map((c) => {
      const temps = days.filter((d) =>
        d.temperature !== null && d.date >= c.start && (c.end === null || d.date <= c.end));
      return { ...c, ovulation: detectOvulation(temps) };
    });
  }

  function current(cycles) {
    const last = cycles[cycles.length - 1];
    return last && last.end === null && !last.partial ? last : null;
  }

  return { split, current };
})();
