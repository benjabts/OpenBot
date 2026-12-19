# Personal API v1

The personal web entry point and server are released together. This protocol is separate from the upstream OpenBot clients and does not change /api/v2. Every request requires HTTP Basic authentication with the user openbot and the server password, over a loopback connection or an SSH tunnel. POST requests use application/json and X-OpenBot set to personal. Errors before streaming return a non-2xx response with a JSON error string in the error field.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | /api/state | | { authenticated, agents, conversations } where authenticated indicates a ChatGPT Codex session |
| POST | /api/device | {} | { url, code } for a temporary ChatGPT login or { authenticated: true } if already connected |
| POST | /api/agents | { name, instructions? } | { id, name, instructions } |
| GET | /api/conversations/:id | | { id, agentId, title, updatedAt, messages } |
| POST | /api/chat | { agentId, conversationId?, message } | Newline-delimited JSON, described below |

State includes Bot records and conversation summaries without messages. Times are ISO 8601 UTC. A message has role (user or assistant) and content. Bot names are limited to 60 characters, instructions to 8,000, and prompts to 24,000. One turn runs at a time. A missing conversation ID starts a new conversation. The stream starts with {type:"start",conversationId}, followed by {type:"delta",text} events, then {type:"done"} after commit or {type:"error",error}. Closing the connection cancels unfinished work. Reload state after reconnecting to check whether the turn committed.
