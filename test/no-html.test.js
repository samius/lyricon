'use strict';
// Bezpečnost (plán kap. 6.1): v src/ ani index.html nejsou API, která by text spustila jako HTML/kód.
const test = require('node:test');
const assert = require('node:assert/strict');
const { check, lineMoreQuery, JS_RULES, ONLY_IN } = require('../tools/lint.js');

test('src/ a index.html bez innerHTML, eval & spol.', () => {
  assert.deepEqual(check(), []);
});

test('pravidla lintu opravdu chytají zakázaná API', () => {
  const hit = (code) => JS_RULES.some(([re]) => re.test(code));
  for (const code of ['el.innerHTML = x', 'a.outerHTML', 'el.insertAdjacentHTML("x", y)', 'document.write(x)', 'eval(x)', 'new Function("x")', "setTimeout('x()', 1)"]) {
    assert.ok(hit(code), code);
  }
  for (const code of ['el.textContent = x', 'input.value = x', 'setTimeout(fn, 1)', 'retrieval(x)']) {
    assert.ok(!hit(code), code);
  }
});

test('lint v1.1: token a jeho klíč jen v auth.js, fetch jen v gh.js a auth.js, žádné console.* (tech 5.9, 10.1)', () => {
  const [token, net] = ONLY_IN;
  for (const code of ["getItem('lyricon:gh-auth')", 'x.startsWith("github_pat_")', "'ghp_abc'", 'gho_x', 'ghu_x', 'ghr_x']) assert.ok(token[0].test(code), code);
  assert.deepEqual(token[2], ['auth.js']);
  assert.ok(!token[0].test("case 'gh-auth':"), 'kód chyby gh-auth není token');
  assert.ok(net[0].test('await fetch(url)') && !net[0].test('// TypeError z fetch'));
  assert.deepEqual(net[2], ['gh.js', 'auth.js']);
  assert.ok(JS_RULES.some(([re]) => re.test('console.log(x)')));
});

test('lint: LINE_MORE v app.js = media query bloku s .line .more v app.css', () => {
  const js = "const LINE_MORE = '(max-width: 759px), (pointer: coarse)';";
  const css = (q) => `.line { gap: 0; }\n@media ${q} {\n  .line { padding-right: 52px; }\n  .line .more { display: inline-flex; }\n}\n`;
  assert.deepEqual(lineMoreQuery(js, css('(max-width: 759px), (pointer: coarse)')), []);
  assert.equal(lineMoreQuery(js, css('(max-width: 760px), (pointer: coarse)')).length, 1);
  assert.equal(lineMoreQuery(js, '.line .more { display: none; }\n').length, 1, 'bez @media');
  assert.equal(lineMoreQuery('const X = 1;', css('(max-width: 759px), (pointer: coarse)')).length, 1, 'bez LINE_MORE');
});
