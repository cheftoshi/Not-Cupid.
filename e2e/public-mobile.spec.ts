import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const routes = ['/', '/login', '/about', '/privacy', '/safety', '/faq', '/dating-experiment'];

test.describe('login recovery without delivering email', () => {
  test.use({ serviceWorkers: 'block' });
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'No live API calls in this test' } }));
  });
  for (const failure of ['network', 'invalid-body', 'timeout']) {
    test(`code delivery ${failure} preserves email and allows manual retry`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      let calls = 0;
      await page.route('**/api/send-otp', async route => {
        calls++;
        if (calls > 1) return route.fulfill({ json: { success: true } });
        if (failure === 'network') return route.abort('internetdisconnected');
        if (failure === 'invalid-body') return route.fulfill({ body: 'null', contentType: 'application/json' });
        await new Promise(resolve => setTimeout(resolve, 13_000));
        await route.fulfill({ json: { success: true } }).catch(() => {});
      });
      await page.goto('/login?next=%2Fdashboard');
      await page.getByLabel('Email', { exact: true }).fill('qa@example.com');
      await page.getByRole('button', { name: /send code/i }).click();
      await expect(page.getByRole('alert').filter({ hasText: /confirm delivery/ })).toBeVisible({ timeout: 16_000 });
      await expect(page.getByLabel('Email', { exact: true })).toHaveValue('qa@example.com');
      expect(calls).toBe(1);
      await page.getByRole('button', { name: /send code/i }).click();
      await expect(page.getByLabel('Code for qa@example.com')).toBeVisible();
      expect(calls).toBe(2);
      expect(errors).toEqual([]);
    });
  }
  test('Friend signup link and verified new-account login preserve the same intent', async ({ page }) => {
    let verified = 0;
    await page.route('**/api/verify-otp', route => {
      verified++;
      return route.fulfill({ json: { redirect: '/quiz', needsQuiz: true } });
    });
    await page.goto('/login?next=%2Ffriends');
    const cta = page.getByRole('link', { name: /new here.*sign up/i });
    await expect(cta).toHaveAttribute('href', '/quiz?next=friends');
    await cta.click();
    await expect(page).toHaveURL(/\/quiz\?next=friends$/);
    expect(verified).toBe(0);
    await page.goto('/login?next=%2Ffriends%2Fquiz');
    await expect(cta).toHaveAttribute('href', '/quiz?next=friends');
    await page.getByLabel('Email', { exact: true }).fill('qa@example.com');
    await page.getByRole('button', { name: /Already have a code/ }).click();
    await page.getByLabel('Code for qa@example.com').fill('123456');
    await page.getByRole('button', { name: /^(sign in|verify)/i }).click();
    await expect(page).toHaveURL(/\/quiz\?next=friends$/);
    expect(verified).toBe(1);
  });
  test('a logged-out digest plan carries through login, new-account signup, and interrupted retake', async ({ page }) => {
    const id = '00000000-0000-4000-8000-000000000901';
    const plan = '/friends?view=scene&plan=' + id + '&from=daily-activity-drop';
    const core = '/quiz?next=friends&friendPlan=' + id + '&from=daily-activity-drop';
    await page.route('**/api/profile', route => route.fulfill({ status: 401, json: { error: 'Not signed in' } }));
    await page.route('**/api/verify-otp', route => route.fulfill({ json: { redirect: '/quiz', needsQuiz: true } }));
    await page.goto(plan);
    await expect.poll(() => new URL(page.url()).searchParams.get('next')).toBe(plan);
    const cta = page.getByRole('link', { name: /new here.*sign up/i });
    await expect(cta).toHaveAttribute('href', core);
    await page.getByLabel('Email', { exact: true }).fill('qa@example.com');
    await page.getByRole('button', { name: /Already have a code/ }).click();
    await page.getByLabel('Code for qa@example.com').fill('123456');
    await page.getByRole('button', { name: /^(sign in|verify)/i }).click();
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(core);
    await page.goto(core + '&retake=1');
    await expect.poll(() => new URL(page.url()).searchParams.get('next')).toBe(plan);
    await expect(cta).toHaveAttribute('href', core);
  });
  test('existing-account login requests the exact plan rather than restarting signup', async ({ page }) => {
    const plan = '/friends?view=scene&plan=00000000-0000-4000-8000-000000000901&from=daily-activity-drop';
    await page.route('**/api/verify-otp', route => route.fulfill({ json: { redirect: '/profile', needsQuiz: false, returning: true } }));
    // Record the attempted destination without inventing a production account
    // or pretending to exercise the signed-in server gate in this test.
    let requested = '';
    await page.route(url => url.pathname === '/friends' && url.searchParams.has('plan'), route => {
      const url = new URL(route.request().url());
      requested = url.pathname + url.search;
      return route.fulfill({ contentType: 'text/html', body: '<title>Synthetic Friend plan return</title>' });
    });
    await page.goto('/login?next=' + encodeURIComponent(plan));
    await page.getByLabel('Email', { exact: true }).fill('qa@example.com');
    await page.getByRole('button', { name: /Already have a code/ }).click();
    await page.getByLabel('Code for qa@example.com').fill('123456');
    await page.getByRole('button', { name: /^(sign in|verify)/i }).click();
    await expect.poll(() => requested).toBe(plan + '&welcome=love-refresh-2026-08');
  });
  test('verification recovers without losing the code or destination', async ({ page }) => {
    let calls = 0;
    await page.route('**/api/verify-otp', route => {
      calls++;
      return calls === 1 ? route.abort('internetdisconnected') : route.fulfill({ json: { redirect: '/profile', returning: true } });
    });
    // A public same-origin target avoids authenticating any real user.
    await page.goto('/login?next=%2Fabout');
    await page.getByLabel('Email', { exact: true }).fill('qa@example.com');
    await page.getByRole('button', { name: /Already have a code/ }).click();
    await page.getByLabel('Code for qa@example.com').fill('123456');
    await page.getByRole('button', { name: /^(sign in|verify)/i }).click();
    await expect(page.getByRole('alert').filter({ hasText: /confirm sign-in/ })).toBeVisible();
    await expect(page.getByLabel('Code for qa@example.com')).toHaveValue('123456');
    await page.getByRole('button', { name: /^(sign in|verify)/i }).click();
    await expect(page).toHaveURL(/\/about/);
    expect(calls).toBe(2);
  });
});

