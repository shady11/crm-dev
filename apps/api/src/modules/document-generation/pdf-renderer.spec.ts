import type { Browser } from 'playwright';
import { PdfBrowserPool } from './pdf-renderer';

/** A fake Chromium: records contexts and lets a test hold renders open. */
function fakeBrowser() {
  let connected = true;
  const listeners: (() => void)[] = [];
  const contexts: { close: jest.Mock }[] = [];
  let gate: Promise<void> = Promise.resolve();

  const browser = {
    isConnected: () => connected,
    on: (_event: string, listener: () => void) => listeners.push(listener),
    close: jest.fn(() => {
      connected = false;
      return Promise.resolve();
    }),
    newContext: jest.fn(() => {
      const context = {
        route: jest.fn().mockResolvedValue(undefined),
        close: jest.fn().mockResolvedValue(undefined),
        newPage: jest.fn().mockResolvedValue({
          setContent: jest.fn(() => gate),
          evaluate: jest.fn().mockResolvedValue(undefined),
          pdf: jest.fn().mockResolvedValue(Buffer.from('%PDF')),
        }),
      };
      contexts.push(context);
      return Promise.resolve(context);
    }),
  };

  return {
    browser: browser as unknown as Browser,
    raw: browser,
    contexts,
    crash() {
      connected = false;
      listeners.forEach((listener) => listener());
    },
    hold() {
      let open!: () => void;
      gate = new Promise((resolve) => (open = resolve));
      return () => open();
    },
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('PdfBrowserPool', () => {
  it('launches one browser and reuses it, with a fresh context per document', async () => {
    const fake = fakeBrowser();
    const launch = jest.fn().mockResolvedValue(fake.browser);
    const pool = new PdfBrowserPool(launch, 2, 60_000);

    await pool.render('<p>a</p>');
    await pool.render('<p>b</p>');

    expect(launch).toHaveBeenCalledTimes(1);
    expect(fake.raw.newContext).toHaveBeenCalledTimes(2);
    expect(fake.raw.newContext).toHaveBeenCalledWith({
      javaScriptEnabled: false,
    });
    expect(fake.contexts.every((c) => c.close.mock.calls.length === 1)).toBe(
      true,
    );
    await pool.close();
  });

  it('starts a new browser after the old one crashed', async () => {
    const first = fakeBrowser();
    const second = fakeBrowser();
    const launch = jest
      .fn()
      .mockResolvedValueOnce(first.browser)
      .mockResolvedValueOnce(second.browser);
    const pool = new PdfBrowserPool(launch, 2, 60_000);

    await pool.render('<p>a</p>');
    first.crash();
    await pool.render('<p>b</p>');

    expect(launch).toHaveBeenCalledTimes(2);
    expect(second.raw.newContext).toHaveBeenCalledTimes(1);
    await pool.close();
  });

  it('tries the launch again after a failed one', async () => {
    const fake = fakeBrowser();
    const launch = jest
      .fn()
      .mockRejectedValueOnce(new Error('no chromium'))
      .mockResolvedValueOnce(fake.browser);
    const pool = new PdfBrowserPool(launch, 2, 60_000);

    await expect(pool.render('<p>a</p>')).rejects.toThrow('no chromium');
    await expect(pool.render('<p>b</p>')).resolves.toEqual(Buffer.from('%PDF'));
    await pool.close();
  });

  it('runs at most maxConcurrent renders at once and queues the rest', async () => {
    const fake = fakeBrowser();
    const pool = new PdfBrowserPool(
      () => Promise.resolve(fake.browser),
      2,
      60_000,
    );
    const open = fake.hold();

    const renders = [1, 2, 3].map((n) => pool.render(`<p>${n}</p>`));
    await tick();
    expect(fake.raw.newContext).toHaveBeenCalledTimes(2);

    open();
    await Promise.all(renders);
    expect(fake.raw.newContext).toHaveBeenCalledTimes(3);
    await pool.close();
  });

  it('closes the context even when a render fails', async () => {
    const fake = fakeBrowser();
    const pool = new PdfBrowserPool(
      () => Promise.resolve(fake.browser),
      2,
      60_000,
    );
    fake.raw.newContext.mockImplementationOnce(() => {
      const context = {
        route: jest.fn().mockResolvedValue(undefined),
        close: jest.fn().mockResolvedValue(undefined),
        newPage: jest.fn().mockRejectedValue(new Error('page crashed')),
      };
      fake.contexts.push(context);
      return Promise.resolve(context);
    });

    await expect(pool.render('<p>a</p>')).rejects.toThrow('page crashed');
    expect(fake.contexts[0].close).toHaveBeenCalled();
    // The slot was released: the next render runs.
    await expect(pool.render('<p>b</p>')).resolves.toBeDefined();
    await pool.close();
  });

  it('closes an idle browser after the idle timeout', async () => {
    jest.useFakeTimers();
    try {
      const fake = fakeBrowser();
      const pool = new PdfBrowserPool(
        () => Promise.resolve(fake.browser),
        2,
        1_000,
      );

      await pool.render('<p>a</p>');
      expect(fake.raw.close).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(1_000);
      expect(fake.raw.close).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
