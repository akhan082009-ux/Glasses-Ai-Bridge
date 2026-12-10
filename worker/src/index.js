const MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-2.5-flash",
];

export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);

    // Get all saved notes
    if (url.pathname === "/notes-data" && request.method === "GET") {
      const raw = env.NOTES_KV ? await env.NOTES_KV.get("notes") : null;
      return new Response(raw || "[]", {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Save/overwrite notes list
    if (url.pathname === "/notes-data" && request.method === "POST") {
      const body = await request.text();
      if (env.NOTES_KV) {
        await env.NOTES_KV.put("notes", body);
      }
      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    // AI Ask endpoint (automatically checks saved notes first)
    if (request.method === "POST") {
      try {
        const { prompt } = await request.json();
        const userQuestion = prompt || "Hello";

        // Load saved notes from KV
        let notesContext = "";
        if (env.NOTES_KV) {
          const rawNotes = await env.NOTES_KV.get("notes");
          if (rawNotes) {
            try {
              const parsed = JSON.parse(rawNotes);
              if (Array.isArray(parsed) && parsed.length > 0) {
                const formatted = parsed
                  .map((n) => `### ${n.title}\n${n.body}`)
                  .join("\n\n");
                notesContext =
                  "You are a concise smart-glasses assistant. First check the user's saved study notes below. " +
                  "If the answer is in the notes, answer directly using those exact notes and facts. " +
                  "If it is not covered in the notes, answer normally using your own knowledge. " +
                  "Keep answers brief and easy to read on a small HUD display.\n\n" +
                  "=== USER SAVED NOTES ===\n" +
                  formatted +
                  "\n=== END NOTES ===\n\n";
              }
            } catch {}
          }
        }

        const fullPrompt = notesContext
          ? `${notesContext}User Question: ${userQuestion}`
          : userQuestion;

        const parts = [{ text: fullPrompt }];
        let lastError = "No response from Gemini.";

        for (const model of MODELS) {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ contents: [{ parts }] }),
            }
          );

          const data = await res.json();
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) {
            return Response.json({ reply: text }, { headers: corsHeaders });
          }

          lastError = data.error?.message || `HTTP ${res.status}`;
          if (![429, 500, 503, 404].includes(res.status)) break;
        }

        return Response.json({ reply: lastError }, { headers: corsHeaders });
      } catch (err) {
        return Response.json({ reply: "Worker error: " + err.message }, { headers: corsHeaders });
      }
    }

    return Response.json({ reply: "Worker live" }, { headers: corsHeaders });
  },
};