test.describe('pre-hydration login has no misleading signup link', () => {
  test.use({ javaScriptEnabled: false, serviceWorkers: 'block' });
  test('Friend login never serves a clickable generic signup destination', async ({ page }) => {
    await page.goto('/login?next=%2Ffriends');
    await expect(page.getByRole('link', { name: /new here.*sign up/i })).toHaveCount(0);
    await expect(page.getByRole('status', { name: '' }).filter({ hasText: 'Loading sign-in' })).toBeVisible();
  });
});

test.describe('quiz profile recovery without real accounts or writes', () => {
  test.use({ serviceWorkers: 'block' });
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'QA blocks all other API calls' } }));
  });
  const user = { id: '00000000-0000-4000-8000-000000000321', name: 'QA', age: 30,
    archetype: 'QA baseline', seeking: 'f', age_min: 25, age_max: 40 };

  for (const mode of ['retake=1', 'line=love']) {
    for (const failure of ['network', 'server', 'invalid-data', 'timeout']) {
      test(`${mode} recovers from ${failure} without a crash or login redirect`, async ({ page }) => {
        // This scenario intentionally spends 12s waiting for the app timeout;
        // leave room for mobile navigation and the subsequent recovery checks.
        if (failure === 'timeout') test.setTimeout(45_000);
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        let recovered = false;
        await page.route('**/api/profile', async route => {
          if (recovered) return route.fulfill({ json: { user } });
          if (failure === 'network') return route.abort('internetdisconnected');
          if (failure === 'server') return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
          if (failure === 'invalid-data') return route.fulfill({ status: 200, json: {} });
          // Hold the response beyond the application's 12-second deadline.
          await new Promise(resolve => setTimeout(resolve, 13_000));
          await route.fulfill({ json: { user } }).catch(() => {});
        });
        await page.goto(`/quiz?${mode}`);
        const loadError = page.getByRole('alert').filter({ hasText: "Couldn't load your profile" });
        await expect(loadError).toBeVisible({ timeout: 16_000 });
        await expect(page).toHaveURL(new RegExp(`/quiz\\?${mode}`));
        expect(errors).toEqual([]);
        recovered = true;
        await page.getByRole('button', { name: 'Retry loading quiz' }).click();
        await expect(loadError).toHaveCount(0);
        await expect(page.getByRole('status').filter({ hasText: 'Loading your quiz' })).toHaveCount(0);
        if (mode === 'line=love') {
          await expect(page.getByRole('heading', { name: /what you’re looking for/i })).toBeVisible();
        } else {
          await expect(page.getByText('1/12', { exact: true })).toBeVisible();
        }
        expect(errors).toEqual([]);
      });
    }

    test(`${mode} preserves its destination when sign-in really expires`, async ({ page }) => {
      await page.route('**/api/profile', route => route.fulfill({ status: 401, json: { error: 'Unauthorized' } }));
      await page.goto(`/quiz?${mode}`);
      await expect(page).toHaveURL(/\/login\?next=/);
      expect(new URL(page.url()).searchParams.get('next')).toBe(`/quiz?${mode}`);
    });
  }

  test('signed-out signup stays available, but profile-check failures are retryable', async ({ page }) => {
    let ready = false;
    await page.route('**/api/profile', route => route.fulfill({ status: ready ? 401 : 503, json: {} }));
    await page.goto('/quiz?next=friends');
    await expect(page.getByRole('alert').filter({ hasText: "Couldn't load your profile" })).toBeVisible();
    ready = true;
    await page.getByRole('button', { name: 'Retry loading quiz' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Choose what you want from NotCupid' })).toBeVisible();
    await expect(page).toHaveURL(/next=friends/);
  });
});

