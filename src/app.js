import express from 'express';
import { createQueue, PARTICIPANT_ID, QueueError } from './queue.js';

const LOCAL_ORIGIN = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const DEFAULT_WEB_ORIGIN = 'https://kebuzya.github.io';

function readField(request, key) {
  const mediaType = request.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw new QueueError(415, 'json_required', 'Отправьте тело запроса в формате application/json.');
  }
  const body = request.body;
  if (!body || Array.isArray(body) || Object.keys(body).length !== 1 || !Object.hasOwn(body, key)) {
    throw new QueueError(400, 'invalid_body', `В запросе требуется поле ${key}.`);
  }
  return body[key];
}

export function createApp({
  queue = createQueue(),
  extraOrigins = (process.env.WEB_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean),
} = {}) {
  const app = express();
  const allowedOrigins = new Set([DEFAULT_WEB_ORIGIN, ...extraOrigins]);
  app.disable('x-powered-by');
  app.disable('etag');

  app.use('/api', (request, response, next) => {
    const origin = request.get('Origin');
    response.set('Cache-Control', 'no-store');
    response.vary('Origin');

    if (origin && !allowedOrigins.has(origin) && !LOCAL_ORIGIN.test(origin)) {
      throw new QueueError(403, 'origin_forbidden', 'Этот сайт не может обращаться к очереди.');
    }

    if (origin) {
      response.set('Access-Control-Allow-Origin', origin);
    }
    if (request.method === 'OPTIONS') {
      return response.set({
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      }).sendStatus(204);
    }

    return next();
  });
  app.use('/api', express.json({ limit: '4kb' }));

  app.get('/api/queue', (_request, response) => {
    response.json(queue.snapshot());
  });

  app.post('/api/queue', (request, response) => {
    response.status(201).json(queue.add(readField(request, 'name')));
  });

  app.post('/api/next', (request, response) => {
    const expectedCurrentId = readField(request, 'expectedCurrentId');
    if (expectedCurrentId !== null && (typeof expectedCurrentId !== 'string' || !PARTICIPANT_ID.test(expectedCurrentId))) {
      throw new QueueError(400, 'invalid_participant_id', 'Передайте ID текущего участника или null.');
    }
    response.json(queue.advance(expectedCurrentId));
  });

  app.delete('/api/queue/:id', (request, response) => {
    if (!PARTICIPANT_ID.test(request.params.id)) {
      throw new QueueError(400, 'invalid_participant_id', 'ID участника должен быть UUID.');
    }
    response.json(queue.remove(request.params.id));
  });

  app.use((_request, _response) => {
    throw new QueueError(404, 'not_found', 'Такого маршрута нет. Очередь доступна по /api/queue.');
  });

  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);

    if (error instanceof QueueError) {
      return response.status(error.status).json({
        code: error.code,
        message: error.message,
        ...(error.state && { state: error.state }),
      });
    }

    switch (error.type) {
      case 'entity.parse.failed':
        return response.status(400).json({ code: 'invalid_json', message: 'Не удалось прочитать JSON.' });
      case 'entity.too.large':
        return response.status(413).json({ code: 'body_too_large', message: 'Запрос слишком большой.' });
      case 'charset.unsupported':
      case 'encoding.unsupported':
        return response.status(415).json({ code: 'unsupported_encoding', message: 'Кодировка запроса не поддерживается.' });
      default:
        if (error instanceof URIError) {
          return response.status(400).json({ code: 'invalid_url', message: 'Адрес запроса содержит некорректное кодирование.' });
        }
        console.error(error);
        return response.status(500).json({ code: 'internal_error', message: 'Ошибка сервера.' });
    }
  });

  return app;
}
