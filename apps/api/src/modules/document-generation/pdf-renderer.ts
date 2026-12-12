import { Logger } from '@nestjs/common';
import { Browser, chromium } from 'playwright';
import { withDocumentFonts } from './document-fonts';
import { PdfGenerationFailedException } from './exceptions';

const logger = new Logger('PdfRenderer');

/** Renders running at once; the rest wait their turn. */
const DEFAULT_MAX_CONCURRENT = 2;
/** The browser is closed after this long with nothing to render. */
const DEFAULT_IDLE_CLOSE_MS = 5 * 60 * 1000;

/**
 * One headless Chromium shared by every render, instead of one launch per
 * document: launching costs about a second and a few hundred MB, which a
 * burst of contracts would pay over and over. Each render still gets its own
 * browser context, so no state (cookies, storage, cache) passes between
 * documents.
 *
 * - Launched on first use, and again if it has crashed or was closed.
 * - At most PDF_MAX_CONCURRENT renders run at once (default 2); the rest
 *   queue, so a burst can't exhaust the server's memory.
 * - Closed after PDF_IDLE_CLOSE_MS without renders (default 5 minutes), so
 *   an idle server doesn't keep Chromium resident, and on shutdown.
 *
 * PLAYWRIGHT_CHROMIUM_PATH lets a deployment pin an explicit browser binary;
 * a normal deployment that has run `npx playwright install chromium` needs
 * neither the env var nor this override.
 */
export class PdfBrowserPool {
  private browser: Promise<Browser> | null = null;
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  private idleTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly launch: () => Promise<Browser> = () =>
      chromium.launch({
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      }),
    private readonly maxConcurrent = positiveNumber(
      process.env.PDF_MAX_CONCURRENT,
      DEFAULT_MAX_CONCURRENT,
    ),
    private readonly idleCloseMs = positiveNumber(
      process.env.PDF_IDLE_CLOSE_MS,
      DEFAULT_IDLE_CLOSE_MS,
    ),
  ) {}

  async render(html: string): Promise<Buffer> {
    await this.acquire();
    try {
      const browser = await this.getBrowser();
      // CA-5: company admins write these templates, so the page gets no
      // JavaScript and no network: anything but inline data: content is
      // refused, so a template can't make the server fetch internal URLs.
      const context = await browser.newContext({ javaScriptEnabled: false });
      try {
        await context.route('**/*', (route) =>
          route.request().url().startsWith('data:')
            ? route.continue()
            : route.abort(),
        );
        const page = await context.newPage();
        await page.setContent(withDocumentFonts(html), { waitUntil: 'load' });
        // E2E-1: the document font is embedded with font-display: block, so
        // text stays invisible until it has loaded, and "load" doesn't wait
        // for that: printing straight away stored about one document in four
        // with no text. Reading layout first makes the page ask for the faces
        // it uses; then wait until they are ready. (Evaluate still runs with
        // page scripts disabled.)
        await page.evaluate(async () => {
          void document.body.offsetHeight;
          await document.fonts.ready;
        });
        return await page.pdf({ format: 'A4', printBackground: true });
      } finally {
        await context.close().catch(() => undefined);
      }
    } finally {
      this.release();
    }
  }

  /** Closes the browser, if one is running. Renders in progress fail. */
  async close(): Promise<void> {
    this.clearIdleTimer();
    const browser = this.browser;
    this.browser = null;
    if (browser === null) return;
    try {
      await (await browser).close();
    } catch {
      // It never launched, or is already gone.
    }
  }

  private getBrowser(): Promise<Browser> {
    if (this.browser !== null) {
      const current = this.browser;
      return current.then((browser) => {
        if (browser.isConnected()) return browser;
        // Crashed or killed: start a fresh one, once, for every caller.
        if (this.browser === current) this.browser = null;
        return this.getBrowser();
      });
    }

    const launching = this.launch().then((browser) => {
      browser.on('disconnected', () => {
        if (this.browser === launching) this.browser = null;
      });
      return browser;
    });
    // A failed launch must not stick: the next render tries again.
    launching.catch(() => {
      if (this.browser === launching) this.browser = null;
    });
    this.browser = launching;
    return launching;
  }

  private async acquire(): Promise<void> {
    this.clearIdleTimer();
    if (this.active < this.maxConcurrent) {
      this.active++;
      return;
    }
    // release() hands its slot straight to the next waiter.
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) {
      next();
      return;
    }
    this.active--;
    if (this.active === 0) this.scheduleIdleClose();
  }

  private scheduleIdleClose(): void {
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => void this.close(), this.idleCloseMs);
    // Never keeps the process alive on its own.
    this.idleTimer.unref();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}

function positiveNumber(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const pool = new PdfBrowserPool();

export async function renderHtmlToPdf(html: string): Promise<Buffer> {
  try {
    return await pool.render(html);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.error(`PDF rendering failed: ${reason}`);
    throw new PdfGenerationFailedException(reason);
  }
}

/** Shuts the shared browser down; called when the application stops. */
export function closePdfBrowser(): Promise<void> {
  return pool.close();
}
