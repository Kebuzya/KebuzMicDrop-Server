import { randomUUID } from 'node:crypto';

export const MAX_NAME_LENGTH = 60;
export const MAX_WAITING = 100;
export const PARTICIPANT_ID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export class QueueError extends Error {
  constructor(status, code, message, state) {
    super(message);
    this.status = status;
    this.code = code;
    this.state = state;
  }
}

export function normalizeName(value) {
  if (typeof value !== 'string') {
    throw new QueueError(400, 'invalid_name', 'Введите имя участника текстом.');
  }

  const name = value.normalize('NFC').trim();
  const withoutJoiners = name.replace(/[\u200C\u200D]/gu, '');
  if (
    [...name].length > MAX_NAME_LENGTH
    || !/\p{L}/u.test(name)
    || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(withoutJoiners)
  ) {
    throw new QueueError(400, 'invalid_name', 'Введите имя с буквами длиной до 60 символов без переносов строк и управляющих символов.');
  }
  return name;
}

export function createQueue() {
  let current = null;
  const waiting = [];

  function snapshot() {
    return { service: 'kebuzmicdrop', current, waiting: [...waiting] };
  }

  return {
    snapshot,

    add(value) {
      const name = normalizeName(value);
      if (waiting.length >= MAX_WAITING) {
        throw new QueueError(409, 'queue_full', 'В очереди уже 100 участников.', snapshot());
      }

      waiting.push(Object.freeze({ id: randomUUID(), name }));
      return snapshot();
    },

    advance(expectedCurrentId) {
      if (expectedCurrentId !== (current?.id ?? null)) {
        throw new QueueError(409, 'stale_queue', 'Выступающий уже сменился. Очередь обновлена.', snapshot());
      }

      current = waiting.shift() ?? null;
      return snapshot();
    },

    remove(id) {
      const index = waiting.findIndex((participant) => participant.id === id);
      if (index === -1) {
        throw new QueueError(404, 'participant_not_waiting', 'Этого участника уже нет в списке ожидания.', snapshot());
      }

      waiting.splice(index, 1);
      return snapshot();
    },
  };
}
