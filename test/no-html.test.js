'use strict';
// Bezpečnost (plán kap. 6.1): v src/ ani index.html nejsou API, která by text spustila jako HTML/kód.
const test = require('node:test');
const assert = require('node:assert/strict');
const { check, JS_RULES } = require('../tools/lint.js');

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
