// Loaded with `node --import` into the socrata-mcp-server child of `capture-socrata.mjs` (CV-S S0a, website #857).
// The server writes every portal address as `https://${domain}`; this preload adds one request interceptor to the
// server's own axios default instance that sends a call to the stand-in host to the loopback stand-in over plain
// HTTP instead. It changes the transport only: the server's request building, its result shaping and the text it
// writes are its own. `CV_AXIOS_ENTRY` is the absolute path of the axios entry the server imports (the same module
// instance), `CV_STANDIN_HOST` the stand-in's portal name and `CV_STANDIN_ORIGIN` its loopback origin.

import { pathToFileURL } from 'node:url';

const { CV_AXIOS_ENTRY, CV_STANDIN_HOST, CV_STANDIN_ORIGIN } = process.env;
const axios = (await import(pathToFileURL(CV_AXIOS_ENTRY).href)).default;
const prefix = `https://${CV_STANDIN_HOST}`;
axios.interceptors.request.use((config) => {
  if (typeof config.url === 'string' && config.url.startsWith(prefix)) config.url = `${CV_STANDIN_ORIGIN}${config.url.slice(prefix.length)}`;
  return config;
});
