// Run only against the local build. External HTTP calls are intercepted.
const { chromium } = require('playwright')
const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')

const zlib = require('node:zlib')
const assert = require('node:assert/strict')
function png(w, h) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(td))
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // 8비트
  ihdr[9] = 2 // RGB
  const row = Buffer.alloc(1 + w * 3)
  for (let x = 0; x < w; x++) row.set([200, 120, 60], 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** generate-image-stream 응답 한 토막: [4바이트 길이][msgpack] */
const IMAGE = png(64, 96)
async function run(app, url) {
  const client = new Client({ name: 'e2e', version: '1' })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
  const page = await browser.newPage({
    viewport: app === 'pote' ? { width: 1440, height: 900 } : { width: 420, height: 850 }
  })
  const errors = []

  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error('error', e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.error('browser', m.text().slice(0, 120))
  })
  page.setDefaultTimeout(6500)
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => {
    return route.abort()
  })
  const btn = (name) => page.getByRole('button', { name, exact: true }).last()
  async function call(key, args = {}, action, fail = false) {
    const task = client.callTool({ name: app + '_' + key, arguments: args })
    if (action) await page.locator('dialog[open]').getByRole('button', { name: action, exact: true }).click()
    const r = await task
    if (!!r.isError !== fail) throw Error(key + ' ' + JSON.stringify(r).slice(0, 500))
    if (r.content[0].type === 'image') {
      assert(r.content[0].data.startsWith('/9j/'))
      console.log(key, 'image', r.content[0].data.length)
      return
    }
    const data = JSON.parse(r.content[0].text)
    if (JSON.stringify(data).includes('pst-mock')) throw Error('secret leaked')
    console.log(app, key, key === 'connect' ? 'ok' : JSON.stringify(data).slice(0, 170))
    return data
  }
  try {
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: [__dirname + '/server.mjs'] })
    )
    const { code } = await call('connect')
    await page.goto(url)
    if (app === 'pote') {
      await page.getByText('아니요', { exact: true }).first().click()
      const chooser = page.waitForEvent('filechooser')
      await page.locator('.empty-room').getByText('그림 열기', { exact: true }).first().click()
      await (await chooser).setFiles({ name: 'test.png', mimeType: 'image/png', buffer: IMAGE })
      await page.waitForFunction(() => window.__potato.state.project.canvases.length === 1)
      await page.keyboard.press('Control+,')
      await page.getByText('AI 연결(MCP)', { exact: true }).first().click()
    }
    await page.getByLabel('MCP 일회용 코드').fill(code)
    await btn('MCP 연결').click()
    await page.getByText('연결됨 · ' + app.toUpperCase()).waitFor()
    assert((await call('connect')).connected)
    if (app === 'pote') {
      await page.keyboard.press('Escape')
      const { id: projectId, activeCanvas: canvasId } = await call('get_project')
      const assets = await call('list_assets')
      const layerId = (await call('get_canvas')).layers.items[0].id
      await call('adjust', { canvasId, bright: 18 }, '거절', true)
      assert.equal((await call('get_canvas')).adjustment.bright, 0)
      await call('adjust', { canvasId, preset: '영화 느낌', bright: 13 }, '적용')
      assert.equal((await call('get_canvas')).adjustment.bright, 13)
      await call('edit_layer', { canvasId, layerId, opacity: 0.6 }, '적용')
      assert.equal((await call('get_canvas')).layers.items[0].opacity, 0.6)
      await call('preview', { canvasId }, '이미지 전송')
      await page.keyboard.press('Control+z')
      assert.equal((await call('get_canvas')).layers.items[0].opacity, 1)
      const { sequenceId } = await call(
        'add_scenes',
        { projectId, mediaIds: [assets.items[0].id], seconds: 4 },
        '적용'
      )
      const sceneId = (await call('timeline')).scenes.items[0].id
      await call('camera', { sequenceId, sceneId, move: 'in' }, '적용')
      await call('add_text', { sequenceId, text: 'Hello', start: 0, duration: 2, preset: '네온 사인' }, '적용')
      const timeline = await call('timeline')
      assert.equal(timeline.texts.items[0].text, 'Hello')
      assert.equal(timeline.scenes.items[0].move, 'in')
      await call('frame', { sequenceId, seconds: 1 }, '이미지 전송')
    }
    await call('disconnect')
    assert.deepEqual(errors, [])
    console.log(app, 'PASS')
  } catch (e) {
    console.error(e)
    console.error((await page.locator('body').innerText()).slice(-950))
    process.exitCode = 1
  } finally {
    await client.close()
    await browser.close()
  }
}
run(
  'pote',
  require('node:url').pathToFileURL(require('node:path').resolve(__dirname, '../../dist/v2/index.html')).href
)
