import { llmsText } from "@/features/seo/llms";

/** llms.txt for AI assistants; built once at deploy time. */
export function GET() {
  return new Response(llmsText(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