async function horizontalOverflow(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll<HTMLElement>('body *')]
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { tag: element.tagName.toLowerCase(), className: element.className, left: rect.left, right: rect.right, width: rect.width };
      })
      .filter((rect) => rect.left < -1 || rect.right > viewportWidth + 1)
      .sort((a, b) => b.right - a.right)
      .slice(0, 5);
    return { viewportWidth, scrollWidth: document.documentElement.scrollWidth, offenders };
  });
}

for (const route of routes) {
  test(`${route} renders inside a phone viewport`, async ({ page }) => {
    await page.goto(route, { waitUntil: 'load' });
    await expect(page.locator('body')).toBeVisible();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Inter');
    const overflow = await horizontalOverflow(page);
    expect(overflow.scrollWidth, JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.viewportWidth + 1);
    await expect(page.locator('body')).not.toContainText('Application error');
  });
}

test('login remains usable with the software keyboard viewport', async ({ page }) => {
  await page.goto('/login');
  const email = page.locator('input[type="email"]');
  await email.fill('mobile@example.com');
  await email.focus();
  await page.setViewportSize({ width: 390, height: 430 });
  await expect(email).toBeInViewport();
  await expect(page.getByRole('button', { name: /send code/i })).toBeInViewport();
});

test('public footer exposes Law Enforcement with keyboard focus and no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  const law = footer.getByRole('link', { name: 'Law Enforcement', exact: true });
  await expect(law).toBeVisible();
  await expect(law).toHaveAttribute('href', '/law-enforcement');
  await expect(footer.getByRole('link', { name: 'Terms', exact: true })).toHaveAttribute('href', '/terms');
  await expect(footer.getByRole('link', { name: 'Safety', exact: true })).toHaveAttribute('href', '/safety');
  await page.keyboard.press('Tab');
  await law.focus();
  await expect(law).toBeFocused();
  await expect(law).toHaveCSS('outline-style', 'solid');
  const overflow = await horizontalOverflow(page);
  expect(overflow.scrollWidth, JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.viewportWidth + 1);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/law-enforcement$/);
  await expect(page.getByRole('heading', { name: 'Law Enforcement Requests' })).toBeVisible();
});

test('public trust surfaces have no serious automated accessibility violations', async ({ page }) => {
  await page.goto('/privacy');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(results.violations.filter((violation) => ['critical', 'serious'].includes(violation.impact || ''))).toEqual([]);
});

