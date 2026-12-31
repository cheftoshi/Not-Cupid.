import { test, expect, type Locator } from '@playwright/test';

const session = process.env.E2E_TEST_SESSION;
if (process.env.E2E_REQUIRE_AUTH === '1' && !session) {
  throw new Error('Authenticated release checks require E2E_TEST_SESSION for a seeded non-production test account.');
}

// Measure actual computed colors on real controls, including a transparent header button.
async function checkActionContrast(control: Locator, minimum = 4.5) {
  await expect(control).toBeVisible();
  const measured = await control.evaluate(el => {
    const asRgb = (value: string) => value.match(/[\d.]+/g)?.map(Number) || [];
    const resolveBackground = (node: Element | null): number[] => {
      while (node) {
        const rgb = asRgb(getComputedStyle(node).backgroundColor);
        if (rgb.length === 3 || rgb[3] === 1) return rgb.slice(0, 3);
        node = node.parentElement;
      }
      throw new Error('No opaque background found for action');
    };
    const luminance = (rgb: number[]) => rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const css = getComputedStyle(el), fill = resolveBackground(el), fg = asRgb(css.color);
    const ratio = (a: number[], b: number[]) => {
      const l = luminance(a), r = luminance(b);
      return (Math.max(l, r) + .05) / (Math.min(l, r) + .05);
    };
    return { fill, fg, ratio: ratio(fill, fg), outline: css.outlineStyle,
      outlineRatio: ratio(asRgb(css.outlineColor), resolveBackground(el.parentElement)),
      opacity: Number(css.opacity), text: el.textContent?.trim() };
  });
  expect(measured.text).toBeTruthy();
  expect(measured.opacity, 'action remains visible').toBe(1);
  expect(measured.ratio, JSON.stringify(measured)).toBeGreaterThanOrEqual(minimum);
  return measured;
}

