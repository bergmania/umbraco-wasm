const $ = id => document.getElementById(id);
let worker, ready = false;

function sendPort() {
  const channel = new MessageChannel();
  worker.postMessage({ type: 'port' }, [channel.port1]);
  navigator.serviceWorker.controller.postMessage({ type: 'port' }, [channel.port2]);
}

// How far each step brings the bar, in percent. Only the download can be counted. The last step moves slowly toward
// its end while Umbraco starts.
const STEPS = { runtime: [0, 60], files: [60, 70], umbraco: [70, 97] };

function showProgress({ step, message, loaded, total }) {
  const [from, to] = STEPS[step], bar = $('progress'), fill = bar.firstElementChild;
  const percent = total ? from + (to - from) * loaded / total : step === 'umbraco' ? to : from;
  if (step === 'umbraco') fill.style.transition = 'width 9s cubic-bezier(.1, .6, .4, 1)';
  // More files can be added to the total along the way. The bar never moves back.
  if (percent > Number(bar.ariaValueNow)) { bar.ariaValueNow = String(Math.round(percent)); fill.style.width = `${percent}%`; }
  if (message) $('message').textContent = message;
  const names = Object.keys(STEPS);
  for (const item of document.querySelectorAll('[data-step]')) {
    const distance = names.indexOf(item.dataset.step) - names.indexOf(step);
    item.className = distance < 0 ? 'done' : distance === 0 ? 'active' : '';
  }
}

// The first visit leaves time to read the page. It opens by itself after half a minute.
async function firstVisit() {
  $('progress').firstElementChild.style.transition = '';
  $('progress').ariaValueNow = '100';
  $('progress').firstElementChild.style.width = '100%';
  for (const item of document.querySelectorAll('[data-step]')) item.className = 'done';
  $('message').textContent = 'Umbraco is ready.';
  $('start').hidden = false;
  $('open').focus({ preventScroll: true });
  const opened = new Promise(resolve => { $('open').onclick = () => resolve(true); });
  for (let seconds = 30; seconds > 0; seconds--) {
    $('countdown').textContent = `Opens by itself in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
    if (await Promise.race([opened, new Promise(resolve => setTimeout(resolve, 1000))])) return;
  }
}

function go(path) { $('frame').src = path; }

// After an update, the old service worker is replaced once its last requests have ended, and sendPort ends them.
// A page that loads during the swap loses some of its files, so wait until the new one is in charge.
async function serviceWorkerSettled() {
  await updated;
  const next = registration.installing ?? registration.waiting ?? registration.active;
  while (navigator.serviceWorker.controller !== next && next.state !== 'redundant') await new Promise(resolve => setTimeout(resolve, 50));
}

async function onHost({ data }) {
  if ((data.type === 'progress' && !data.total) || data.type === 'ready') console.info(`[host] ${data.elapsed} ms: ${data.message ?? 'Ready'}`);
  if (data.type === 'progress') showProgress(data);
  if (data.type === 'saved') $('status').hidden = true;
  if (data.type === 'save-failed') {
    $('status').textContent = `Your changes are not saved: ${data.message}`;
    $('status').hidden = false;
  }
  if (data.type === 'reset-done') location.href = '/__host/';
  if (data.type === 'failed') {
    $('splash').classList.add('failed');
    $('splash').querySelector('.lead').hidden = true;
    $('retry').hidden = false;
    $('splash').querySelector('h1').textContent = 'Umbraco did not start';
    $('message').textContent = data.message;
  }
  if (data.type === 'ready') {
    ready = true;
    sendPort();
    await Promise.race([serviceWorkerSettled(), new Promise(resolve => setTimeout(resolve, 10000))]);
    if (!data.restored) await firstVisit();
    $('splash').hidden = true;
    $('frame').hidden = false;
    // Only follow addresses on this site. Compare the parsed address, because that is what the browser opens.
    const target = new URLSearchParams(location.search).get('go') || '/umbraco';
    const address = URL.canParse(target, location.origin) ? new URL(target, location.origin) : null;
    go(address?.origin === location.origin ? address.href : '/umbraco');
  }
}

$('retry').onclick = () => location.reload();

// The login page has a "Start over" button.
window.addEventListener('message', ({ data, origin, source }) => {
  if (origin === location.origin && source === $('frame').contentWindow && data?.type === 'reset') worker.postMessage({ type: 'reset' });
});

// Tells the service worker that the next page in this tab replaces the shell, and with it the host.
window.addEventListener('beforeunload', () => navigator.serviceWorker.controller?.postMessage({ type: 'leaving' }));

navigator.serviceWorker.addEventListener('message', ({ data }) => { if (data.type === 'need-port' && ready) sendPort(); });
const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
const updated = registration.update().catch(() => {});
await navigator.serviceWorker.ready;
if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
worker = new Worker('./host.js', { type: 'module' });
worker.onmessage = onHost;
worker.onerror = event => onHost({ data: { type: 'failed', message: event.message || 'The worker failed to load.' } });
