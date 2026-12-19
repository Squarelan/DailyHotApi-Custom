import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const routePath = process.env.BAIDU_ROUTE_MODULE || resolve(dirname(fileURLToPath(import.meta.url)), '../dist/routes/baidu.js');
const getDataUrl = pathToFileURL(resolve(dirname(routePath), '../utils/getData.js')).href;
const updatedAt = '2026-11-27T00:00:00.000Z';
let upstreamHtml;

// Only the external HTTP/cache boundary is replaced; the actual route parser runs.
mock.module(getDataUrl, {
  namedExports: {
    get: async () => ({ fromCache: false, updateTime: updatedAt, data: upstreamHtml }),
  },
});
const { handleRoute } = await import(pathToFileURL(routePath).href);
const context = { req: { query: () => 'realtime' } };
const slash = String.fromCharCode(92);

function pageFor(items) {
  return '<!--s-data:' + JSON.stringify({ data: { cards: [{ content: items }] } }) + '-->';
}

await test('maps a valid Baidu item and preserves response metadata', async () => {
  upstreamHtml = pageFor([{ index: 1, word: '测试热搜', query: '测试热搜', desc: '正常描述', hotScore: '12345' }]);
  const result = await handleRoute(context, false);
  assert.equal(result.total, 1);
  assert.equal(result.data[0].title, '测试热搜');
  assert.equal(result.data[0].desc, '正常描述');
  assert.equal(result.data[0].hot, 12345);
  assert.equal(result.updateTime, updatedAt);
  assert.equal(result.fromCache, false);
});

await test('parses Baidu comment data containing a non-JSON escaped hyphen', async () => {
  upstreamHtml = pageFor([{ index: 1, word: '测试热搜', desc: '说明 -- 详情' }])
    .replace('说明 -- 详情', '说明 -' + slash + '- 详情');
  const result = await handleRoute(context, false);
  assert.equal(result.total, 1);
  assert.equal(result.data[0].title, '测试热搜');
  assert.equal(result.data[0].desc, '说明 -- 详情');
});

await test('preserves a valid literal backslash before a hyphen', async () => {
  const description = '保留 ' + slash + '- 原文';
  upstreamHtml = pageFor([{ word: '测试热搜', desc: description }]);
  const result = await handleRoute(context, false);
  assert.equal(result.total, 1);
  assert.equal(result.data[0].desc, description);
});

await test('preserves valid quote, backslash, and newline escapes', async () => {
  const description = '引号 "，反斜杠 ' + slash + '，换行 ' + String.fromCharCode(10) + '，中文';
  upstreamHtml = pageFor([{ word: '测试热搜', desc: description }]);
  const result = await handleRoute(context, false);
  assert.equal(result.total, 1);
  assert.equal(result.data[0].desc, description);
});

await test('keeps support for top-level cards and nested content', async () => {
  upstreamHtml = '<!--s-data:' + JSON.stringify({ cards: [{ content: [{ content: [{ word: '嵌套热搜', desc: '正常' }] }] }] }) + '-->';
  const result = await handleRoute(context, false);
  assert.equal(result.total, 1);
  assert.equal(result.data[0].title, '嵌套热搜');
});

await test('does not accept unrelated malformed JSON', async () => {
  upstreamHtml = '<!--s-data:{"data":broken}-->';
  const result = await handleRoute(context, false);
  assert.equal(result.total, 0);
  assert.deepEqual(result.data, []);
});
