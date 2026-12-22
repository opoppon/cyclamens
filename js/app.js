(() => {
  const $ = (id) => document.getElementById(id);

  const TEMP_MIN = 35;
  const TEMP_MAX = 38.5;
  const TOAST_MS = 5000;
  const RANGE_KEY = "cyclamens-range";

  // Données en mémoire, rechargées après chaque modification.
  let days = [];
  let cycles = [];

  async function reload() {
    days = await DB.getDays();
    cycles = Cycle.split(days);
    renderToday();
    if (!pages.chart.hidden) refreshChart();
  }

  function dayOf(date) {
    return days.find((d) => d.date === date) || { date, temperature: null, period: false };
  }

  // ---------- Toast (avec annulation éventuelle) ----------

  const toast = $("toast");
  const toastText = $("toast-text");
  const toastAction = $("toast-action");
  let toastTimer = null;
  let toastUndo = null;

  function showToast(message, undo = null) {
    clearTimeout(toastTimer);
    toastText.textContent = message;
    toastUndo = undo;
    toastAction.hidden = !undo;
    toast.hidden = false;
    toastTimer = setTimeout(hideToast, TOAST_MS);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
    toastUndo = null;
  }

  toastAction.addEventListener("click", async () => {
    const undo = toastUndo;
    hideToast();
    if (undo) await undo();
  });

  // Enregistre l'état d'un jour et propose d'annuler pendant quelques secondes.
  async function saveDay(date, state, message) {
    const previous = { ...dayOf(date) };
    await DB.setDay(date, state);
    await reload();
    showToast(message, async () => {
      await DB.setDay(date, previous);
      await reload();
      showToast("Modification annulée");
    });
  }

  // ---------- Saisie de température ----------

  // Valide un champ de température. Une valeur hors de la plage habituelle
  // affiche un avertissement et n'est acceptée qu'à la seconde validation.
  function tempValidator(input, warning) {
    let acknowledged = null;

    function show(message) {
      warning.textContent = message;
      warning.hidden = !message;
    }

    input.addEventListener("input", () => { acknowledged = null; show(""); });

    return {
      reset() { acknowledged = null; show(""); },
      // { ok, value } ; value vaut null pour un champ vide si allowEmpty.
      check(allowEmpty) {
        const raw = input.value.trim();
        if (raw === "") {
          if (allowEmpty) return { ok: true, value: null };
          show("Saisissez une température.");
          return { ok: false };
        }
        const value = Util.parseTemp(raw);
        if (Number.isNaN(value)) {
          show("Valeur invalide. Exemple : 36,50");
          return { ok: false };
        }
        if ((value < TEMP_MIN || value > TEMP_MAX) && acknowledged !== raw) {
          acknowledged = raw;
          show(`${Util.fmtTemp(value)} °C est inhabituel. Validez à nouveau pour confirmer.`);
          return { ok: false };
        }
        return { ok: true, value };
      },
    };
  }

  // ---------- Écran Minuteur ----------

  const timerView = $("timer-view");
  const tempView = $("temp-view");
  const tempInput = $("temp-input");
  const tempHint = $("temp-hint");
  const btnToggle = $("btn-toggle");
  const btnPeriod = $("btn-period");
  const ringProgress = $("ring-progress");
  const RING_LENGTH = 2 * Math.PI * 100;
  const tempCheck = tempValidator(tempInput, $("temp-warning"));

  ringProgress.style.strokeDasharray = RING_LENGTH;

  function renderToday() {
    const today = dayOf(Util.today());
    $("today-temp").textContent = today.temperature !== null
      ? `${Util.fmtTemp(today.temperature)} °C ✓`
      : "Pas encore de relevé";
    $("today-temp").classList.toggle("done", today.temperature !== null);

    btnPeriod.classList.toggle("active", today.period);
    btnPeriod.setAttribute("aria-pressed", String(today.period));

    const parts = [];
    const cycle = Cycle.current(cycles);
    if (cycle) {
      parts.push(`Cycle : J${Util.diffDays(cycle.start, Util.today()) + 1}`);
      if (cycle.ovulation) parts.push(`ovulation confirmée le ${Util.shortDate(cycle.ovulation.confirmDate)}`);
    } else {
      parts.push("Touchez 🩸 le premier jour des règles pour suivre le cycle.");
    }
    if (today.period) parts.unshift("Règles");
    $("cycle-info").textContent = parts.join(" · ");
  }

  function setToggleState(running) {
    btnToggle.innerHTML = running
      ? '<span class="icon-pause"><span></span><span></span></span>'
      : '<span class="icon-play"></span>';
    btnToggle.setAttribute("aria-label", running ? "Pause" : "Démarrer");
  }

  // Garde l'écran allumé pendant le minuteur (thermomètre en bouche, mains occupées).
  let wakeLock = null;

  async function acquireWakeLock() {
    if (!("wakeLock" in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    } catch {
      wakeLock = null; // refusé (économie d'énergie...) : on continue sans
    }
  }

  function releaseWakeLock() {
    if (wakeLock) wakeLock.release();
    wakeLock = null;
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Timer.isRunning()) acquireWakeLock();
  });

  // Signal de fin : vibration (Android) et trois bips. Le contexte audio est
  // créé lors d'un appui, sans quoi iOS refuse de jouer le son.
  let audioCtx = null;

  function unlockAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioCtx = audioCtx || new AudioCtx();
    if (audioCtx.state === "suspended") audioCtx.resume();
  }

  function alarm() {
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    [0, 0.35, 0.7].forEach((offset) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, t + offset);
      gain.gain.exponentialRampToValueAtTime(0.3, t + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.25);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t + offset);
      osc.stop(t + offset + 0.3);
    });
  }

  function showTempView(hint) {
    const today = dayOf(Util.today());
    tempHint.textContent = today.temperature !== null
      ? `${hint} Remplacera le relevé du jour (${Util.fmtTemp(today.temperature)} °C).`
      : hint;
    tempInput.value = "";
    tempCheck.reset();
    timerView.hidden = true;
    tempView.hidden = false;
    tempInput.focus();
  }

  function showTimerView() {
    tempView.hidden = true;
    timerView.hidden = false;
    Timer.reset();
    setToggleState(false);
  }

  Timer.init({
    onTick: (text, progress) => {
      $("timer-display").textContent = text;
      ringProgress.style.strokeDashoffset = RING_LENGTH * progress;
    },
    onDone: () => {
      setToggleState(false);
      releaseWakeLock();
      alarm();
      showTempView("Temps écoulé. Saisissez la température.");
    },
  });

  btnToggle.addEventListener("click", () => {
    if (Timer.isRunning()) {
      Timer.pause();
      releaseWakeLock();
      setToggleState(false);
    } else {
      unlockAudio();
      acquireWakeLock();
      Timer.start();
      setToggleState(true);
    }
  });

  $("btn-reset").addEventListener("click", () => {
    Timer.reset();
    releaseWakeLock();
    setToggleState(false);
  });

  $("btn-direct").addEventListener("click", () => {
    Timer.reset();
    releaseWakeLock();
    setToggleState(false);
    showTempView("Saisissez la température.");
  });

  $("btn-cancel-temp").addEventListener("click", showTimerView);

  tempView.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { ok, value } = tempCheck.check(false);
    if (!ok) {
      tempInput.focus();
      return;
    }
    tempInput.blur();
    showTimerView();
    const date = Util.today();
    await saveDay(date, { ...dayOf(date), temperature: value }, `Enregistré : ${Util.fmtTemp(value)} °C`);
  });

  btnPeriod.addEventListener("click", async () => {
    const date = Util.today();
    const today = dayOf(date);
    await saveDay(date, { ...today, period: !today.period },
      today.period ? "Jour de règles retiré" : "Jour de règles enregistré");
  });

  // ---------- Écran Courbe ----------

  const chartTargets = { yAxis: $("chart-y-axis"), plot: $("chart-svg"), scroller: $("chart-scroller") };
  const rangeButtons = document.querySelectorAll(".range-btn");
  const cycleNav = $("cycle-nav");
  let currentRange = localStorage.getItem(RANGE_KEY) || "cycle";
  let cycleIndex = null; // null : dernier cycle

  function realCycles() {
    return cycles.filter((c) => !c.partial);
  }

  // Bornes affichées selon la période choisie.
  function currentBounds() {
    const today = Util.today();
    if (currentRange === "cycle") {
      const list = realCycles();
      if (list.length > 0) {
        const index = cycleIndex === null ? list.length - 1 : Math.min(cycleIndex, list.length - 1);
        const c = list[index];
        return { from: c.start, to: c.end ?? today, cycle: c, index, count: list.length };
      }
      return { from: Util.addDays(today, -29), to: today, cycle: null };
    }
    return { from: Util.addDays(today, -(parseInt(currentRange, 10) - 1)), to: today };
  }

  function renderCycleNav(bounds) {
    cycleNav.hidden = currentRange !== "cycle";
    if (cycleNav.hidden) return;
    const { cycle, index, count } = bounds;
    if (!cycle) {
      $("cycle-title").textContent = "Aucun cycle : 30 derniers jours";
      $("cycle-prev").disabled = true;
      $("cycle-next").disabled = true;
      return;
    }
    const length = Util.diffDays(cycle.start, bounds.to) + 1;
    $("cycle-title").textContent = cycle.end
      ? `Du ${Util.shortDate(cycle.start)} au ${Util.shortDate(cycle.end)} (${length} j)`
      : `En cours depuis le ${Util.shortDate(cycle.start)} (J${length})`;
    $("cycle-prev").disabled = index === 0;
    $("cycle-next").disabled = index === count - 1;
  }

  function refreshChart() {
    const bounds = currentBounds();
    renderCycleNav(bounds);
    const result = Chart.render(chartTargets, days, cycles, bounds.from, bounds.to);

    $("chart-hint").textContent = result.hasValues
      ? "Touchez un jour pour le modifier."
      : "Aucun relevé sur cette période. Touchez un jour pour en ajouter.";

    const info = $("ovulation-info");
    const ovulations = result.ovulations;
    info.hidden = ovulations.length === 0;
    info.textContent = ovulations.length === 1
      ? `Ovulation confirmée le ${Util.shortDate(ovulations[0].confirmDate)} : 3 températures au-dessus de la ligne de base (${Util.fmtTemp(ovulations[0].baseline)} °C).`
      : `Ovulations confirmées : ${ovulations.map((o) => Util.shortDate(o.confirmDate)).join(", ")}.`;
  }

  function selectRange(range) {
    currentRange = range;
    cycleIndex = null;
    localStorage.setItem(RANGE_KEY, range);
    rangeButtons.forEach((b) => b.classList.toggle("active", b.dataset.range === range));
    refreshChart();
  }

  rangeButtons.forEach((btn) => btn.addEventListener("click", () => selectRange(btn.dataset.range)));
  rangeButtons.forEach((b) => b.classList.toggle("active", b.dataset.range === currentRange));

  function moveCycle(delta) {
    const bounds = currentBounds();
    if (!bounds.cycle) return;
    cycleIndex = Math.max(0, Math.min(bounds.count - 1, bounds.index + delta));
    refreshChart();
  }

  $("cycle-prev").addEventListener("click", () => moveCycle(-1));
  $("cycle-next").addEventListener("click", () => moveCycle(1));

  chartTargets.plot.addEventListener("click", (e) => {
    const hit = e.target.closest(".day-hit");
    if (hit) openSheet(hit.dataset.date);
  });

  $("btn-add-day").addEventListener("click", () => openSheet(Util.today()));

  // Le graphique dépend de la largeur disponible.
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (!pages.chart.hidden) refreshChart(); }, 150);
  });

  // ---------- Panneau d'édition d'un jour ----------

  const sheet = $("day-sheet");
  const sheetDate = $("sheet-date");
  const sheetTemp = $("sheet-temp");
  const sheetPeriod = $("sheet-period");
  const sheetDelete = $("sheet-delete");
  const sheetCheck = tempValidator(sheetTemp, $("sheet-warning"));

  function fillSheet(date) {
    const day = dayOf(date);
    const exists = day.temperature !== null || day.period;
    $("sheet-title").textContent = Util.longDate(date);
    sheetTemp.value = day.temperature !== null ? Util.fmtTemp(day.temperature) : "";
    sheetPeriod.checked = day.period;
    sheetDelete.hidden = !exists;
    sheetCheck.reset();
  }

  function openSheet(date) {
    sheetDate.max = Util.today();
    sheetDate.value = date;
    fillSheet(date);
    sheet.showModal();
  }

  sheetDate.addEventListener("change", () => {
    if (sheetDate.value) fillSheet(sheetDate.value);
  });

  $("sheet-cancel").addEventListener("click", () => sheet.close());

  // Un appui sur le fond (hors du panneau) ferme le panneau.
  sheet.addEventListener("click", (e) => {
    if (e.target === sheet) sheet.close();
  });

  $("day-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const date = sheetDate.value;
    if (!date || date > Util.today()) {
      sheetDate.focus();
      return;
    }
    const { ok, value } = sheetCheck.check(true);
    if (!ok) {
      sheetTemp.focus();
      return;
    }
    sheet.close();
    await saveDay(date, { temperature: value, period: sheetPeriod.checked },
      `${Util.shortDate(date)} enregistré`);
  });

  sheetDelete.addEventListener("click", async () => {
    const date = sheetDate.value;
    sheet.close();
    await saveDay(date, { temperature: null, period: false }, `${Util.shortDate(date)} supprimé`);
  });

  // ---------- Sauvegarde ----------

  function download(filename, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  $("btn-export-json").addEventListener("click", () => {
    const data = { app: "cyclamens", version: 1, exportedAt: new Date().toISOString(), days };
    download(`cyclamens-${Util.today()}.json`, JSON.stringify(data, null, 2), "application/json");
  });

  // Point-virgule et virgule décimale : ouverture directe dans un tableur français.
  $("btn-export-csv").addEventListener("click", () => {
    const lines = ["date;temperature;regles"].concat(days.map((d) =>
      `${d.date};${d.temperature !== null ? Util.fmtTemp(d.temperature) : ""};${d.period ? "oui" : ""}`));
    download(`cyclamens-${Util.today()}.csv`, "﻿" + lines.join("\r\n"), "text/csv");
  });

  $("btn-import").addEventListener("click", () => $("import-file").click());

  $("import-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== "cyclamens" || !Array.isArray(data.days)) throw new Error("format");
      const imported = data.days
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
        .map((d) => ({
          date: d.date,
          temperature: typeof d.temperature === "number" ? d.temperature : null,
          period: d.period === true,
        }));
      await DB.importDays(imported);
      await reload();
      showToast(`${imported.length} jours restaurés`);
    } catch {
      showToast("Fichier de sauvegarde invalide");
    }
  });

  // ---------- Navigation ----------

  const pages = {
    timer: $("page-timer"),
    chart: $("page-chart"),
  };
  const navButtons = document.querySelectorAll(".nav-btn");

  navButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.page;
      navButtons.forEach((b) => b.classList.toggle("active", b === btn));
      Object.entries(pages).forEach(([name, el]) => { el.hidden = name !== target; });
      if (target === "chart") refreshChart();
    });
  });

  // Au retour sur l'app (le lendemain matin par exemple), "aujourd'hui" a pu changer.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) reload();
  });

  reload();

  // ---------- Service worker (fonctionnement hors-ligne) ----------

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js");
    });
  }
})();
