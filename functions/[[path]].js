const FIREBASE_ORIGIN =
  'https://ordinal-carrier-z5gvv.firebaseapp.com';

export async function onRequest(context) {
  const {request, next} = context;
  const url = new URL(request.url);

  const isFirebaseHelper =
    url.pathname.startsWith('/__/auth/') ||
    url.pathname.startsWith('/__/firebase/');

  if (!isFirebaseHelper) {
    return next();
  }

  const targetUrl = new URL(
    url.pathname + url.search,
    FIREBASE_ORIGIN
  );

  const upstreamRequest = new Request(targetUrl, request);

  const response = await fetch(upstreamRequest, {
    redirect: 'manual',
  });

  const headers = new Headers(response.headers);

  const location = headers.get('Location');
  if (location) {
    try {
      const redirectUrl = new URL(location);

      if (redirectUrl.origin === FIREBASE_ORIGIN) {
        redirectUrl.protocol = url.protocol;
        redirectUrl.host = url.host;
        headers.set('Location', redirectUrl.toString());
      }
    } catch {
      // Keep non-URL Location headers unchanged.
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
