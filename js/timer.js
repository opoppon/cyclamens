// Minuteur basé sur un timestamp de référence (précis même si l'onglet est mis en veille).
const Timer = (() => {
  const DURATION_MS = 3 * 60 * 1000;

  let endAt = null;          // timestamp de fin visé
  let remaining = DURATION_MS;
  let intervalId = null;
  let onTick = () => {};
  let onDone = () => {};

  function format(ms) {
    const s = Math.ceil(ms / 1000);
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }

  function emit() {
    onTick(format(remaining), 1 - remaining / DURATION_MS);
  }

  function tick() {
    remaining = Math.max(0, endAt - Date.now());
    emit();
    if (remaining <= 0) {
      stop();
      onDone();
    }
  }

  function start() {
    if (intervalId) return;
    endAt = Date.now() + remaining;
    intervalId = setInterval(tick, 100);
    tick();
  }

  function pause() {
    if (!intervalId) return;
    clearInterval(intervalId);
    intervalId = null;
    remaining = Math.max(0, endAt - Date.now());
  }

  function stop() {
    if (intervalId) clearInterval(intervalId);
    intervalId = null;
  }

  function reset() {
    stop();
    remaining = DURATION_MS;
    emit();
  }

  function isRunning() {
    return intervalId !== null;
  }

  // Au retour au premier plan, le navigateur a pu suspendre l'intervalle.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && intervalId) tick();
  });

  function init(handlers) {
    onTick = handlers.onTick || onTick;
    onDone = handlers.onDone || onDone;
    emit();
  }

  return { init, start, pause, reset, isRunning };
})();
