import assert from 'node:assert/strict';
import test from 'node:test';
import { createQueue, MAX_NAME_LENGTH, MAX_WAITING, normalizeName } from '../src/queue.js';

test('names are trimmed and normalized without banning one-letter and non-Latin names', () => {
  assert.equal(normalizeName('  Cafe\u0301  '), 'Café');
  assert.equal(normalizeName('李'), '李');
  assert.equal(normalizeName('Д’Арк 🎙️'), 'Д’Арк 🎙️');
  assert.equal(normalizeName('Ж'.repeat(MAX_NAME_LENGTH)).length, MAX_NAME_LENGTH);
});

test('invalid input cannot change the waiting list', () => {
  const queue = createQueue();
  const initial = queue.add('Маша');
  for (const input of ['', ' \t ', '42', 42, null, ['Маша'], {}, 'М\nаша', 'М\u202Eаша', 'Ж'.repeat(MAX_NAME_LENGTH + 1)]) {
    assert.throws(() => queue.add(input), { code: 'invalid_name', status: 400 });
    assert.deepEqual(queue.snapshot(), initial);
  }
});

test('matching stage names keep separate IDs and preserve the order of entry', () => {
  const queue = createQueue();
  queue.add('Маша');
  const [first, second] = queue.add('Маша').waiting;
  assert.notEqual(first.id, second.id);
  assert.deepEqual(queue.advance(null).current, first);
  assert.deepEqual(queue.advance(first.id).current, second);
  assert.deepEqual(queue.advance(second.id), { service: 'kebuzmicdrop', current: null, waiting: [] });
  assert.equal(queue.advance(null).current, null);
});

test('only waiting participants may be removed and the remaining order is unchanged', () => {
  const queue = createQueue();
  queue.add('Маша');
  queue.add('Саша');
  const [first, second, third] = queue.add('Женя').waiting;
  queue.advance(null);

  assert.throws(() => queue.remove(first.id), { code: 'participant_not_waiting', status: 404 });
  assert.deepEqual(queue.remove(second.id).waiting, [third]);
  assert.throws(() => queue.remove(second.id), { code: 'participant_not_waiting', status: 404 });
  assert.deepEqual(queue.advance(first.id).current, third);
});

test('the 101st waiting participant is rejected, and a slot is freed when someone starts', () => {
  const queue = createQueue();
  for (let index = 1; index <= MAX_WAITING; index++) queue.add(`Участник ${index}`);

  assert.throws(() => queue.add('Лишняя запись'), { code: 'queue_full', status: 409 });
  assert.equal(queue.snapshot().waiting.length, MAX_WAITING);
  assert.equal(queue.advance(null).current.name, 'Участник 1');
  assert.equal(queue.add('Новый участник').waiting.length, MAX_WAITING);
});
