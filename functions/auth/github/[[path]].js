// Cloudflare Pages Functions: /auth/github/* (callback, token, refresh) – jádro v server/github-auth.mjs
// (tam i popis a kontroly). _routes.json pouští do Functions jen /auth/*, statika jde mimo ně.
// Proměnné: GITHUB_CLIENT_SECRET (Pages secret), volitelně GITHUB_CLIENT_ID, ALLOWED_ORIGINS, AUTH_RATE_LIMIT.
import { handle } from '../../../server/github-auth.mjs';

export function onRequest(context) {
  return handle(context.request, context.env);
}
