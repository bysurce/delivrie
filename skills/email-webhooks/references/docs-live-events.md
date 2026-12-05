<!-- Generated from https://delivrie.io/docs/live-events by tools/skills_publish.py. Edit the docs, not this file. -->
# Live events

Stream new mail and other events over a WebSocket as they happen, with no public URL, or poll the same feed over HTTP.

Live events push every event Delivrie would send to a [webhook](/docs/webhooks) (new mail in an inbox, deliveries, bounces, inboxes created and so on) down a WebSocket as it happens. There's no public URL to expose, so it works on a laptop, behind a firewall or NAT, and in agents that can't receive webhooks.

## Connect

```
wss://hnjejflinvaoxbduxeiu.supabase.co/functions/v1/delivrie/events/live
```

Authenticate in one of three ways:

- an `Authorization: Bearer dlv_…` header (server code, most WebSocket libraries);
- subprotocols `["delivrie", "dlv_…"]` (browsers, which can't set headers);
- or send `{"type":"auth","api_key":"dlv_…"}` as the first message, within 10 seconds.

The key needs full access, or can be [limited to an inbox or a pod](/docs/inbox#pods): then you only get that inbox's or pod's events. Connected apps need the `read` scope.

```js
import WebSocket from "ws";

let since = 0;
function connect() {
  const ws = new WebSocket(`wss://hnjejflinvaoxbduxeiu.supabase.co/functions/v1/delivrie/events/live?since=${since}`,
    { headers: { Authorization: `Bearer ${process.env.DELIVRIE_API_KEY}` } });
  ws.on("message", (raw) => {
    const m = JSON.parse(raw);
    if (m.type === "event") {
      since = m.id;
      if (m.event === "inbox.email.received") console.log("New mail", m.data.from, m.data.subject);
    }
    if (m.type === "reconnect") ws.close();
  });
  ws.on("close", () => setTimeout(connect, 500)); // carries on from `since`, so nothing is missed
}
connect();
```

## Messages

| From Delivrie | |
| --- | --- |
| `{"type":"ready","last_event_id":123}` | Connected. Events after 123 follow |
| `{"type":"event","id":124,"event":"inbox.email.received","inbox_id":"…","pod_id":"…","created_at":"…","data":{…}}` | One event. `data` is the same as the webhook payload's `data` |
| `{"type":"reconnect","since":124}` | The server is closing a long connection (after about 2 minutes). Reconnect with `?since=124` and you miss nothing |
| `{"type":"error","name":"…","message":"…"}` | Then the connection closes (e.g. a wrong key) |
| `{"type":"pong"}` | Reply to your `{"type":"ping"}` |

| To Delivrie | |
| --- | --- |
| `{"type":"subscribe","events":["inbox.email.received"],"inboxes":["…"]}` | Only these event types and inboxes (either can be left out) |
| `{"type":"ping"}` | Keep-alive check |

Filters can also go in the URL: `?events=inbox.email.received,email.bounced&inboxes=…`. Without `since`, you get events from the moment you connect. Events are kept for 3 days; after a longer gap, catch up from the API (for example `GET /inbox/threads`).

## Poll instead

`GET /events/live?since=123` (the same filters, plus `limit` up to 500) returns the events after 123 as JSON, with `last_event_id` to pass next time. Without `since` it returns the latest ones. The MCP tool `get_live_events` does the same.

```bash
curl "https://delivrie.io/api/events/live?since=123&events=inbox.email.received" -H "Authorization: Bearer $DELIVRIE_API_KEY"
```
