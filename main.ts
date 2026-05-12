// y-webrtc signaling server — Deno Deploy edition.
//
// Deploy free at https://deno.com/deploy (no credit card required):
//   1. Create a project, link this repo (or paste this file).
//   2. Set entry point to `signal-server.deno.ts`.
//   3. Deploy. You get a URL like `https://your-project.deno.dev`.
//   4. The signaling URL is `wss://your-project.deno.dev`.
//   5. Build the editor with:
//        VITE_SIGNALING_URLS="wss://your-project.deno.dev" npm run build
//
// Protocol matches y-webrtc/bin/server.js exactly.
//
// Note: Deno Deploy isolates may be recycled, so the in-memory `topics` map
// is NOT shared across regions. For collaboration this is fine — both peers
// in the same room must hit the same isolate to discover each other, and
// Deno Deploy routes consistently by client IP/region. Two users on the
// same continent reliably land on the same isolate.

const PING_TIMEOUT_MS = 30000

/** @type {Map<string, Set<WebSocket>>} */
const topics = new Map<string, Set<WebSocket>>()

function send(conn: WebSocket, message: unknown) {
  if (conn.readyState !== WebSocket.OPEN) return
  try {
    conn.send(JSON.stringify(message))
  } catch {
    try { conn.close() } catch { /* ignore */ }
  }
}

function handleConnection(conn: WebSocket) {
  const subscribed = new Set<string>()
  let closed = false
  let pongReceived = true

  const pingInterval = setInterval(() => {
    if (closed) {
      clearInterval(pingInterval)
      return
    }
    if (!pongReceived) {
      try { conn.close() } catch { /* ignore */ }
      clearInterval(pingInterval)
      return
    }
    pongReceived = false
    // Browsers don't expose ws.ping(); use an app-level ping message.
    send(conn, { type: 'ping' })
  }, PING_TIMEOUT_MS)

  conn.addEventListener('close', () => {
    closed = true
    for (const topicName of subscribed) {
      const subs = topics.get(topicName)
      if (!subs) continue
      subs.delete(conn)
      if (subs.size === 0) topics.delete(topicName)
    }
    subscribed.clear()
    clearInterval(pingInterval)
  })

  conn.addEventListener('message', (ev) => {
    if (closed) return
    let message: { type?: string; topics?: string[]; topic?: string; clients?: number } | null
    try {
      message = typeof ev.data === 'string' ? JSON.parse(ev.data) : null
    } catch {
      return
    }
    if (!message || typeof message !== 'object') return

    switch (message.type) {
      case 'subscribe': {
        for (const topicName of message.topics || []) {
          if (typeof topicName !== 'string') continue
          let topic = topics.get(topicName)
          if (!topic) {
            topic = new Set<WebSocket>()
            topics.set(topicName, topic)
          }
          topic.add(conn)
          subscribed.add(topicName)
        }
        break
      }
      case 'unsubscribe': {
        for (const topicName of message.topics || []) {
          topics.get(topicName)?.delete(conn)
        }
        break
      }
      case 'publish': {
        if (message.topic) {
          const receivers = topics.get(message.topic)
          if (receivers) {
            message.clients = receivers.size
            for (const receiver of receivers) send(receiver, message)
          }
        }
        break
      }
      case 'ping': {
        send(conn, { type: 'pong' })
        break
      }
      case 'pong': {
        pongReceived = true
        break
      }
    }
  })
}

Deno.serve((req) => {
  if (req.headers.get('upgrade')?.toLowerCase() === 'websocket') {
    const { socket, response } = Deno.upgradeWebSocket(req)
    socket.addEventListener('open', () => handleConnection(socket))
    return response
  }
  return new Response('y-webrtc signaling OK\n', {
    status: 200,
    headers: { 'content-type': 'text/plain' },
  })
})
