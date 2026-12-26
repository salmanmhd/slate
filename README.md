# Next.js template

This is a Next.js template with shadcn/ui.

## Adding components

To add components to your app, run the following command:

```bash
npx shadcn@latest add button
```

This will place the ui components in the `components` directory.

## Using components

To use the components in your app, import them as follows:

```tsx
import { Button } from "@/components/ui/button";
```

## Shared projects

Create one under Projects, then press Share to invite people by email or link. Private tasks stay private. Tasks assigned to you appear in Decide and Focus.

## Connecting an AI (MCP)

The MCP server is at `/api/mcp`. Press the plug icon in the header, create a token, and run the command it shows:

```bash
claude mcp add --transport http slate https://YOUR-APP/api/mcp --header "Authorization: Bearer slate_..."
```

Assistants that sign in with OAuth instead of a token need dynamic client registration turned on in the Clerk dashboard.
