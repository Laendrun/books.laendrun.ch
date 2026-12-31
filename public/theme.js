// Runs before the page is drawn, so that it doesn't start in the wrong colours. ui.js does the rest (setTheme).
// It is night from 21:00 to 7:00, by the clock of the device.
globalThis.isNightHour = (hour = new Date().getHours()) => hour >= 21 || hour < 7;
{
  let theme = '';
  try {
    theme = localStorage.getItem('theme');
  } catch {} // storage can be blocked
  if (theme !== 'device') document.documentElement.dataset.theme = ['light', 'dark'].includes(theme) ? theme : isNightHour() ? 'dark' : 'light';
}
