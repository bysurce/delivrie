<!-- Generated from https://delivrie.io/docs/vercel by tools/skills_publish.py. Edit the docs page, not this file. -->
# Vercel

Add Delivrie to your Vercel projects: the integration creates an API key and sets DELIVRIE_API_KEY on the projects you choose, for production, preview and development.

## Connect from Vercel

You need a Delivrie account with a [verified domain](/docs/domains) to send from. The integration adds the API key; it doesn't set up a domain.

1. [Add Delivrie to Vercel](https://vercel.com/integrations/delivrie/new) and choose the Vercel team.
2. Vercel brings you to Delivrie. Sign in (or create a free account), pick the Delivrie team, then choose the Vercel projects that send email.
3. Choose **Sending only** (recommended) or **Full access**, and select **Connect**.

Delivrie creates an API key and adds it to each project as `DELIVRIE_API_KEY`. In production and preview it's a sensitive variable, so nobody can read it back in Vercel; in development it's a normal encrypted one. Redeploy, and your code can read it:

```ts app/api/welcome/route.ts
import { Delivrie } from "delivrie";

const delivrie = new Delivrie(); // reads DELIVRIE_API_KEY

export async function POST(req: Request) {
  const { email } = await req.json();
  const { data, error } = await delivrie.emails.send({
    from: "Acme <hello@mail.acme.com>",
    to: email,
    subject: "Welcome to Acme",
    html: "<p>Thanks for signing up.</p>",
  }, { idempotencyKey: `welcome-${email}` });
  return Response.json(error ?? data, { status: error ? 400 : 200 });
}
```

## Disconnect

Disconnect in Delivrie under [Settings → Integrations](https://delivrie.io/settings/integrations): Delivrie removes `DELIVRIE_API_KEY` from the projects, deletes the API key and removes the integration from Vercel.

If you remove the integration in Vercel instead, Vercel deletes the variable but the API key stays active in Delivrie. Delete it under [API keys](https://delivrie.io/api-keys) (it's named after the Vercel project).

## Without the integration

Create a key in [API keys](https://delivrie.io/api-keys) and add it yourself: `vercel env add DELIVRIE_API_KEY`. See [Next.js](/docs/nextjs) for complete examples.
