// Runs before the page is drawn, so that it doesn't start in the wrong colours. ui.js does the rest (setTheme).
// The hours of the day are chosen under Compte, for each device. They are kept as '07:00-21:00', and its clock decides.
globalThis.dayHours = () => {
  let kept;
  try {
    kept = localStorage.getItem('day');
  } catch {} // storage can be blocked
  return (/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(kept) ? kept : '07:00-21:00').split('-');
};
// The day can also go past midnight. When it starts and ends at the same time, it is always day.
globalThis.isNightHour = ([start, end] = dayHours(), d = new Date()) => {
  const now = [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  return start < end ? now < start || now >= end : now >= end && now < start;
};
{
  let theme = '';
  try {
    theme = localStorage.getItem('theme');
  } catch {}
  if (theme !== 'device') document.documentElement.dataset.theme = ['light', 'dark'].includes(theme) ? theme : isNightHour() ? 'dark' : 'light';
}
