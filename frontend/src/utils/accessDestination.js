const allowedPath = /^(?:\/|\/feed|\/profile(?:\/[\w.-]+)?|\/recados\/[a-z0-9_]{3,20}|\/recados-moderacao|\/bubble\/[a-f\d]{24}|\/create|\/explore|\/trending|\/leaked|\/notifications|\/messages|\/settings|\/moderation|\/verification|\/admin\/verifications|\/wallet)$/i;

export function safeDestination(value) {
  if (typeof value !== 'string' || value.length > 500 || !value.startsWith('/') || value.startsWith('//') || /[\\\r\n]/.test(value)) return null;
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin || !allowedPath.test(url.pathname) || /%2f|%5c/i.test(url.pathname)) return null;
    url.searchParams.delete('returnTo');
    return (url.pathname === '/' ? '/feed' : url.pathname) + url.search + url.hash;
  } catch {
    return null;
  }
}

export function accessLocation(location) {
  const destination = safeDestination(location.pathname + (location.search || '') + (location.hash || ''));
  return destination ? '/access?returnTo=' + encodeURIComponent(destination) : '/access';
}

export function rememberGoogleDestination() {
  const destination = safeDestination(new URLSearchParams(window.location.search).get('returnTo'));
  if (destination) sessionStorage.setItem('bolha-google-return', destination);
  else sessionStorage.removeItem('bolha-google-return');
}

export function readGoogleDestination() {
  return safeDestination(sessionStorage.getItem('bolha-google-return'));
}

export function takeGoogleDestination() {
  const destination = readGoogleDestination();
  sessionStorage.removeItem('bolha-google-return');
  return destination;
}
