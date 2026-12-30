import { apiError } from '@/lib/api/v1';

// Any path under /api/v1 that no route serves (#4275). Without this a mistyped
// path answers the app's HTML 404 page, which an API client cannot read. Next
// always prefers the real route, so nothing else reaches it. It reads nothing
// and asks for no key: which paths exist is public (openapi.json).
function unknownPath() {
  return apiError(404, 'not_found', 'Not found', 'No such endpoint. The endpoints are listed in /api/v1/openapi.json.');
}

export { unknownPath as GET, unknownPath as POST, unknownPath as PUT, unknownPath as PATCH, unknownPath as DELETE };
