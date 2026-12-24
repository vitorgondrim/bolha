import test from 'node:test';
import assert from 'node:assert/strict';
import { isConfirmedLike } from '../hooks/useSceneFeedback.js';

test('somente a inclusão confirmada produz pulso de curtida', () => {
  assert.equal(isConfirmedLike({ message: '❤️ Curtida! +30 segundos de vida.' }), true);
  for (const message of ['Like removido.', 'Curtida já registrada.', 'Like já removido.', 'Erro']) {
    assert.equal(isConfirmedLike({ message }), false);
  }
  assert.equal(isConfirmedLike(null), false);
});