test.describe('authenticated test-realm mobile path', () => {
  test('outside event becomes an explicit member invitation with its existing plan chat', async ({ page }) => {
    const event = { id: 'live:tm:qa-event', title: 'QA live music', venue: 'QA public theater', startsAt: new Date(Date.now() + 86400000).toISOString(),
      url: 'https://www.ticketmaster.com/event/qa', category: 'music', price: null };
    const id = '00000000-0000-4000-8000-000000000901';
    let posted: any = null;
    await page.route('**/api/friend/events', route => route.fulfill({ json: { status: 'ready', events: [event], metro: 'boston' } }));
    await page.route('**/api/friend/activities?*', route => route.fulfill({ json: {
      activities: posted ? [{ id, title: posted.title, body: posted.body, externalEventId: event.id, externalEventUrl: event.url,
        kind: 'event', category: 'hang', area: 'Back Bay', authorName: 'QA Host', authorId: 'qa', isMine: true, eligible: true,
        happens_at: event.startsAt, expires_at: new Date(Date.now() + 2 * 86400000).toISOString(), created_at: new Date().toISOString(),
        capacity: 4, myResponse: 'yes', responses: { yes: 1, maybe: 0, no: 0 } }] : [], areas: ['Back Bay'], origin: 'Back Bay',
    } }));
    await page.route('**/api/date-plans?*', route => route.fulfill({ json: { activities: [], outcomes: [], preferences: [] } }));
    await page.route('**/api/friend/activities', route => { posted = route.request().postDataJSON(); return route.fulfill({ json: { ok: true, id } }); });
    await page.route(`**/api/friend/activities/${id}/comments`, route => route.fulfill({ json: { comments: [] } }));
    await page.goto('/hub');
    await page.getByRole('button', { name: 'Find something to do', exact: true }).click();
    await expect(page.getByRole('heading', { name: event.title })).toBeVisible();
    await expect(page.getByText('Check admission details', { exact: true })).toBeVisible();
    expect(posted).toBeNull();
    await page.getByRole('button', { name: 'Find people to go with', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Create an invitation' })).toContainText('not a ticket or reservation');
    await page.getByRole('form', { name: 'Create an invitation' }).getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByLabel('Your invitation', { exact: true })).toHaveValue(/QA live music/);
    await page.getByRole('form', { name: 'Create an invitation' }).getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('form', { name: 'Create an invitation' }).getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Create invitation', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Your invitation is published.' })).toBeVisible();
    expect(posted.external_event_id).toBe(event.id); expect(posted.happens_at).toBe(event.startsAt);
    const dialog = page.getByRole('dialog', { name: 'Your conversations' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Message the plan')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
  // Keep all mocked mutations in Playwright; a service worker can bypass routes.
  // Installed-PWA service-worker behavior needs a separate real-device check.
  test.use({ serviceWorkers: 'block' });
  test.skip(!session, 'Set E2E_TEST_SESSION to a non-production seeded test-realm session.');

  test.beforeEach(async ({ context, baseURL, page }) => {
    await context.addCookies([{
      name: 'nc_session', value: session || '', url: baseURL || 'http://127.0.0.1:3000',
      httpOnly: true, sameSite: 'Lax', secure: (baseURL || '').startsWith('https://'),
    }]);
    // Real component rendering, no outbound AI/messages/posts during QA.
    // Individual recovery tests replace selected routes with in-memory fakes.
    await page.route('**/api/**', route => route.request().method() === 'GET'
      ? route.continue()
      : route.fulfill({ status: 503, json: { error: 'QA blocks outbound mutations' } }));
  });

  // This catches shared fill/foreground token collisions in the actual signed-in app,
  // not simply equal CSS strings. All publication attempts are intercepted with a mock.
  for (const width of [390, 515, 1280]) for (const theme of ['light', 'dark']) {
    test(`signed-in primary actions are readable at ${width}px (${theme})`, async ({ page }, testInfo) => {
      test.setTimeout(60_000);
      const event = { id: 'live:tm:qa-event', title: 'QA live music', venue: 'QA public theater',
        startsAt: new Date(Date.now() + 86400000).toISOString(),
        url: 'https://www.ticketmaster.com/event/qa', category: 'music', price: null };
      const common = { kind: 'event', category: 'hang', area: 'Back Bay', authorName: 'QA Host',
        authorId: 'qa', eligible: true, happens_at: event.startsAt, expires_at: '2099-01-01T00:00:00Z',
        created_at: new Date().toISOString(), capacity: 4 };
      const joined = { ...common, id: '00000000-0000-4000-8000-000000000901', title: 'QA joined plan',
        isMine: true, myResponse: 'yes', responses: { yes: 2, maybe: 0, no: 0 } };
      const available = { ...common, id: '00000000-0000-4000-8000-000000000902', title: 'QA joinable plan',
        isMine: false, myResponse: null, responses: { yes: 1, maybe: 0, no: 0 } };
      await page.setViewportSize({ width, height: 860 });
      await page.addInitScript(t => localStorage.setItem('nc-theme', t), theme);
      await page.route('**/api/friend/activities?*', route => route.fulfill({ json: {
        activities: route.request().url().includes('scope=conversations') ? [joined] : [joined, available],
        areas: ['Back Bay'], origin: 'Back Bay',
      } }));
      await page.route('**/api/date-plans?*', route => route.fulfill({ json: { activities: [], outcomes: [], preferences: [] } }));
      await page.route('**/api/friend/events', route => route.fulfill({ json: { status: 'ready', events: [event], metro: 'boston' } }));
      let releasePublish!: () => void;
      const pausePublish = new Promise<void>(resolve => { releasePublish = resolve; });
      await page.route('**/api/friend/activities', async route => {
        await pausePublish;
        return route.fulfill({ status: 503, json: { error: 'QA publication intentionally blocked' } });
      });
      await page.goto('/hub');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const invite = page.getByRole('button', { name: '＋ Invite someone', exact: true });
      await expect(invite).toHaveAccessibleName('＋ Invite someone');
      await checkActionContrast(invite);
      await page.keyboard.press('Tab');
      await invite.focus();
      const inviteFocus = await checkActionContrast(invite);
      expect(inviteFocus.outline).toBe('solid');
      expect(inviteFocus.outlineRatio).toBeGreaterThanOrEqual(3);
      await checkActionContrast(page.getByRole('button', { name: 'Open conversation', exact: true }));
      const open = page.locator('#home-plan-' + joined.id).getByRole('button', { name: /Open chat/ });
      await checkActionContrast(open);
      const join = page.locator('#home-plan-' + available.id).getByRole('button', { name: 'Join plan', exact: true });
      await checkActionContrast(join);
      await page.getByRole('button', { name: 'Find something to do', exact: true }).click();
      await checkActionContrast(page.locator('[data-discovery-heading] span'));
      const heroLink = page.getByRole('link', { name: /See member plans/ });
      await page.keyboard.press('Tab');
      await heroLink.focus();
      const heroFocus = await checkActionContrast(heroLink);
      expect(heroFocus.outline).toBe('solid');
      expect(heroFocus.outlineRatio).toBeGreaterThanOrEqual(3);
      const eventAction = page.getByRole('button', { name: 'Find people to go with', exact: true });
      await expect(eventAction).toHaveAccessibleName('Find people to go with');
      await checkActionContrast(eventAction);
      await eventAction.hover();
      await checkActionContrast(eventAction);
      await page.mouse.move(0, 0);
      await page.keyboard.press('Tab');
      await eventAction.focus();
      const focused = await checkActionContrast(eventAction);
      expect(focused.outline).toBe('solid');
      expect(focused.outlineRatio).toBeGreaterThanOrEqual(3);
      // capture only synthetic member/plan data for visual review
      await eventAction.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath('event-action.png') });

      await eventAction.click();
      const form = page.getByRole('form', { name: 'Create an invitation' });
      for (let i = 0; i < 3; i++) {
        const next = form.getByRole('button', { name: 'Continue', exact: true });
        await checkActionContrast(next);
        await next.click();
      }
      const create = form.getByRole('button', { name: 'Create invitation', exact: true });
      await expect(create).toHaveAccessibleName('Create invitation');
      await checkActionContrast(create);
      await create.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath('review-action.png') });
      try {
        await create.click();
        const publishing = form.getByRole('button', { name: 'Publishing…', exact: true });
        await expect(publishing).toBeDisabled();
        await checkActionContrast(publishing);
      } finally { releasePublish(); }
      await expect(form.getByRole('alert')).toContainText('QA publication intentionally blocked');
      await page.goto('/friends/profile');
      await checkActionContrast(page.getByRole('button', { name: 'Save my card', exact: true }));
    });
  }

  for (const route of ['/hub', '/dashboard', '/profile', '/friends']) {
    test(`${route} is viewport-safe for a seeded test account`, async ({ page }) => {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page).not.toHaveURL(/\/login/);
      await expect(page.locator('body')).toBeVisible();
      // A page without its stylesheet can accidentally pass a width check.
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Inter');
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await page.evaluate(() => document.documentElement.style.fontSize = '200%');
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await page.evaluate(() => document.documentElement.style.fontSize = '');
      await page.setViewportSize({ width: 740, height: 360 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    });
  }

  test('Home read APIs work against the migrated database in the isolated test realm', async ({ page }) => {
    for(const path of ['/api/friend/activities?surface=home','/api/friend/activities?surface=home&scope=conversations','/api/date-plans?surface=home']) {
      const response=await page.request.get(path);
      expect(response.status(),path).toBe(200);
      expect(Array.isArray((await response.json()).activities)).toBe(true);
    }
  });

  test('Home creates a free blind date with a participant-only public venue', async ({ page }) => {
    let posted: any;
    await page.route('**/api/friend/activities?*', route => route.fulfill({ json: {activities:[],areas:['Back Bay','Cambridge'],origin:'Back Bay'} }));
    await page.route('**/api/date-plans*', route => {
      if(route.request().method()==='POST') {posted=route.request().postDataJSON();return route.fulfill({json:{ok:true,id:posted.client_id}});}
      return route.fulfill({json:{activities:posted ? [{...posted,id:posted.client_id,kind:'event',connectionKind:'date',state:'open',isMine:true,canChat:false,authorName:'You',responses:{yes:0,maybe:0,no:0},requests:[],created_at:new Date().toISOString()}] : []}});
    });
    await page.goto('/hub');
    await page.getByRole('button',{name:'＋ Invite someone',exact:true}).click();
    const form=page.getByRole('form',{name:'Create an invitation'});
    await form.getByLabel('What kind of connection?').selectOption('date');
    await form.getByLabel('Date style').selectOption('blind');
    await form.getByLabel('Women',{exact:true}).check();
    await form.getByRole('button',{name:'Continue',exact:true}).click();
    await form.getByLabel('Your invitation').fill('A coffee and a walk?');
    await form.getByRole('button',{name:'Continue',exact:true}).click();
    await form.getByRole('button',{name:'Add a public place'}).click();
    await form.getByLabel('Public meeting place',{exact:true}).fill('QA café');
    await form.getByLabel('This is a public place, not a home address.').check();
    await form.getByRole('button',{name:'Continue',exact:true}).click();
    await expect(form.getByRole('region', {name:'Review your invitation'})).toContainText('Only your accepted date');
    await form.getByRole('button',{name:'Create invitation',exact:true}).click();
    await expect(page.getByRole('status').filter({hasText:'Your invitation is published.'})).toBeVisible();
    expect(posted).toMatchObject({capacity:2,date_mode:'blind',genders:['f'],visibility:'participants',area:'Back Bay',location:'QA café'});
    expect(posted.client_id).toMatch(/^[a-f0-9-]{36}$/);
  });

  test('Home accepts one free date request and opens a recoverable mobile conversation', async ({ page }) => {
    const id='00000000-0000-4000-8000-000000000901';let accepted=false;const attempts:string[]=[];
    const person={name:'QA Guest',age:30,gender:'f',photo:null,bio:'Coffee and walks',interests:['Walking']};
    await page.route('**/api/friend/activities?*', route=>route.fulfill({json:{activities:[],areas:['Back Bay'],origin:'Back Bay'}}));
    await page.route('**/api/date-plans?*',route=>route.fulfill({json:{activities:[{id,title:'QA coffee date',kind:'event',connectionKind:'date',dateMode:'blind',state:accepted?'confirmed':'open',area:'Back Bay',location:accepted?'QA café':null,locationVisibility:'participants',locationHidden:!accepted,capacity:2,isMine:true,eligible:false,canChat:accepted,myResponse:accepted?'yes':null,authorName:'You',authorProfile:person,audienceGender:['f'],responses:{yes:accepted?2:1,maybe:0,no:0},expires_at:'2099-01-01T00:00:00Z',partner:accepted?person:null,requests:accepted?[]:[{id:'00000000-0000-4000-8000-000000000902',profile:{...person,name:'A little mystery',bio:null}}]}]}}));
    await page.route(`**/api/date-plans/${id}`,route=>{expect(route.request().postDataJSON().action).toBe('accept');accepted=true;return route.fulfill({json:{ok:true}});});
    await page.route(`**/api/date-plans/${id}/messages`,route=>{
      if(route.request().method()==='GET')return route.fulfill({json:{comments:[]}});
      const body=route.request().postDataJSON();attempts.push(body.client_id);
      return attempts.length===1?route.abort('connectionfailed'):route.fulfill({json:{comment:{id:'qa-date-message',body:body.body,isMe:true,name:'You',clientId:body.client_id}}});
    });
    await page.goto('/hub');
    await page.getByRole('button',{name:'Dates',exact:true}).click();
    await checkActionContrast(page.getByRole('button',{name:'Accept request',exact:true}));
    await page.getByRole('button',{name:'Accept request',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Your conversations'});
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('QA café',{exact:true})).toBeVisible();
    const input=dialog.getByLabel('Message the plan');await input.fill('See you soon');
    await dialog.getByRole('button',{name:'Send message',exact:true}).click();
    await expect(input).toHaveValue('See you soon');
    await expect(dialog.getByRole('alert')).toContainText('Send not confirmed');
    await dialog.getByRole('button',{name:'Send message',exact:true}).click();
    await expect(input).toHaveValue('');expect(attempts[1]).toBe(attempts[0]);
    await expect(dialog.getByText('See you soon',{exact:true})).toHaveCount(1);
    await page.setViewportSize({width:390,height:440});
    await input.fill('Draft stays here');await input.scrollIntoViewIfNeeded();await expect(input).toBeInViewport();
    await dialog.getByRole('button',{name:'Close conversations'}).click();
    await page.getByRole('button',{name:/^Conversations ·/}).click();await expect(input).toHaveValue('Draft stays here');
  });

  test('date withdrawal can be requested again and an unchosen requester sees the outcome', async ({ page }) => {
    const id='00000000-0000-4000-8000-000000000911';
    let status='withdrawn';
    const person={name:'QA Host',age:30,gender:'m',photo:null,bio:'Walks',interests:['Walking']};
    await page.route('**/api/friend/activities?*',route=>route.fulfill({json:{activities:[],areas:['Back Bay'],origin:'Back Bay'}}));
    await page.route('**/api/date-plans?*',route=>route.fulfill({json:{preferences:['m'],activities:status==='filled'?[]:[{id,title:'QA request recovery',kind:'event',connectionKind:'date',dateMode:'profile',state:'open',area:'Back Bay',capacity:2,isMine:false,eligible:true,canChat:false,myResponse:status,authorName:'QA Host',authorProfile:person,audienceGender:['f'],responses:{yes:1,maybe:0,no:0},expires_at:'2099-01-01T00:00:00Z'}],outcomes:status==='filled'?[{planId:id,title:'QA request recovery',status:'filled',message:'This invitation has been filled. Your request is now closed.'}]:[]}}));
    await page.route(`**/api/date-plans/${id}`,route=>{
      expect(route.request().postDataJSON().action).toBe('request');
      status='pending';return route.fulfill({json:{ok:true,changed:true}});
    });
    await page.goto('/hub');
    await page.getByRole('button',{name:'Dates',exact:true}).click();
    await page.getByRole('button',{name:'Request again →',exact:true}).click();
    await expect(page.getByRole('button',{name:'Withdraw request',exact:true})).toBeVisible();
    status='filled';
    await page.getByRole('button',{name:'Refresh invitations',exact:true}).click();
    await page.getByText('Your date updates · 1',{exact:true}).click();
    await expect(page.getByText('This invitation has been filled. Your request is now closed.',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Withdraw request',exact:true})).toHaveCount(0);
    await page.route(`**/api/date-plans/${id}/outcome`,route=>{
      expect(route.request().method()).toBe('DELETE');return route.fulfill({json:{ok:true}});
    });
    await page.getByRole('button',{name:'Dismiss update for QA request recovery',exact:true}).click();
    await expect(page.getByText('Your date updates · 1',{exact:true})).toHaveCount(0);
  });

  test('contextual push survives scrolling and Home controls stay reachable', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'Notification', { configurable:true, value:{permission:'default'} });
      Object.defineProperty(window, 'PushManager', { configurable:true, value:function(){} });
    });
    await page.goto('/hub');
    await expect(page.getByRole('button',{name:'Refresh invitations',exact:true})).toBeEnabled();
    await page.waitForTimeout(500); // Allow the client-only prompt event listener to mount on WebKit.
    await page.evaluate(() => window.dispatchEvent(new Event('nc:show-push-prompt')));
    const prompt = page.locator('[data-pwa-prompt]');
    await expect(prompt.getByRole('button',{name:/notify me about this connection/i})).toBeVisible();
    await page.getByRole('button',{name:'Dates',exact:true}).click();
    await page.getByRole('button',{name:'Refresh invitations',exact:true}).click();
    await expect(prompt).toBeVisible();
    await expect.poll(async () => {
      const p=await prompt.boundingBox();
      const c=await page.getByRole('button',{name:/^Conversations ·/}).boundingBox();
      return !!p && !!c && c.y+c.height<=p.y;
    }).toBe(true);
    await page.getByRole('button',{name:/^Conversations ·/}).click();
    await expect(prompt).toHaveCount(0);
    await page.getByRole('button',{name:'Close conversations'}).click();
    await expect(prompt).toBeVisible();
  });

  test('cancelled dates show a read-only chat and no venue editor', async ({ page }) => {
    const id='00000000-0000-4000-8000-000000000912';
    const person={name:'QA Guest',age:30,gender:'f',photo:null,bio:'Walks',interests:[]};
    await page.route('**/api/friend/activities?*',route=>route.fulfill({json:{activities:[],areas:['Back Bay'],origin:'Back Bay'}}));
    await page.route('**/api/date-plans?*',route=>route.fulfill({json:{preferences:['f'],activities:[{id,title:'QA archived date',kind:'event',connectionKind:'date',dateMode:'profile',state:'cancelled',area:'Back Bay',location:'QA cafe',capacity:2,isMine:true,eligible:false,canChat:true,myResponse:'yes',authorName:'You',authorProfile:person,partner:person,responses:{yes:2,maybe:0,no:0},expires_at:'2099-01-01T00:00:00Z'}]}}));
    await page.route(`**/api/date-plans/${id}/messages`,route=>{
      expect(route.request().method()).toBe('GET');
      return route.fulfill({json:{readOnly:true,comments:[{id:'note',name:'Meeting place update',isMe:false,body:'Meeting place updated: Back Bay. QA cafe.'}]}});
    });
    await page.goto(`/hub?date=${id}`);
    const dialog=page.getByRole('dialog',{name:'Your conversations'});
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/read-only conversation archive/)).toBeVisible();
    await expect(dialog.getByLabel('Message the plan')).toBeDisabled();
    await expect(dialog.getByRole('button',{name:'Edit meeting place',exact:true})).toHaveCount(0);
    await expect(dialog.getByText('Meeting place update',{exact:true})).toBeVisible();
  });

  test('date preferences save without Love signup or payment', async ({ page }) => {
    let preferences:string[]=[];
    await page.route('**/api/friend/activities?*',route=>route.fulfill({json:{activities:[],areas:['Back Bay'],origin:'Back Bay'}}));
    await page.route('**/api/date-plans?*',route=>route.fulfill({json:{activities:[],preferences}}));
    await page.route('**/api/date-plans/preferences',route=>{
      expect(route.request().method()).toBe('PATCH');preferences=route.request().postDataJSON().genders;
      return route.fulfill({json:{ok:true}});
    });
    await page.goto('/hub');
    await page.getByRole('button',{name:'Dates',exact:true}).click();
    const form=page.getByRole('form',{name:'Date invitation preferences'});
    await form.getByLabel('Nonbinary people',{exact:true}).check();
    await form.getByRole('button',{name:'Save date preferences',exact:true}).click();
    await expect.poll(()=>preferences).toEqual(['nb']);
    await expect(page).toHaveURL(/\/hub/);
  });

  test('Hub keeps the composer reachable after focus and a short viewport', async ({ page }) => {
    await page.goto('/hub?view=coach');
    const composer = page.getByPlaceholder('What do you want to do?');
    await composer.fill('A local plan');
    await page.setViewportSize({ width: 390, height: 440 });
    await expect(composer).toBeInViewport();
    await composer.blur();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(composer).toBeInViewport();
    await expect(composer).toHaveValue('A local plan');
    // Do not submit: this check must not call AI or send anything to people.
  });

  test('Hub restores an interrupted request and can retry without an install overlay', async ({ page }) => {
    await page.route('**/api/concierge', route => route.fulfill({ json: route.request().method() === 'GET'
      ? { consented: true, memories: [], brief: { headline: 'QA brief loaded', message: 'Synthetic ready state', signals: [] } }
      : { recommendation: { message: 'Test-only suggestion', actions: [], reasons: [] } } }));
    await page.goto('/hub?view=coach');
    // Wait for the initial consent response before interrupting the POST route.
    await expect(page.getByText('QA brief loaded', { exact: true })).toBeVisible();
    const input = page.getByPlaceholder('What do you want to do?');
    await input.fill('Find a quiet plan');
    // Abort the request like an interrupted connection, without contacting AI.
    await page.route('**/api/concierge', route => route.abort('internetdisconnected'));
    await page.getByRole('button', { name: 'Send to concierge', exact: true }).click();
    await expect(input).toHaveValue('Find a quiet plan');
    await expect(page.getByRole('alert').filter({ hasText: 'could not connect' })).toBeVisible();
    await page.unroute('**/api/concierge');
    await page.route('**/api/concierge', route => route.fulfill({ json: {
      recommendation: { message: 'Test-only suggestion', actions: [], reasons: [] },
    } }));
    await page.getByRole('button', { name: 'Send to concierge', exact: true }).click();
    await expect(page.getByText('Test-only suggestion', { exact: true })).toBeVisible();
    await expect(input).toHaveValue('');
  });

  test('Friend DM keeps failed text through polling and retries a lost acknowledgement with one ID', async ({ page }) => {
    const otherId = '00000000-0000-4000-8000-000000000111';
    const attempts: string[] = [];
    let reads = 0;
    let saved: any = null;
    await page.route('**/api/friend/roster', route => route.fulfill({ json: {
      matches: [{ otherId, name: 'QA Friend', connected: true, iAccepted: true, theyAccepted: true }], sealedCount: 0,
    } }));
    await page.route('**/api/friend/dm*', async route => {
      if (route.request().method() === 'POST') {
        const request = route.request().postDataJSON();
        attempts.push(request.clientId);
        saved ||= { id: 'qa-server-message', body: request.body, clientId: request.clientId, isMe: true };
        if (attempts.length === 1) return route.abort('connectionfailed');
        return route.fulfill({ json: { message: saved } });
      }
      reads++;
      return route.fulfill({ json: { messages: attempts.length > 1 ? [saved] : [], unread: {} } });
    });
    await page.goto(`/friends?dm=${otherId}`);
    // Exercise the synthetic account's local first-visit gate before the chat.
    await page.getByRole('button', { name: 'I agree, let me in' }).click();
    const dialog = page.getByRole('dialog', { name: 'Private chat with QA' });
    const input = dialog.getByRole('textbox', { name: 'Message QA', exact: true });
    await input.fill('Test hello');
    await dialog.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Not confirmed · retry' })).toBeVisible();
    // A successful background poll may already remove the transient reload button.
    // Wait for the next read itself, then verify the unconfirmed message survives it.
    const previousReads = reads;
    await expect.poll(() => reads, { timeout: 12_000 }).toBeGreaterThan(previousReads);
    await expect(dialog.getByText('Test hello', { exact: true })).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Not confirmed · retry' }).click();
    await expect.poll(() => attempts.length).toBe(2);
    expect(attempts[1]).toBe(attempts[0]);
    await expect(dialog.getByRole('button', { name: 'Not confirmed · retry' })).toHaveCount(0);
    await expect(dialog.getByText('Test hello', { exact: true })).toHaveCount(1);
    await input.fill('Keep my draft');
    await dialog.getByRole('button', { name: 'Close private chat' }).click();
    // No real user receives any of the test messages above.
  });

  test('blocked realtime does not crash Friend chat and HTTP polling still receives replies', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.WebSocket = class extends WebSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          // Throw before any connection can leave the browser.
          throw new DOMException('QA blocks realtime', 'SecurityError');
          super(url, protocols);
        }
      };
    });
    const otherId = '00000000-0000-4000-8000-000000000112';
    let reads = 0;
    let replyReady = false;
    await page.route('**/api/friend/roster', route => route.fulfill({ json: {
      matches: [{ otherId, name: 'QA Friend', connected: true, iAccepted: true, theyAccepted: true }], sealedCount: 0,
    } }));
    await page.route('**/api/friend/dm*', route => {
      reads++;
      return route.fulfill({ json: {
        realtimeTopic: 'qa-blocked-channel', unread: {},
        messages: replyReady ? [{ id: 'qa-reply', body: 'Reply through polling', isMe: false }] : [],
      } });
    });
    await page.goto(`/friends?dm=${otherId}`);
    await page.getByRole('button', { name: 'I agree, let me in' }).click();
    const dialog = page.getByRole('dialog', { name: 'Private chat with QA' });
    await expect(dialog).toBeVisible();
    replyReady = true;
    await expect(dialog.getByText('Reply through polling', { exact: true })).toBeVisible({ timeout: 12_000 });
    expect(reads).toBeGreaterThan(1);
    expect(errors).toEqual([]);
  });

  test('linked plan interest enables explicit chat, retries loading, and keeps starter text unsent', async ({ page }) => {
    const id = '00000000-0000-4000-8000-000000000141';
    const plan = { id, title: 'QA walk', kind: 'event', authorName: 'QA Host', eligible: true,
      created_at: new Date().toISOString(), happens_at: new Date(Date.now() + 86400000).toISOString(),
      isMine: false, myResponse: null, responses: { yes: 0, maybe: 0, no: 0 } };
    let joined = false, recovered = false, sends = 0;
    // Selected-plan resume revalidates with ?plan= as well as the feed read.
    await page.route('**/api/friend/activities{,?*}', route => route.fulfill({ json: { activities: [{ ...plan, myResponse: joined ? 'yes' : null }] } }));
    await page.route(`**/api/friend/activities/${id}/rsvp`, route => {
      const response = route.request().postDataJSON().response;
      joined = response === 'yes';
      return route.fulfill({ json: { joined: true, count: 1, myResponse: response, responses: { yes: joined ? 1 : 0, maybe: joined ? 0 : 1, no: 0 } } });
    });
    await page.route(`**/api/friend/activities/${id}/comments`, route => {
      if (route.request().method() === 'POST') { sends++; return route.fulfill({ status: 503, json: {} }); }
      return route.fulfill({ status: recovered ? 200 : 503, json: recovered ? { comments: [] } : {} });
    });
    // An explicit plan deep link retains the legacy participant-chat surface.
    await page.goto(`/friends?view=scene&plan=${id}`);
    await page.getByRole('button', { name: 'I agree, let me in' }).click();
    const card = page.locator(`#scene-plan-${id}`);
    await card.getByRole('button', { name: /save/i }).click();
    await expect(card.getByPlaceholder('Message the plan…')).toHaveCount(0);
    await card.getByRole('button', { name: /i’m interested/i }).click();
    // A resumed selected plan keeps opening chat explicit after confirmed interest.
    await card.getByRole('button', { name: /open plan chat/i }).click();
    await expect(card.getByRole('alert')).toBeVisible();
    await expect(card.getByText('No messages yet. Ask the organizer anything.')).toHaveCount(0);
    recovered = true;
    await card.getByRole('button', { name: 'Retry conversation' }).click();
    await expect(card.getByText('No messages yet. Ask the organizer anything.')).toBeVisible();
    await card.getByRole('button', { name: 'Add a conversation starter' }).click();
    const input = card.getByPlaceholder('Message the plan…');
    await expect(input).toHaveValue('Hi! Is this plan still happening, and where should we meet?');
    expect(sends).toBe(0);
    await card.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(input).toHaveValue('Hi! Is this plan still happening, and where should we meet?');
    expect(sends).toBe(1);
  });

  test('Love feedback is optional, explicit, and does not change preferences', async ({ page }) => {
    // WebKit's intercepted Blob beacon may omit postData; exercise the real
    // fetch fallback so this assertion can inspect the structured payload.
    await page.addInitScript(() => { navigator.sendBeacon = () => false; });
    const events: any[] = [];
    await page.route('**/api/match/roster', route => route.fulfill({ json: { roster: [
      { id: '00000000-0000-4000-8000-000000000151', name: 'QA Option', age: 30, score: 70 },
    ], includedPicksRemaining: 3 } }));
    await page.route('**/api/love/events', route => { events.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'none of these feel right today' }).click();
    const feedback = page.getByRole('region', { name: 'Roster feedback' });
    await feedback.getByRole('button', { name: 'More shared interests' }).click();
    await expect(feedback.getByRole('status')).toContainText('unchanged');
    await expect.poll(() => events.filter(e => e.eventName === 'no_suitable_choice').length).toBe(1);
    await expect.poll(() => events.filter(e => e.eventName === 'roster_feedback').length).toBe(1);
    expect(events.find(e => e.eventName === 'roster_feedback').metadata.reason).toBe('interests');
    await expect(feedback.getByRole('button', { name: 'More shared interests' })).toBeDisabled();
    await expect(feedback.getByRole('link', { name: 'Review my preferences' })).toHaveAttribute('href', '/profile');
  });

  test('a stale Love choice closes its preview and another included choice remains usable', async ({ page }) => {
    const candidates = [
      { id: '00000000-0000-4000-8000-000000000121', name: 'QAFirst', age: 30, score: 75 },
      { id: '00000000-0000-4000-8000-000000000122', name: 'QASecond', age: 31, score: 72 },
    ];
    let rejected = false;
    const picks: string[] = [];
    await page.route('**/api/match/roster', route => route.fulfill({ json: {
      roster: rejected ? [candidates[1]] : candidates, includedPicksRemaining: 3,
      atCapacity: false, pro: false, ghosted: false,
    } }));
    await page.route('**/api/match/pick', route => {
      const id = route.request().postDataJSON().candidateId;
      picks.push(id);
      if (id === candidates[0].id) {
        rejected = true;
        return route.fulfill({ status: 403, json: { code: 'stale_roster', error: 'That roster changed. We refreshed your current options.' } });
      }
      return route.fulfill({ json: { ok: true, accessType: 'included' } });
    });
    await page.goto('/dashboard');
    await page.getByRole('button', { name: "View QAFirst's profile", exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /choose QAFirst · included/i }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('That roster changed. We refreshed your current options.')).toBeVisible();
    await page.getByRole('button', { name: /choose QASecond · included/i }).click();
    await expect.poll(() => picks.length).toBe(2);
    expect(picks).toEqual(candidates.map(candidate => candidate.id));
    // Both selection responses are mocked; no real invitation is created.
  });
});
