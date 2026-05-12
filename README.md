# my-editor-signal

Tiny y-webrtc signaling server for the sPad collaborative editor.

Deployed on Deno Deploy. Entrypoint: `main.ts`.

## Local test
```
deno task start
curl http://localhost:8000/
# → y-webrtc signaling OK
```
