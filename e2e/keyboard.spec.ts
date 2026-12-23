import { test, expect } from './fixtures';

/**
 * Keyboard paths that were written by reading code and never once exercised.
 * Focus behaviour in particular cannot be verified by reading — it only fails
 * in a real browser, under a real tab order.
 */

test.describe('skip link', () => {
  test('is the first thing Tab reaches, and is visible once focused', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();

    await page.keyboard.press('Tab');

    const focused = page.locator(':focus');
    await expect(focused).toHaveAttribute('href', '#main');
    // It is positioned off-screen until focused; if it stays hidden, a
    // keyboard user never learns it exists.
    await expect(focused).toBeInViewport();
  });

  test('actually moves focus into the content', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();

    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');

    // main carries tabIndex={-1} precisely so it can receive focus here.
    await expect(page.locator('main')).toBeFocused();
  });

  test('is localised on the Romanian tree', async ({ page }) => {
    await page.goto('/ro');
    await expect(page.locator('main')).toBeVisible();

    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toHaveText(/Sari la conținut/i);
  });
});

test.describe('focus is always visible', () => {
  test('every stop in the first dozen shows an indicator', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();

    const invisible: string[] = [];

    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');

      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        return {
          tag: el.tagName.toLowerCase(),
          label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40),
          outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0,
          shadow: s.boxShadow !== 'none',
          border: s.borderStyle !== 'none' && parseFloat(s.borderWidth) > 0,
        };
      });

      if (!info) break;
      if (!info.outline && !info.shadow && !info.border) {
        invisible.push(`${info.tag} "${info.label}"`);
      }
    }

    expect(invisible, `no focus indicator on: ${invisible.join(', ')}`).toEqual([]);
  });
});

test.describe('search overlay', () => {
  const openSearch = async (page: import('@playwright/test').Page) => {
    const trigger = page.getByRole('button', { name: /^(Search the Archive|Caută în Arhivă)$/ }).first();
    await trigger.click();
    return trigger;
  };

  test('opens, and reports its state to assistive tech', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();

    const trigger = page.getByRole('button', { name: /^(Search the Archive|Caută în Arhivă)$/ }).first();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  test('mounts its live region before there is anything to announce', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();
    await openSearch(page);

    // The region must already be in the DOM while it is still empty. A live
    // region inserted together with its text is frequently never announced —
    // screen readers report mutations inside regions they are already
    // watching. This test is why the container is no longer gated behind the
    // query being non-empty.
    const live = page.locator('[role="status"][aria-live="polite"]');
    await expect(live).toHaveCount(1);
    await expect(live).toBeEmpty();
  });

  test('announces results into that region once a query is typed', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();
    await openSearch(page);

    const live = page.locator('[role="status"][aria-live="polite"]');
    await page.getByRole('combobox', { name: /Search the Archive|Caută în Arhivă/ }).fill('a');

    // One character is below SEARCH_MIN_LENGTH, so the region should carry the
    // "keep typing" hint rather than silently staying blank.
    await expect(live).not.toBeEmpty();
    await expect(live).toContainText(/at least|cel puțin/i);
  });

  test('closes on Escape', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();

    const trigger = await openSearch(page);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');

    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('landmarks', () => {
  test('there is exactly one main landmark and it is the skip target', async ({ page }) => {
    await page.goto('/');
    const main = page.locator('main');
    await expect(main).toHaveCount(1);
    await expect(main).toHaveAttribute('id', 'main');
  });
});

test.describe('the keyboard keeps its place', () => {
  const VISUAL_ESSAY = '/article/art_car_1772204282927';
  const press = async (page: import('@playwright/test').Page, times: number) => {
    for (let i = 0; i < times; i++) await page.keyboard.press('Enter');
  };

  test('on a button that has reached its end', async ({ page }) => {
    await page.goto(VISUAL_ESSAY);
    const next = page.getByRole('button', { name: 'Next frame' });
    await next.focus();
    const frames = await page.locator('.rs-print-frames > li').count();
    expect(frames).toBeGreaterThan(1);
    await press(page, frames);
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect(next).toBeFocused();
    await expect(page.getByRole('button', { name: 'Previous frame' })).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('on a button that is busy, and does not send twice', async ({ page }) => {
    let sent = 0;
    await page.route('**/functions/v1/newsletter-subscribe', async (route) => {
      sent += 1;
      await new Promise((r) => setTimeout(r, 300));
      await route.fulfill({ status: 429, json: { error: 'too many' } });
    });
    await page.goto('/');
    await page.getByLabel('Your email address').fill('reader@example.com');
    const button = page.getByRole('button', { name: 'Send me the letters' });
    await button.focus();
    await press(page, 3);
    await expect(page.locator('#nl-problem')).toBeVisible();
    await expect(button).toBeFocused();
    expect(sent).toBe(1);
  });

  test('going back up the page', async ({ page }) => {
    await page.goto('/support');
    const up = page.getByRole('button', { name: 'Scroll to top' });
    // Again until it holds: while the page is still being built it is too short to scroll.
    await expect(async () => {
      await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' }));
      await expect(up).toBeVisible({ timeout: 500 });
    }).toPass();
    await up.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('main')).toBeFocused();
  });
});
