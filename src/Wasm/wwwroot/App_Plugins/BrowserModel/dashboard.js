// Shows whether Chrome's built-in model can be used, and downloads it. Chrome only starts the download after a click.
import { css, html } from '@umbraco-cms/backoffice/external/lit';
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element';

const REQUIREMENTS = 'https://developer.chrome.com/docs/ai/get-started#hardware';
const STATUS = {
  checking: 'Checking your browser.',
  missing: 'This browser has no built-in model. Use Chrome 148 or later on a computer, or add a connection to another AI provider.',
  unavailable: 'Chrome can\'t run the model on this computer. Use a connection to another AI provider instead.',
  downloadable: 'The model isn\'t on this computer yet.',
  downloading: 'Chrome is downloading the model. This can take a while.',
  available: 'The model is ready. The "Browser model" profile uses it.',
};

class BrowserModelDashboard extends UmbLitElement {
  static properties = { status: { state: true }, progress: { state: true }, error: { state: true } };

  static styles = css`
    :host { display: block; padding: var(--uui-size-layout-1); }
    uui-box { max-width: 720px; }
    p { margin-top: 0; }
    .error { color: var(--uui-color-danger); }
  `;

  constructor() {
    super();
    this.status = 'checking';
    this.progress = 0;
  }

  async connectedCallback() {
    super.connectedCallback();
    if (typeof LanguageModel === 'undefined') this.status = 'missing';
    else this.status = await LanguageModel.availability().catch(() => 'unavailable');
  }

  async #download() {
    this.status = 'downloading';
    this.error = undefined;
    try {
      const session = await LanguageModel.create({
        monitor: monitor => monitor.addEventListener('downloadprogress', event => { this.progress = event.loaded * 100; }),
      });
      session.destroy();
      // The AI provider only looks for the model for a minute after the backoffice opens.
      location.reload();
    } catch (error) {
      this.status = await LanguageModel.availability().catch(() => 'unavailable');
      this.error = error.message;
    }
  }

  render() {
    const canDownload = this.status === 'downloadable' || this.status === 'downloading';
    return html`
      <uui-box headline="AI without a key">
        <p>Chrome has a small AI model, Gemini Nano, that runs on your own computer. You don't need an API key, and your prompts stay on this computer.</p>
        <p role="status"><strong>${STATUS[this.status]}</strong></p>
        ${canDownload ? html`
          <p>Chrome needs 22 GB of free disk space to install it. <a href=${REQUIREMENTS} target="_blank" rel="noopener">See all requirements</a></p>
          ${this.progress ? html`<p><uui-progress-bar progress=${this.progress}></uui-progress-bar></p>` : ''}
          <uui-button look="primary" label="Download the model" ?disabled=${this.progress > 0} @click=${this.#download}></uui-button>` : ''}
        ${this.error ? html`<p class="error">${this.error}</p>` : ''}
        <p>It's good for short texts. It answers best in English, German, French, Spanish and Japanese, and it can't use tools, so agents can only chat.</p>
      </uui-box>`;
  }
}

customElements.define('demo-browser-model-dashboard', BrowserModelDashboard);
export default BrowserModelDashboard;
