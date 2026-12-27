// Failure-only diagnostics for the synthetic browser test contexts.
export async function diagnoseBrowser(browser) {
  try {
    const pages = browser.contexts().flatMap(context => context.pages()).slice(-4);
    for (const page of pages) {
      try {
        const url = new URL(page.url());
        if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') continue;
        const body = await page.locator('body').innerText({timeout: 1000}).catch(() => '[body unavailable]');
        console.error('[browser] ' + url.origin + url.pathname + url.hash.split('?')[0] + '\n' + body.slice(0, 1000));
      } catch { /* Diagnostics must never replace the original assertion. */ }
    }
  } catch { /* Browser may already have closed. */ }
}
