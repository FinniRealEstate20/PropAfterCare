// Minimaler HTTP-Client mit Cookie-Jar für die API-Prüfungen.
export function client(base) {
  const jar = new Map();
  async function req(method, path, { body, cookies = {}, headers = {}, redirect = 'manual' } = {}) {
    const all = { ...Object.fromEntries(jar), ...cookies };
    const cookieHeader = Object.entries(all).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + path, {
      method,
      redirect,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair] = sc.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      if (value === '' || /max-age=0/i.test(sc)) jar.delete(name);
      else jar.set(name, value);
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // kein JSON
    }
    return { status: res.status, json, text, location: res.headers.get('location') };
  }
  return { req, jar };
}
