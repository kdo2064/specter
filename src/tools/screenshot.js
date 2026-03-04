// Specter AI - Screenshot Tool (Playwright + scrot fallback)
import { exec } from 'child_process';
import { promisify } from 'util';
import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

const execAsync = promisify(exec);

const SCREENSHOT_DIR = join(homedir(), '.specter', 'screenshots');

function ensureScreenshotDir() {
  if (!existsSync(SCREENSHOT_DIR)) {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }
}

function timestampedName(prefix = 'screen') {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  return join(SCREENSHOT_DIR, `${prefix}_${ts}.png`);
}

// Playwright web screenshot
export async function screenshotUrl(url, opts = {}) {
  ensureScreenshotDir();
  const outPath = opts.outputPath || timestampedName('web');

  try {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
    });
    const page = await context.newPage();

    await page.goto(url, {
      waitUntil: opts.waitUntil || 'networkidle',
      timeout: opts.timeout || 15000,
    });

    // Optional: wait for selector
    if (opts.waitForSelector) {
      await page.waitForSelector(opts.waitForSelector, { timeout: 5000 }).catch(() => {});
    }

    await page.screenshot({
      path: outPath,
      fullPage: opts.fullPage !== false,
    });

    await browser.close();
    return { success: true, path: outPath, url };
  } catch (err) {
    return { success: false, error: err.message, url };
  }
}

// Screenshot multiple URLs (e.g. after directory scan)
export async function screenshotBulk(urls, opts = {}) {
  const results = [];
  const concurrency = opts.concurrency || 3;

  // Process in batches
  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    const batchResults = await Promise.allSettled(batch.map((url) => screenshotUrl(url, opts)));
    for (const r of batchResults) {
      results.push(r.status === 'fulfilled' ? r.value : { success: false, error: r.reason?.message });
    }
  }
  return results;
}

// Desktop screenshot via scrot (Linux X11)
export async function screenshotDesktop(opts = {}) {
  ensureScreenshotDir();
  const outPath = opts.outputPath || timestampedName('desktop');

  // Try scrot first
  try {
    await execAsync(`scrot "${outPath}"`, { timeout: 5000 });
    return { success: true, path: outPath };
  } catch {
    // Fallback: use import (ImageMagick)
    try {
      await execAsync(`import -window root "${outPath}"`, { timeout: 5000 });
      return { success: true, path: outPath };
    } catch (err2) {
      return { success: false, error: err2.message };
    }
  }
}

// Screenshot terminal output by capturing text as image using ansiToImage (simple fallback: save text)
export async function screenshotTerminalOutput(content, label = 'terminal') {
  ensureScreenshotDir();
  const outPath = timestampedName(label).replace('.png', '.txt');
  const { writeFileSync } = await import('fs');
  writeFileSync(outPath, content, 'utf-8');
  return { success: true, path: outPath, type: 'text' };
}

export const SCREENSHOT_DIR_PATH = SCREENSHOT_DIR;
