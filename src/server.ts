import { createServer } from 'node:http';
import { handleApi } from './http.ts';

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 8000);

createServer(handleApi).listen(port, host, () => {
  console.log(`Phonebase API listening on ${host}:${port}`);
});
