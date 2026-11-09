'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { render } = require('../public/answer-markdown');

test('answers render emphasis, headings, nested lists, quotations, code and tables', () => {
  const html = render('# 标题\n\n**重点**与*强调*和~~删除~~。\n\n1. 第一项\n   - 子项\n2. 第二项\n\n> 原文引用\n\n`inline`\n\n```js\nconst a = "<script>";\n```\n\n| 项目 | 值 |\n| --- | --- |\n| A | 1 |');
  for (const pattern of [/<h1>标题<\/h1>/, /<strong>重点<\/strong>/, /<em>强调<\/em>/,
    /<s>删除<\/s>/, /<ol>/, /<ul>/, /<blockquote>/, /<code>inline<\/code>/,
    /<pre><code class="language-js">/, /&lt;script&gt;/, /class="answer-table"><table>/]) assert.match(html, pattern);
  assert.doesNotMatch(html, /\*\*重点\*\*/);
});

test('model HTML stays inert and remote images never load', () => {
  const html = render('<script>window.owned=true</script>\n\n<img src=x onerror=alert(1)>\n\n![description](https://example.com/pixel)\n\n![svg](data:image/svg+xml,example)');
  assert.doesNotMatch(html, /<(?:script|img|iframe|svg)\b/i);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /description/);
});

test('only explicit HTTP(S) links can become clickable', () => {
  for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'jav&#x61;script:alert(1)',
    'data:text/html,hello', 'file:///etc/passwd', 'vbscript:msgbox(1)', 'myapp://open',
    '//example.com/path', '/api/queue', 'mailto:private@example.com']) {
    assert.doesNotMatch(render(`[click](<${href}>)`), /<a\b/, href);
  }
  const html = render('[source](https://example.com/article?q=1&x=2)');
  assert.match(html, /href="https:\/\/example.com\/article\?q=1&amp;x=2"/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test('streaming incomplete delimiters recover on completion and code stays literal', () => {
  assert.equal(render('**尚未闭合'), '<p>**尚未闭合</p>');
  assert.equal(render('**完整回答**'), '<p><strong>完整回答</strong></p>');
  assert.equal(render('`**literal**`'), '<p><code>**literal**</code></p>');
});
