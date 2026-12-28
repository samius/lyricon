// Cloudflare Pages Functions: /auth/google/* (callback, token, refresh) – jádro v server/google-auth.mjs
// (tam i popis a kontroly). _routes.json pouští do Functions jen /auth/*, statika jde mimo ně.
// Proměnné: GOOGLE_CLIENT_SECRET (Pages secret), doporučeně GOOGLE_CLIENT_ID, volitelně ALLOWED_ORIGINS, AUTH_RATE_LIMIT.
import { handle } from '../../../server/google-auth.mjs';

export function onRequest(context) {
  return handle(context.request, context.env);
}
