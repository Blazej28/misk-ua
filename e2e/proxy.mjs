// Testy e2e: udaje adres Supabase dla aplikacji. /rest/v1/* przekazuje do lokalnego PostgREST,
// reszta (storage, auth, realtime) odpowiada 404 – testowane ścieżki ich nie potrzebują.
import http from 'node:http'

const PORT = Number(process.env.E2E_PROXY_PORT ?? 54321)
const TARGET = Number(process.env.E2E_PGRST_PORT ?? 3001)

http
  .createServer((req, res) => {
    if (!req.url?.startsWith('/rest/v1')) {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('{"message":"brak w środowisku testowym"}')
      return
    }
    const path = req.url.slice('/rest/v1'.length) || '/'
    const up = http.request(
      {
        host: '127.0.0.1',
        port: TARGET,
        path,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${TARGET}` },
      },
      r => {
        res.writeHead(r.statusCode ?? 502, r.headers)
        r.pipe(res)
      },
    )
    up.on('error', e => {
      res.writeHead(502)
      res.end(String(e))
    })
    req.pipe(up)
  })
  .listen(PORT, () => console.log(`proxy e2e :${PORT} → PostgREST :${TARGET}`))