test.describe('OTP validation and navigation diagnostics', () => {
  test.use({ serviceWorkers: 'block' });
  test('brand navigation loads on click without speculative Home requests', async ({ page }) => {
    const errors: string[] = [];
    const homePrefetches: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/' && request.headers()['next-router-prefetch'] === '1') {
        homePrefetches.push(request.url());
      }
    });
    await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'Synthetic fixture only' } }));
    await page.goto('/login', { waitUntil: 'networkidle' });
    const brand = page.getByRole('link', { name: 'notcupid.', exact: true }).first();
    await brand.focus();
    await brand.click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('link', { name: 'Start connecting' })).toBeVisible();
    await page.getByRole('link', { name: 'Log in', exact: true }).click();
    await expect(page).toHaveURL('/login');
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    expect(homePrefetches).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('reserved and rejected email errors remain actionable through repeated navigation', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.name));
    await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'Synthetic fixture only' } }));
    await page.goto('/');
    await page.goto('/hub');
    await expect(page).toHaveURL(/\/login/);
    // Wait for the streamed redirect to finish before interacting with its form.
    await page.waitForLoadState('networkidle');
    for (const [status, code, message] of [
      [400, 'invalid_email', 'Enter a valid email address'],
      [503, 'delivery_unavailable', 'We could not deliver a code'],
    ] as const) {
      let calls = 0;
      await page.route('**/api/send-otp', route => { calls++; return route.fulfill({ status, json: { code, error: 'private provider detail' } }); });
      await page.getByLabel('Email', { exact: true }).fill('qa@example.com');
      await page.getByRole('button', { name: /send code/i }).click();
      await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
      await expect(page.getByLabel('Email', { exact: true })).toHaveValue('qa@example.com');
      expect(calls).toBe(1);
      await page.goto('/');
      await page.goto('/login');
    }
    expect(errors).toEqual([]);
  });
});

test('shared public header keeps login beside the wordmark on narrow phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'No live calls' } }));
  await page.goto('/');
  const header = page.locator('header').first();
  const logo = await header.getByRole('link', { name: 'notcupid.', exact: true }).boundingBox();
  const login = await header.getByRole('link', { name: 'Log in', exact: true }).boundingBox();
  expect(logo).not.toBeNull(); expect(login).not.toBeNull();
  expect(Math.abs((logo!.y + logo!.height / 2) - (login!.y + login!.height / 2))).toBeLessThan(4);
  expect(login!.height).toBeGreaterThanOrEqual(44);
  expect(login!.x + login!.width).toBeLessThanOrEqual(320);
  await page.goto('/quiz');
  await expect(page.locator('header').getByText('Take the quiz')).toHaveCount(0);
  await expect(page.locator('header').getByRole('link')).toHaveCount(0);
});

 test('landing previews are named examples with consistent quiz claims', async ({ page }) => {
  await page.goto('/');
  const preview = page.getByRole('complementary', {name:'Illustrative product previews'});
  await expect(preview).toBeVisible();
  await expect(preview.getByRole('heading')).toHaveCount(0);
  await expect(page.getByText('Free quiz', {exact:true})).toBeVisible();
  await expect(page.getByText(/questions inspired by the six HEXACO/)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: /Meet your people/ })).toBeVisible();
});

