import { getPi } from "@/lib/pi";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { AuthStorage } = await getPi();
    const authStorage = AuthStorage.create();
    const providers = authStorage.getOAuthProviders();

    const EXCLUDED = new Set(["anthropic"]);
    const DISPLAY_NAMES: Record<string, string> = {
      "openai-codex": "ChatGPT Plus/Pro",
      "github-copilot": "GitHub Copilot",
    };

    const result = await Promise.all(
      providers
        .filter((p) => !EXCLUDED.has(p.id))
        .map(async (p) => {
          const loggedIn = authStorage.has(p.id);
          return {
            id: p.id,
            name: DISPLAY_NAMES[p.id] ?? p.name,
            usesCallbackServer: p.usesCallbackServer ?? false,
            loggedIn,
          };
        })
    );

    return Response.json({ providers: result });
  } catch (error) {
    console.error("[auth/providers] GET error:", error);
    return Response.json(
      { error: `Failed to list auth providers: ${String(error)}` },
      { status: 500 }
    );
  }
}
