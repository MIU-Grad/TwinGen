// The run API's routes, listed without loading the Builder (the dev plugin loads that through Vite SSR
// on the first call, because the library imports three.js modules and assets).
export const RUN_ROUTES = Object.freeze([
  ['GET', '/api/run'],
  ['GET', '/api/run/modes'],
  ['POST', '/api/run/start'],
  ['POST', '/api/run/approve'],
  ['POST', '/api/run/reject'],
  ['POST', '/api/run/retry'],
  ['POST', '/api/run/edit'],
  ['POST', '/api/run/edit/apply'],
  ['POST', '/api/run/edit/discard'],
]);