test.describe('quiz drafts and export without live accounts', () => {
  test.use({ serviceWorkers: 'block' });

test('core quiz advances, goes back and resumes only matching device drafts', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'No external calls' } }));
  await page.route('**/api/profile', route => route.fulfill({ json: { user: { id: '00000000-0000-4000-8000-000000000321', name: 'QA', email: 'draft@example.test', age: 30, archetype: 'QA baseline' } } }));
  await page.goto('/quiz?retake=1');
  await expect(page.getByText('1/12', {exact:true})).toBeVisible();
  await page.getByRole('button', {name: /Leave it. I'm an adult/}).click();
  await expect(page.getByText('2/12', {exact:true})).toBeVisible();
  await page.getByRole('button', {name:'Back',exact:true}).click();
  await expect(page.getByText('1/12', {exact:true})).toBeVisible();
  await expect(page.locator('[data-core-answer]').first()).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(500); // Restored answers must not trigger the 350ms advance timer.
  await expect(page.getByText('1/12', {exact:true})).toBeVisible();
  await page.getByLabel('Advance after choosing').uncheck();
  await page.getByRole('button', {name: /Leave it. I'm an adult/}).click();
  await expect(page.getByText('1/12', {exact:true})).toBeVisible();
  await page.keyboard.press('b');
  await expect(page.locator('[data-core-answer]').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByText('2/12', {exact:true})).toBeVisible();
  await page.getByRole('button', {name:'Back',exact:true}).click();
  await expect(page.locator('[data-core-answer]').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', {name:'Next',exact:true}).click();
  await page.locator('[data-core-answer]').nth(2).click();
  await page.getByRole('button', {name:'Save core answers for later'}).click();
  await expect(page.getByRole('status').filter({hasText:'Core answers saved'})).toBeVisible();
  await page.reload();
  await page.getByRole('button', {name:'Resume saved answers'}).click();
  await expect(page.locator('[data-core-answer]').nth(2)).toHaveAttribute('aria-pressed','true');
  await page.waitForTimeout(500); // Restored pending selection must not auto-submit.
  await expect(page.getByText('2/12', {exact:true})).toBeVisible();
  await page.route('**/api/profile', route => route.fulfill({ json: { user: { id: '00000000-0000-4000-8000-000000000322', name: 'Other', email: 'other@example.test', age: 30, archetype: 'QA baseline' } } }));
  await page.reload();
  await expect(page.getByText('1/12', {exact:true})).toBeVisible();
  await expect(page.getByRole('button', {name:'Resume saved answers'})).toHaveCount(0);
});

test('type story export is a local PNG with story dimensions', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'No external calls' } }));
  await page.goto('/type/curious-realist');
  await expect(page.getByRole('button', {name:'Save story image'})).toHaveCount(0);
  await expect(page.getByRole('link', {name:'find your type →'})).toBeVisible();
  await page.route('**/api/profile', route => route.fulfill({status:401,json:{error:'Not signed in'}}));
  await page.route('**/api/send-otp', route => route.fulfill({json:{success:true}}));
  await page.route('**/api/verify-otp', route => route.fulfill({json:{success:true,needsQuiz:true}}));
  let submitted: Record<string, unknown> | undefined;
  await page.route('**/api/submit', route => {
    submitted = route.request().postDataJSON();
    return route.fulfill({json:{userId:'00000000-0000-4000-8000-000000000321',sessionCreated:true}});
  });
  await page.goto('/quiz');
  await page.getByRole('radio', {name:/I want more people around me/}).click();
  await page.getByRole('button', {name:'Continue with Friend Line'}).click();
  // Quiz first: answers and the type come before any account details.
  await page.getByRole('button', {name:'Start',exact:true}).click();
  await page.locator('[data-core-answer]').first().click();
  await expect(page.getByText('2/12', {exact:true})).toBeVisible();
  await page.getByRole('button', {name:'Back',exact:true}).click();
  for (let i=0;i<12;i++) await page.getByRole('button', {name:'Skip this one',exact:true}).click();
  // Friend Line-only signups get the 3 non-dating Day to day questions.
  await expect(page.getByText('3 quick ones.')).toBeVisible();
  await page.getByRole('button', {name:'Start',exact:true}).click();
  await expect(page.getByText('1/3', {exact:true})).toBeVisible();
  // Distinct answers (A, B, C) so the saved keys can be checked below.
  for (const [i, key] of ['A', 'B', 'C'].entries()) {
    await expect(page.getByText(/dating someone|looking for\?|into someone/)).toHaveCount(0);
    await page.getByRole('button', {name: new RegExp(`^${key} `)}).click();
    await page.getByRole('button', {name: i === 2 ? 'Finish' : 'Next', exact:true}).click();
  }
  await page.getByRole('button', {name:'Let’s go',exact:true}).click();
  for (let i=0;i<8;i++) await page.getByRole('button', {name:'No preference',exact:true}).click();
  await expect(page.getByRole('heading', {name:/The Honest Eccentric/})).toBeVisible();
  expect(submitted).toBeUndefined();
  await page.getByRole('button', {name:'Save my type',exact:true}).click();
  await page.getByLabel('First name', {exact:true}).fill('QA');
  await page.getByLabel('Age', {exact:true}).fill('30');
  await page.getByLabel('How do you describe yourself?').selectOption('nb');
  await page.getByLabel('ZIP code').fill('02116');
  await page.getByLabel('Email', {exact:true}).fill('story@example.test');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', {name:'Verify my email'}).click();
  for (let i=1;i<=6;i++) await page.getByLabel(`Verification code digit ${i}`).fill('1');
  await page.getByRole('button', {name:'Confirm code'}).click();
  await expect(page.getByRole('button', {name:'Save story image'})).toBeVisible();
  expect(submitted).toMatchObject({archetype:'The Honest Eccentric',score_honesty:4,score_emotionality:4,score_extraversion:4,score_agreeableness:4,score_conscientiousness:4,score_openness:4});
  // Friend path: chronotype A=1, social B=3, risk C=2; dating keys never saved.
  expect(submitted?.vibes).toMatchObject({chronotype:1,social:3,risk:2});
  for (const key of ['date_freq','future','comm']) expect(submitted?.vibes).not.toHaveProperty(key);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', {name:'Save story image'}).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('notcupid-honest-eccentric.png');
  const path = await download.path();
  const {readFile} = await import('node:fs/promises');
  const bytes = await readFile(path!);
  expect(bytes.subarray(1,4).toString()).toBe('PNG');
  expect(bytes.readUInt32BE(16)).toBe(1080);
  expect(bytes.readUInt32BE(20)).toBe(1920);
});

});

