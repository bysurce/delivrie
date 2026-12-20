<!-- Generated from https://delivrie.io/docs/quickstart-claude-code by tools/skills_publish.py. Edit the docs, not this file. -->
# Quickstart: Claude Code

Give Claude Code an email address in about two minutes. Install the plugin, connect your workspace, and send a test email from the chat.

## 1. Install the plugin

In any Claude Code session, add the Delivrie marketplace and install the plugin.

```text Claude Code
/plugin marketplace add bysurce/delivrie
/plugin install delivrie@delivrie
```

The plugin brings Delivrie's skills (sending email, webhooks, email content, moving from Resend) and the [MCP server](/docs/mcp) together.

## 2. Connect your workspace

Run setup. A browser window opens so you can sign in and choose what Claude Code may do: **send**, **read** and **manage**.

```text Claude Code
/delivrie-setup
```

Leave out **manage** if it should only send test emails and read logs. You can revoke access any time in [Settings → Connected apps](https://delivrie.io/settings/connected-apps).

## 3. Send a test email

Ask in plain words. [Test addresses](/docs/test-mode) never reach a real inbox.

```text Claude Code
> Send a test email to delivered@test.delivrie.io saying hello
```

Claude Code calls `send_email` and tells you when it's delivered. Try `bounced@test.delivrie.io` to see how a bounce looks.

> **Note:** Using Cursor or Codex instead? Follow [Claude Code, Cursor and Codex](/docs/agent-plugins). The tools are the same.

## Next steps

- [Send an email](/docs/send-email) from your app's code with an SDK.
- [Templates](/docs/templates): ask Claude Code to design one in your brand, then send it by alias.
- [API keys](/docs/api-keys#guardrails): give an agent its own key with limits and approvals.
