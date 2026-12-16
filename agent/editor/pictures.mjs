/*
 * Pictures of one station of a line for the agent that replaces a part (D46): a browser without a
 * window draws view/bench.html, served by a Vite server of its own, so they don't depend on the
 * user's page. Both start with the first picture and stop after a while without one.
 *
 *   const pictures = await findPictures();          null when Playwright is not installed
 *   pictures.warm();                                get ready, without waiting for it
 *   await pictures.shoot({ folder, station, step, at, nth, time, focus, view, zoom }) → { jpeg, at }
 *
 * The page runs code a model wrote: it may load nothing from outside this server.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOT_TIMEOUT = 120_000;
const IDLE_MS = 5 * 60_000;
const PAGE_SHOTS = 40; // then a fresh page, so old versions don't pile up in it
// The graphics card where the browser can use it, else in software.
const ARGS = ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-extensions'];
// Playwright's own Chromium, else a browser that is already installed.
const BROWSERS = [{}, { channel: 'msedge' }, { channel: 'chrome' }];

function limited(work, ms, what) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took more than ${ms / 1000} s`)), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

class Pictures {
  constructor(chromium) {
    this.chromium = chromium;
    this.studio = null;
    this.queue = Promise.resolve();
  }

  async launch() {
    let last;
    for (const options of BROWSERS) {
      try {
        return await this.chromium.launch({ ...options, args: ARGS });
      } catch (error) {
        last = error;
      }
    }
    throw new Error(`No browser to draw with: ${last.message.split('\n')[0]}`);
  }

  async open() {
    const { createServer } = await import('vite');
    const server = await createServer({
      configFile: false,
      root: REPO,
      cacheDir: path.join(REPO, 'node_modules/.vite-bench'),
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 5190, hmr: false, watch: null },
      optimizeDeps: { entries: ['agent/editor/view/bench.html'], include: ['three'] },
    });
    await server.listen();
    try {
      return { server, browser: await this.launch(), url: server.resolvedUrls.local[0] };
    } catch (error) {
      await server.close();
      throw error;
    }
  }

  async close() {
    clearTimeout(this.idle);
    const studio = await this.studio?.catch(() => null);
    this.studio = null;
    await studio?.browser.close().catch(() => {});
    await studio?.server.close().catch(() => {});
  }

  shoot(shot) {
    const work = this.queue.then(() => this.draw(shot));
    this.queue = work.catch(() => {});
    return work;
  }

  /** The page that draws, kept from one picture to the next. */
  async page() {
    this.studio ??= this.open();
    const studio = await this.studio.catch((error) => { this.studio = null; throw error; });
    if (studio.page && studio.shots < PAGE_SHOTS) {
      studio.shots += 1;
      return studio.page;
    }
    await studio.page?.close().catch(() => {});
    studio.page = null;
    const { browser, url } = studio;
    const page = await browser.newPage({ viewport: { width: 880, height: 660 } });
    const own = (address) => address.startsWith(url) || /^(data|blob):/.test(address);
    await page.route('**/*', (route) => (own(route.request().url()) ? route.continue() : route.abort()));
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${url}agent/editor/view/bench.html`, { timeout: SHOT_TIMEOUT });
    await page.waitForFunction(() => window.shoot, null, { timeout: SHOT_TIMEOUT })
      .catch(() => { throw new Error(errors[0] ?? 'the page for pictures did not load'); });
    Object.assign(studio, { page, shots: 1 });
    return page;
  }

  /** Starts the server and the browser, which takes longest, before the first picture is asked for. */
  warm() {
    this.queue = this.queue.then(() => this.page()).then(() => this.rest(), () => {});
  }

  rest() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), IDLE_MS);
    this.idle.unref();
  }

  async draw({ folder, ...shot }) {
    clearTimeout(this.idle);
    const line = path.relative(REPO, folder).split(path.sep).join('/');
    try {
      const page = await this.page();
      const result = await limited(page.evaluate((ask) => window.shoot(ask).catch((error) => ({ error: error.message })), { line, ...shot }), SHOT_TIMEOUT, 'The picture')
        // The page hangs or is gone: the next picture starts over.
        .catch(async (error) => { await this.close(); throw error; });
      if (result.error) throw new Error(result.error);
      return result;
    } finally {
      this.rest();
    }
  }
}

let found;
export function findPictures() {
  found ??= import('playwright').then(({ chromium }) => new Pictures(chromium), () => null);
  return found;
}
