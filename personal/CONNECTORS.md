# Personal app connections

The owner connects an app once and grants read access separately to each Bot. All devices use the same settings. This follows the broker and per-Bot controls in [OpenBot’s Composio guide](../docs/plugins/composio.md). This personal version has one owner, one linked account per app, and no shared organization accounts.

## Set up

1. Create a dedicated personal [Composio project](https://dashboard.composio.dev/) and review its billing and data policies. The project is independent of your ChatGPT subscription. Keep its key private.
2. In Apps, select Connect and use the private setup field for the project key. Alternatively, place it in `composio-key` under the server’s personal data directory. The file must be readable by the app service alone, with mode `0600`. It is read on demand. Keep the key out of chat, logs and source control.
3. In Apps, choose a Bot and find the app you want. Choose Connect, follow the provider’s consent page, and refresh the app list. If Composio lacks a configured sign-in method for that app, set up authentication for it in the same project. Review every permission before accepting. Provider permissions can be broader than the reads below.
4. Turn on access for the chosen Bot. Connecting an account alone gives no Bot access. Try a narrow request such as “Search Gmail for unread messages from yesterday and summarize the first three.”
5. Review the proposed searches. Choose **Allow once** to run them or **Decline** to skip them. Unanswered requests expire after 90 seconds.
6. Turn the app off for that Bot to stop future reads. To revoke the entire account connection, disconnect in Composio or revoke access at the original provider. Previous responses in saved chats can still contain summaries from that account.

## What Bots can read

The app directory searches Composio’s catalog after setup. With no project key it previews the reviewed apps below. Only those apps have a Connect action and a read tool. The catalog by itself cannot grant additional actions. Each tool is intentionally narrower than its provider’s full feature set.

| Apps | Read action |
| --- | --- |
| Gmail, Microsoft Outlook | Find messages |
| Google Calendar | List events on the primary calendar, up to 32 days at once |
| Google Drive, Google Docs, Google Sheets, Dropbox, Box | Find files or documents by name |
| Google Contacts, Salesforce | Search contacts or matching records |
| HubSpot | List the first contacts |
| Slack, Microsoft Teams | Search messages |
| GitHub | Search issues and pull requests |
| Notion | Search page titles |
| Linear, Jira, Trello, Zendesk | Search issues, boards, cards or requests |
| Asana, ClickUp, Microsoft To Do | Find tasks in a specified workspace or list |
| Google Tasks, Todoist | List open tasks |
| monday.com | List boards |
| Zoom | List upcoming meetings |
| Airtable | List records from a specified base and table |

## Data and limits

Composio handles [authentication](https://docs.composio.dev/docs/authentication/manually-authenticating) and [tool execution](https://docs.composio.dev/reference/api-reference/tools/postToolsExecuteByToolSlug). Provider account IDs and Bot permissions stay in the private server file `connectors.json`. Never publish this file or its backups. Deleting it loses the mapping to your Composio user and account grants.

When a Bot uses an allowed tool, the query goes through Composio to the app. The returned records, limited to 12,000 characters per result, go to OpenAI for the answer. They can contain sensitive information. Check the source app for a complete record. This module does not offer sending email, editing events, file changes, arbitrary API calls or command execution.

The repeatable tests use simulated provider responses. Run `node --test connectors.test.mjs` in this folder. A live check requires the owner's project, app authorization and Bot permission.
