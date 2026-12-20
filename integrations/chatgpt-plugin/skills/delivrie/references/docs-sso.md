<!-- Generated from https://delivrie.io/docs/sso by tools/skills_publish.py. Edit the docs, not this file. -->
# Single sign-on (SAML)

Let your team sign in to Delivrie through Okta, Microsoft Entra ID, Google Workspace or any SAML 2.0 identity provider, and require it for your domain.

On the Enterprise plan, your team can sign in to the Delivrie dashboard through your identity provider: Okta, Microsoft Entra ID, Google Workspace, OneLogin, JumpCloud or any SAML 2.0 provider.

## Set it up

1. Verify the domain your team's email addresses are on, in **Domains** (or a subdomain of it).
2. Open **Settings → Single sign-on**. Add Delivrie to your identity provider as a SAML app with the **ACS URL** and **SP entity ID** shown there. Send the email address as the NameID (or an `email` attribute), and optionally `name`.
3. Paste your provider's **metadata URL**, or its SSO URL, entity ID and certificate, choose the domain, and **Save**.

Saving turns single sign-on on straight away. On the sign-in page, people at your domain choose **Sign in with SSO**. **Test connection** opens the flow in a new tab.

## Options

| Option | What it does |
| --- | --- |
| **Require SSO for all members** | People at your domain must sign in through your identity provider. The dashboard sends them there, and the API refuses dashboard sessions that didn't use it (`403 sso_required`) |
| **Just-in-time provisioning** | Someone signing in through your identity provider for the first time joins your team as a member |

**Turn off SSO** in the same place switches it off; your setup stays saved. API keys aren't affected by single sign-on.
