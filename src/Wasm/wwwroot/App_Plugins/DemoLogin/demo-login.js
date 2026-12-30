// Shows the demo login on the login page and fills in the form.
// Every visitor has a private copy of the database, so the login protects nothing that is shared.
export const onInit = async () => {
  const auth = document.querySelector('umb-auth');
  if (!auth) return;
  const { email, password } = await (await fetch('/App_Plugins/DemoLogin/credentials.json')).json();
  const form = await whenPresent(auth, '#umb-login-form');
  if (auth.querySelector('#demo-login')) return;

  const box = document.createElement('div');
  box.id = 'demo-login';
  box.innerHTML = `
    <style>
      #demo-login { margin-bottom: 1.5rem; padding: 1rem; border-radius: 4px; background: #fff0ea; color: #1b264f; font-size: 14px; line-height: 1.5; }
      #demo-login dl { display: grid; grid-template-columns: auto 1fr; gap: .15rem .75rem; margin: 0 0 .75rem; }
      #demo-login dd { margin: 0; font-family: monospace; user-select: all; overflow-wrap: anywhere; }
      #demo-login p { margin: 0 0 .75rem; }
      #demo-login a, #demo-login button { font: inherit; color: #283a97; text-decoration: underline; background: none; border: 0; padding: 0; margin-right: 1rem; cursor: pointer; }
    </style>
    <p>This is your own copy of Umbraco. It runs in your browser, and only you can see your changes.</p>
    <dl><dt>Email</dt><dd data-email></dd><dt>Password</dt><dd data-password></dd></dl>
    <a href="/">View website</a><a href="/licenses.txt" target="_blank">Licenses</a><button type="button" data-reset>Start over</button>`;
  box.querySelector('[data-email]').textContent = email;
  box.querySelector('[data-password]').textContent = password;
  auth.insertBefore(box, form);

  for (const [name, value] of [['username', email], ['password', password]]) {
    const input = form.querySelector(`input[name=${name}]`);
    if (input.value) continue;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const reset = box.querySelector('[data-reset]');
  // Only the page that runs Umbraco can delete the data.
  if (window.parent === window) return reset.remove();
  reset.onclick = () => {
    if (reset.dataset.armed) return window.parent.postMessage({ type: 'reset' }, location.origin);
    reset.dataset.armed = '1';
    reset.textContent = 'Click again to delete all your changes';
    setTimeout(() => { delete reset.dataset.armed; reset.textContent = 'Start over'; }, 4000);
  };
};

function whenPresent(root, selector) {
  return new Promise(resolve => {
    const find = () => root.querySelector(selector);
    if (find()) return resolve(find());
    const observer = new MutationObserver(() => { if (find()) { observer.disconnect(); resolve(find()); } });
    observer.observe(root, { childList: true, subtree: true });
  });
}