test.describe('quiz path changes preserve completed answers and exact plan intent without live writes', () => {
  test.use({ serviceWorkers: 'block' });
  test.setTimeout(60_000);
  const paths = {
    Friend: { radio: /I want more people around me/, next: 'Continue with Friend Line' },
    Love: { radio: /I want to date/, next: 'Continue with Love Line' },
    Both: { radio: /I am open to both/, next: 'Continue with both' },
  } as const;
  type Path = keyof typeof paths;
  const shared = ['chronotype', 'social', 'risk'] as const;
  const dating = ['date_freq', 'future', 'comm'] as const;
  const prompts = {
    chronotype: { text: 'When are you actually the best version of yourself?', option: 'A', score: 1 },
    date_freq: { text: "You're dating someone you like. How often do you want to see them?", option: 'B', score: 3 },
    future: { text: 'Big-picture, what are you looking for?', option: 'C', score: 2 },
    comm: { text: "You're into someone. Your text frequency:", option: 'D', score: 1 },
    social: { text: 'Ideal Saturday night, honestly:', option: 'B', score: 3 },
    risk: { text: "Someone says 'let's just go.' No plan. You:", option: 'C', score: 2 },
  } as const;
  type Vibe = keyof typeof prompts;
  const order = (path: Path): readonly Vibe[] => path === 'Friend'
    ? shared : ['chronotype', ...dating, 'social', 'risk'];
  const plan = '00000000-0000-4000-8000-000000000901';
  const corePlan = '/quiz?next=friends&friendPlan=' + plan + '&from=daily-activity-drop';
  const setupPlan = '/friends/quiz?friendPlan=' + plan + '&from=daily-activity-drop';

  test.beforeEach(async ({ page, baseURL }) => {
    const sameOrigin = new URL(baseURL!).origin;
    // All external requests, potentially mutating methods and APIs are blocked.
    // Only the synthetic endpoints installed within these cases are allowed.
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== sameOrigin) return route.abort();
      if (url.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(request.method())) {
        return route.fulfill({ status: 503, json: { error: 'QA blocked all other API calls' } });
      }
      return route.continue();
    });
    await page.route('**/api/profile', route => route.fulfill({ status: 401, json: { error: 'Not signed in' } }));
    await page.route('**/api/send-otp', route => route.fulfill({ json: { success: true } }));
    await page.route('**/api/verify-otp', route => route.fulfill({ json: { success: true, needsQuiz: true } }));
  });

  async function pickPath(page: import('@playwright/test').Page, path: Path) {
    await page.getByRole('radio', { name: paths[path].radio }).click();
    await page.getByRole('button', { name: paths[path].next, exact: true }).click();
  }
  async function personality(page: import('@playwright/test').Page) {
    await page.locator('[data-core-answer]').first().click();
    await expect(page.getByText('2/12', { exact: true })).toBeVisible();
    for (let i = 1; i < 12; i++) await page.getByRole('button', { name: 'Skip this one', exact: true }).click();
  }
  async function answerVibes(page: import('@playwright/test').Page, keys: readonly Vibe[], skips: readonly Vibe[] = []) {
    await expect(page.getByText(keys.length + ' quick ones.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    for (const [index, key] of keys.entries()) {
      await expect(page.getByText(prompts[key].text, { exact: true })).toBeVisible();
      await expect(page.getByText(`${index + 1}/${keys.length}`, { exact: true })).toBeVisible();
      if (skips.includes(key)) {
        await page.getByRole('button', { name: 'Skip this one', exact: true }).click();
      } else {
        await page.getByRole('button', { name: new RegExp('^' + prompts[key].option + ' ') }).click();
        await page.getByRole('button', { name: index === keys.length - 1 ? 'Finish' : 'Next', exact: true }).click();
      }
    }
  }
  async function rapid(page: import('@playwright/test').Page) {
    await page.getByRole('button', { name: 'Let’s go', exact: true }).click();
    await page.getByRole('button', { name: /^A Instant replier/ }).click();
    for (let i = 1; i < 8; i++) await page.getByRole('button', { name: 'No preference', exact: true }).click();
  }
  async function firstPass(page: import('@playwright/test').Page, path: Path, skips: readonly Vibe[] = []) {
    await page.goto(corePlan);
    await pickPath(page, path);
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await personality(page);
    await answerVibes(page, order(path), skips);
    await rapid(page);
    await page.getByRole('button', { name: 'Save my type', exact: true }).click();
    await page.getByLabel('First name', { exact: true }).fill('Synthetic QA');
    await page.getByLabel('Age', { exact: true }).fill('30');
    await page.getByLabel('How do you describe yourself?').selectOption('nb');
    await page.getByLabel('ZIP code').fill('02116');
    await page.getByLabel('Email', { exact: true }).fill('path-switch@example.test');
    if (path !== 'Friend') await lovePreferences(page);
  }
  async function lovePreferences(page: import('@playwright/test').Page) {
    await page.getByLabel('Who should Love Line show you?').selectOption('f');
    await page.getByLabel('Minimum match age').fill('25');
    await page.getByLabel('Maximum match age').fill('45');
  }
  async function changePath(page: import('@playwright/test').Page, path: Path, missing: readonly Vibe[] = [], skips: readonly Vibe[] = []) {
    await page.getByRole('button', { name: 'Change my path' }).click();
    await pickPath(page, path);
    if (missing.length) await answerVibes(page, missing, skips);
    // No repeat of personality, shared vibes, rapid fire or reveal.
    await expect(page.getByLabel('First name', { exact: true })).toHaveValue('Synthetic QA');
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('path-switch@example.test');
    await expect(page.getByLabel('Who should Love Line show you?')).toHaveCount(path === 'Friend' ? 0 : 1);
  }
  async function save(page: import('@playwright/test').Page, finalPath: Path, skips: readonly Vibe[] = []) {
    let submitted: Record<string, unknown> | undefined;
    await page.route('**/api/submit', route => {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { userId: '00000000-0000-4000-8000-000000000321', sessionCreated: true } });
    });
    if (finalPath !== 'Friend') await lovePreferences(page);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Verify my email' }).click();
    for (let i = 1; i <= 6; i++) await page.getByLabel(`Verification code digit ${i}`).fill('1');
    await page.getByRole('button', { name: 'Confirm code' }).click();
    await expect(page.getByRole('button', { name: 'Save story image' })).toBeVisible();
    expect(submitted).toMatchObject({
      score_honesty: 6, score_emotionality: 4, score_extraversion: 4,
      score_agreeableness: 4, score_conscientiousness: 4, score_openness: 4,
      ...(finalPath === 'Friend'
        ? { seeking: 'b', age_min: 18, age_max: 99 }
        : { seeking: 'f', age_min: 25, age_max: 45 }),
    });
    const expected = Object.fromEntries(order(finalPath).filter(key => !skips.includes(key)).map(key => [key, prompts[key].score]));
    expect(submitted?.vibes).toEqual({ ...expected, rapid: { texter: 0 } });
    if (finalPath === 'Friend') {
      for (const heading of ['how often', 'looking for', 'texting']) {
        await expect(page.getByText(heading, { exact: true })).toHaveCount(0);
      }
    }
  }

  // Includes all six directions and all three same-line changes.
  for (const from of Object.keys(paths) as Path[]) {
    for (const to of Object.keys(paths) as Path[]) {
      test(`${from} → ${to} asks only missing vibes and saves the final path`, async ({ page }) => {
        await firstPass(page, from);
        await changePath(page, to, from === 'Friend' && to !== 'Friend' ? dating : []);
        await save(page, to);
        if (to === 'Friend') {
          await page.route(url => url.pathname === '/friends/quiz', route => route.fulfill({ contentType: 'text/html', body: '<title>QA setup</title>' }));
          await page.getByRole('button', { name: 'Continue to Friend setup' }).click();
          await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(setupPlan);
        } else if (to === 'Both') {
          await page.route(url => url.pathname === '/quiz' && url.searchParams.get('line') === 'love', route => route.fulfill({ contentType: 'text/html', body: '<title>QA Love setup</title>' }));
          await page.getByRole('button', { name: 'Continue to Love setup' }).click();
          await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(corePlan + '&line=love');
        } else {
          // Explicit Love-only intent does not force Friend setup; it leaves
          // the exact linked plan available via the existing alternate route.
          await expect(page.getByRole('link', { name: 'Return to your Friend plan instead' })).toHaveAttribute('href', setupPlan);
          await page.route(url => url.pathname === '/quiz' && url.searchParams.get('line') === 'love', route => route.fulfill({ contentType: 'text/html', body: '<title>QA Love-only setup</title>' }));
          await page.getByRole('button', { name: 'Continue to Love setup' }).click();
          await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe('/quiz?line=love');
        }
      });
    }
  }

  test('explicit shared and dating skips count as complete across repeated switches', async ({ page }) => {
    await firstPass(page, 'Friend', ['social']);
    await changePath(page, 'Both', dating, ['future']);
    await changePath(page, 'Friend');
    await changePath(page, 'Love');
    await changePath(page, 'Both');
    await save(page, 'Both', ['social', 'future']);
  });

  test('restarting the local result retake clears completed vibe and rapid state', async ({ page }) => {
    await firstPass(page, 'Love');
    await changePath(page, 'Friend');
    await save(page, 'Friend');
    await page.getByRole('button', { name: 'Retake the quiz' }).click();
    await pickPath(page, 'Friend');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await personality(page);
    await answerVibes(page, shared, shared);
    await rapid(page);
    await page.getByRole('button', { name: 'Save my type' }).click();
    // Old completion indexes must not suppress the newly requested dating prompts.
    await changePath(page, 'Both', dating, dating);
  });

  test('signed-in exact-plan retake updates the core without creating an account', async ({ page }) => {
    let updated: Record<string, unknown> | undefined;
    let newAccount = false;
    await page.route('**/api/profile', route => route.fulfill({ json: { user: {
      id: '00000000-0000-4000-8000-000000000321', name: 'Synthetic QA',
      email: 'path-switch@example.test', age: 30, gender: 'nb', zip: '02116',
      archetype: 'QA baseline', seeking: 'f', age_min: 25, age_max: 45,
    } } }));
    await page.route('**/api/quiz/update', route => {
      updated = route.request().postDataJSON();
      return route.fulfill({ json: { success: true } });
    });
    await page.route('**/api/submit', route => {
      newAccount = true;
      return route.fulfill({ status: 503, json: { error: 'Unexpected signup blocked' } });
    });
    await page.route(url => url.pathname === '/friends/quiz', route => route.fulfill({ contentType: 'text/html', body: '<title>QA retake return</title>' }));
    await page.goto(corePlan + '&retake=1');
    await personality(page);
    await answerVibes(page, shared);
    await rapid(page);
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(setupPlan);
    expect(newAccount).toBe(false);
    expect(updated?.vibes).toEqual({ chronotype: 1, social: 3, risk: 2, rapid: { texter: 0 } });
  });
});
