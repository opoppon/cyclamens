// Courbe des températures jour par jour, sur un axe de dates continu :
// les jours sans relevé restent des trous. L'axe Y est dessiné dans un SVG
// à part pour rester visible quand la courbe défile horizontalement.
const Chart = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const HEIGHT = 260;
  const PAD_TOP = 22;
  const PAD_BOTTOM = 44;
  const PAD_X = 12;
  const PLOT_BOTTOM = HEIGHT - PAD_BOTTOM;
  const PERIOD_BAND_Y = PLOT_BOTTOM + 5;
  const LABEL_Y = PLOT_BOTTOM + 30;
  const Y_AXIS_WIDTH = 40;
  const MIN_SPAN = 0.6;
  const DEFAULT_MIN = 36.2;
  const DEFAULT_MAX = 36.8;

  function el(tag, attrs, text) {
    const node = document.createElementNS(NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clear(svg) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
  }

  // Un cycle ou un mois tient dans l'écran ; au-delà, la courbe défile.
  function minSpacingFor(dayCount) {
    if (dayCount <= 45) return 9;
    if (dayCount <= 100) return 12;
    if (dayCount <= 200) return 8;
    return 5;
  }

  // Bornes Y arrondies au dixième, avec un écart minimal pour ne pas
  // exagérer de petites variations.
  function yBounds(values) {
    if (values.length === 0) return { min: DEFAULT_MIN, max: DEFAULT_MAX };
    let min = Math.floor((Math.min(...values) - 0.05) * 10) / 10;
    let max = Math.ceil((Math.max(...values) + 0.05) * 10) / 10;
    if (max - min < MIN_SPAN) {
      const extra = (MIN_SPAN - (max - min)) / 2;
      min = Math.floor((min - extra) * 10) / 10;
      max = Math.ceil((max + extra) * 10) / 10;
    }
    return { min, max };
  }

  // Étiquettes espacées d'au moins LABEL_MIN_WIDTH pixels, alignées sur le
  // dernier jour affiché pour que celui-ci soit toujours étiqueté.
  const LABEL_MIN_WIDTH = 34;

  function dateLabel(date, to, spacing) {
    if (spacing < 8) return Util.fromKey(date).getDate() === 1 ? Util.monthLabel(date) : null;
    const stride = Math.ceil(LABEL_MIN_WIDTH / spacing);
    return Util.diffDays(date, to) % stride === 0 ? Util.shortDate(date) : null;
  }

  // targets : { yAxis, plot, scroller } ; from/to : bornes incluses ("YYYY-MM-DD").
  function render(targets, days, cycles, from, to) {
    const { yAxis, plot, scroller } = targets;
    clear(yAxis);
    clear(plot);

    const dayCount = Util.diffDays(from, to) + 1;
    const byDate = new Map(days.filter((d) => d.date >= from && d.date <= to).map((d) => [d.date, d]));
    const visibleCycles = cycles.filter((c) => c.ovulation && c.start <= to && (c.end === null || c.end >= from));

    const values = [...byDate.values()].filter((d) => d.temperature !== null).map((d) => d.temperature);
    const baselines = visibleCycles.map((c) => c.ovulation.baseline);
    const { min, max } = yBounds([...values, ...baselines]);

    const available = scroller.clientWidth - PAD_X * 2;
    const spacing = Math.max(available / dayCount, minSpacingFor(dayCount));
    const width = Math.max(scroller.clientWidth, dayCount * spacing + PAD_X * 2);

    const xOf = (date) => PAD_X + (Util.diffDays(from, date) + 0.5) * spacing;
    const yOf = (v) => PLOT_BOTTOM - ((v - min) / (max - min)) * (PLOT_BOTTOM - PAD_TOP);

    for (const svg of [yAxis, plot]) svg.setAttribute("height", HEIGHT);
    yAxis.setAttribute("width", Y_AXIS_WIDTH);
    yAxis.setAttribute("viewBox", `0 0 ${Y_AXIS_WIDTH} ${HEIGHT}`);
    plot.setAttribute("width", width);
    plot.setAttribute("viewBox", `0 0 ${width} ${HEIGHT}`);

    // Grille et graduations : tous les 0,1 °C, étiquettes espacées si l'écart est grand.
    const steps = Math.round((max - min) * 10);
    const labelEvery = steps > 10 ? 2 : 1;
    for (let i = 0; i <= steps; i++) {
      const v = min + i / 10;
      const y = yOf(v);
      plot.appendChild(el("line", { class: i === 0 ? "axis-line" : "grid-line", x1: 0, y1: y, x2: width, y2: y }));
      if (i % labelEvery === 0) {
        yAxis.appendChild(el("text", { class: "axis-label", x: Y_AXIS_WIDTH - 6, y: y + 3, "text-anchor": "end" },
          v.toFixed(1).replace(".", ",")));
      }
    }

    // Zones touchables (une par jour), étiquettes de dates et bande des règles.
    for (let i = 0; i < dayCount; i++) {
      const date = Util.addDays(from, i);
      const x = xOf(date);
      const day = byDate.get(date);

      plot.appendChild(el("rect", {
        class: "day-hit", "data-date": date,
        x: x - spacing / 2, y: 0, width: spacing, height: HEIGHT,
      }));

      if (day && day.period) {
        plot.appendChild(el("rect", {
          class: "period-band", x: x - spacing / 2 + 1, y: PERIOD_BAND_Y, width: Math.max(spacing - 2, 2), height: 6, rx: 2,
        }));
      }

      const label = dateLabel(date, to, spacing);
      if (label) {
        plot.appendChild(el("text", {
          class: date === Util.today() ? "date-label date-label-today" : "date-label",
          x, y: LABEL_Y, "text-anchor": spacing >= 8 ? "middle" : "start",
        }, label));
      }
    }

    // Débuts de cycle.
    for (const c of cycles) {
      if (c.partial || c.start < from || c.start > to) continue;
      const x = xOf(c.start) - spacing / 2;
      plot.appendChild(el("line", { class: "cycle-line", x1: x, y1: PAD_TOP - 14, x2: x, y2: PLOT_BOTTOM }));
      plot.appendChild(el("text", { class: "cycle-label", x: x + 3, y: PAD_TOP - 6 }, "J1"));
    }

    // Lignes de base des cycles où l'ovulation est confirmée.
    for (const c of visibleCycles) {
      const start = c.start > from ? c.start : from;
      const end = c.end === null || c.end > to ? to : c.end;
      const y = yOf(c.ovulation.baseline);
      plot.appendChild(el("line", {
        class: "coverline", x1: xOf(start) - spacing / 2, y1: y, x2: xOf(end) + spacing / 2, y2: y,
      }));
    }

    // Courbe : trait plein entre jours consécutifs, pointillé au-dessus d'un trou.
    const points = [...byDate.values()].filter((d) => d.temperature !== null);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const gap = Util.diffDays(a.date, b.date) > 1;
      plot.appendChild(el("line", {
        class: gap ? "curve curve-gap" : "curve",
        x1: xOf(a.date), y1: yOf(a.temperature), x2: xOf(b.date), y2: yOf(b.temperature),
      }));
    }

    const riseDates = new Set(visibleCycles.flatMap((c) => c.ovulation.riseDates));
    const showValues = spacing >= 34;
    const radius = spacing >= 12 ? 4.5 : 3;
    for (const p of points) {
      const x = xOf(p.date);
      const y = yOf(p.temperature);
      plot.appendChild(el("circle", { class: riseDates.has(p.date) ? "point point-rise" : "point", cx: x, cy: y, r: radius }));
      if (showValues) {
        plot.appendChild(el("text", { class: "point-value", x, y: y - 9, "text-anchor": "middle" }, Util.fmtTemp(p.temperature)));
      }
    }

    // Les jours récents sont à droite : on s'y place d'emblée.
    scroller.scrollLeft = scroller.scrollWidth;

    return {
      hasValues: points.length > 0,
      hasPeriod: [...byDate.values()].some((d) => d.period),
      ovulations: visibleCycles.map((c) => c.ovulation)
        .filter((o) => o.confirmDate >= from && o.confirmDate <= to),
    };
  }

  return { render };
})();
