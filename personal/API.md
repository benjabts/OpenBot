# Personal API v1

The personal web entry point and server are released together. This protocol is separate from the upstream OpenBot clients and does not change /api/v2. The standard loopback listener requires HTTP Basic authentication with the user openbot and the server password or the local launcher session. See below for private HTTPS. POST requests use application/json and X-OpenBot set to personal. Errors before streaming return a non-2xx response with a JSON error string in the error field.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | /api/state | | { authenticated, agents, conversations } where authenticated indicates a ChatGPT Codex session |
| POST | /api/device | {} | { url, code } for a temporary ChatGPT login or { authenticated: true } if already connected |
| POST | /api/agents | { name, instructions? } | { id, name, instructions } |
| GET | /api/conversations/:id | | { id, agentId, title, updatedAt, messages } |
| POST | /api/chat | { agentId, conversationId?, message } | Newline-delimited JSON, described below |

State includes Bot records and conversation summaries without messages. Times are ISO 8601 UTC. A message has role (user or assistant) and content. Bot names are limited to 60 characters, instructions to 8,000, and prompts to 24,000. One turn runs at a time. A missing conversation ID starts a new conversation. The stream starts with {type:"start",conversationId}, followed by {type:"delta",text} events, then {type:"done"} after commit or {type:"error",error}. Closing the connection cancels unfinished work. Reload state after reconnecting to check whether the turn committed.

## Private deployment extensions

Tailscale Serve supplies owner identity on a private Unix socket. Only the configured login and forwarded host are accepted. The separate TCP listener still requires HTTP Basic or the local Mac session. Both listeners check Origin and POST headers.

| Method | Path | Purpose |
|---|---|---|
| POST | /api/agents/update | Save an existing Bot by ID |
| POST | /api/preferences | Save shared instructions |
| GET, POST | /api/models | List plan models or select a listed slug, empty for default |
| GET | /api/library?kind=memory | List memory, skills, routines or artifacts by kind |
| POST | /api/library | Create or edit a record |
| POST | /api/library/run | Mark a routine opened as a draft |
| POST | /api/library/remove | Delete the selected record |
| POST | /api/connectors/setup | Validate and store the initial Composio key on the private server |
| POST | /api/connectors | List, connect or toggle one app for one Bot |
| POST | /api/approval | Decide a pending request by ID with a Boolean allow field |
| GET | /api/approvals | Latest 100 decisions, excluding queries and results |

The chat stream may emit an approval with an ID, Bot name, read requests and expiry. Only an affirmative response within 90 seconds allows execution. No second tool round is offered after results enter context. VM sign-in setup under /api/plan is reserved for the private setup channel. The VM disables the local Codex device flow.
