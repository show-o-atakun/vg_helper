// Run after browser_fixtures.rb. Playwright is a development-only dependency.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function csvDownload(page, label) {
  const link = page.getByRole('link', { name: label, exact: true });
  if (!(await link.isVisible())) await page.locator('summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  const contents = await fs.readFile(await download.path(), 'utf8');
  assert(contents.startsWith('\uFEFF'));
  return contents.slice(1);
}

async function checkCsv(page, name) {
  const primary = () => csvDownload(page, 'Save data as CSV');
  const secondary = () => csvDownload(page, 'Save secondary data as CSV');
  const heading = 'note,x,category\r\n';
  const first = '"A,""one""",2026-01-01,1\r\n';
  const last = '"A\ntwo",2026-01-02,1\r\n';
  assert.equal(await primary(), heading + first + last, name + ': checked category');

  const date = name.includes('xdate');
  await page.evaluate(date => {
    const v = window.chartView;
    return v.signal(date ? 'min_x' : 'start', date ? v.signal('max_x') : 1).runAsync().then(() => {});
  }, date);
  assert.equal(await primary(), heading + last, name + ': displayed range');
  await page.evaluate(date => {
    const v = window.chartView;
    v.signal(date ? 'min_x' : 'start', date ? v.signal('max_x') - 86400000 : 0);
    return v.runAsync().then(() => {});
  }, date);

  // Vega's interval selection consumes these pixel bounds after a drag.
  await page.evaluate(async () => {
    const v = window.chartView;
    await v.signal('brush_x', [0, v.width() * 0.49]).runAsync();
  });
  assert.equal(await primary(), heading + first, name + ': brushed rows');
  assert.equal(await secondary(), 'kind,y2\r\n3,100\r\n4,50\r\n', name + ': secondary selection');
  await page.evaluate(async () => { await window.chartView.signal('brush_x', [0, 0]).runAsync(); });
  assert.equal(await primary(), heading + first + last, name + ': cleared brush');
  await page.locator('input[type="checkbox"]').first().uncheck();
  assert.equal(await primary(), heading, name + ': empty selection');
}

(async () => {
  const directory = path.resolve(process.argv[2]);
  const fixtures = JSON.parse(await fs.readFile(path.join(directory, 'fixtures.json'), 'utf8'));
  const manySeries = JSON.parse(await fs.readFile(path.join(directory, 'many-series.json'), 'utf8'));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ offline: true, acceptDownloads: true });
    for (const fixture of fixtures) {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      const remoteRequests = [];
      page.on('request', request => { if (/^https?:/.test(request.url())) remoteRequests.push(request.url()); });
      await page.addInitScript(() => {
        let embed;
        window.chartResults = [];
        Object.defineProperty(window, 'vegaEmbed', {
          configurable: true,
          get() { return embed; },
          set(original) {
            embed = Object.assign(function (...args) {
              const result = original(...args);
              window.chartResults.push(result);
              return result;
            }, original);
          }
        });
      });
      await page.goto(pathToFileURL(path.join(directory, fixture.name + '.html')).href);
      await page.waitForFunction(() => window.chartResults.length === 1);
      const before = await page.evaluate(async () => {
        window.chartView = (await window.chartResults[0]).view;
        return window.chartView.toSVG();
      });
      if (fixture.expected_domain) {
        // Run the bundled parser as well as its dataflow, without 10,000 DOM controls.
        await page.evaluate(async spec => {
          const runtime = vega.parse(vegaLite.compile(spec).spec);
          const v = await new vega.View(runtime, { renderer: 'none' }).runAsync();
          try {
            await v.signal('show_9999', false).runAsync();
            if (v.signal('vg_category_visible')[9999] !== false) throw Error('Series toggle was lost');
          } finally {
            v.finalize();
          }
        }, manySeries);
        assert(before.includes('Large nominal dataset'), fixture.name + ': chart rendered');
        const domain = await page.evaluate(() => window.chartView.scale('x').domain());
        assert.deepEqual(domain, fixture.expected_domain, fixture.name + ': initial x order');
        const sliderDomain = await page.evaluate(async () => {
          await window.chartView.signal('start', 0).signal('end', 19).runAsync();
          return window.chartView.scale('x').domain();
        });
        assert.deepEqual(sliderDomain, fixture.slider_domain, fixture.name + ': x order after range change');
        assert.deepEqual(errors, [], fixture.name + ': browser errors');
        assert.deepEqual(remoteRequests, [], fixture.name + ': offline network requests');
        console.log(fixture.name + ': 10,000 labels, offline rendering and slider ordering passed');
        await page.close();
        continue;
      }
      assert(before.includes('avg: 35.00'), fixture.name + ': main-axis stacked statistics');
      assert(before.includes(fixture.stacked_secondary ? 'avg: 212.50' : 'avg: 106.25'), fixture.name + ': second-axis statistics');
      assert(before.includes('測定結果'));
      await page.screenshot({ path: path.join(directory, fixture.name + '.preview.png'), fullPage: true });

      await page.locator('input[type="checkbox"]').nth(1).uncheck();
      await page.waitForFunction(async () => (await window.chartView.toSVG()).includes('avg: 15.00'));
      const dimensions = await page.evaluate(async () => {
        const canvas = await window.chartView.toCanvas(1);
        return { width: canvas.width, height: canvas.height };
      });
      await page.locator('summary').click();
      assert.equal(await page.locator('.vega-actions a').count(), fixture.csv ? 4 : 2);
      for (const format of ['png', 'svg']) {
        const action = page.getByText('Save as ' + format.toUpperCase(), { exact: true });
        if (!(await action.isVisible())) await page.locator('summary').click();
        const downloadEvent = page.waitForEvent('download');
        await action.click();
        const download = await downloadEvent;
        assert(download.suggestedFilename().endsWith('.' + format));
        const bytes = await fs.readFile(await download.path());
        await download.saveAs(path.join(directory, fixture.name + '.selected.' + format));
        if (format === 'png') {
          assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
          assert.equal(bytes.readUInt32BE(16), dimensions.width * 2);
          assert.equal(bytes.readUInt32BE(20), dimensions.height * 2);
        } else {
          assert(bytes.toString().includes('<svg'));
          assert(bytes.toString().includes('avg: 15.00'));
        }
      }
      if (fixture.csv) await checkCsv(page, fixture.name);
      assert.deepEqual(errors, [], fixture.name + ': browser errors');
      assert.deepEqual(remoteRequests, [], fixture.name + ': offline network requests');
      console.log(fixture.name + ': offline rendering, statistics, controls, PNG/SVG downloads passed');
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
