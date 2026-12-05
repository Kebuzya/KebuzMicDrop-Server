import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import swaggerUi from 'swagger-ui-dist';

const source = fileURLToPath(new URL('../docs/', import.meta.url));
const target = fileURLToPath(new URL('../docs-dist/', import.meta.url));
await mkdir(target, { recursive: true });

for (const name of ['index.html', 'openapi.json', 'init.js', 'favicon.png']) {
  await copyFile(join(source, name), join(target, name));
}
for (const name of [
  'swagger-ui.css', 'swagger-ui.css.map',
  'swagger-ui-bundle.js', 'swagger-ui-bundle.js.map',
  'LICENSE', 'NOTICE',
]) {
  await copyFile(join(swaggerUi.getAbsoluteFSPath(), name), join(target, name));
}
