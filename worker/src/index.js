let latestImage = null;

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

    // Endpoint 1: iPhone uploads the latest glasses photo here
    if (url.pathname === "/upload-photo" && request.method === "POST") {
      const { imageBase64, mimeType = "image/jpeg" } = await request.json();
      latestImage = { imageBase64, mimeType, ts: Date.now() };
      return Response.json({ ok: true, ts: latestImage.ts }, { headers: corsHeaders });
    }

    // Endpoint 2: Glasses HUD checks if a new photo arrived from iPhone
    if (url.pathname === "/latest-photo" && request.method === "GET") {
      return Response.json(
        { hasPhoto: !!latestImage, ts: latestImage?.ts || 0 },
        { headers: corsHeaders }
      );
    }

    // Endpoint 3: Clear stored photo
    if (url.pathname === "/clear-photo" && request.method === "POST") {
      latestImage = null;
      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    // Endpoint 4: Ask Gemini (uses local photo if sent, otherwise uses synced iPhone photo)
    if (request.method === "POST") {
      try {
        const { prompt, imageBase64, mimeType = "image/jpeg" } = await request.json();
        const activeImage = imageBase64 || latestImage?.imageBase64;
        const activeMime = imageBase64 ? mimeType : latestImage?.mimeType || "image/jpeg";

        const parts = [
          {
            text:
              prompt ||
              "Explain or solve what is shown in this image concisely so it is easy to read on a small smart glasses display.",
          },
        ];

        if (activeImage) {
          parts.push({
            inline_data: {
              mime_type: activeMime,
              data: activeImage,
            },
          });
        }

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts }] }),
          }
        );

        const data = await res.json();
        const reply =
          data.candidates?.[0]?.content?.parts?.[0]?.text ||
          data.error?.message ||
          "No response from Gemini.";

        return Response.json({ reply }, { headers: corsHeaders });
      } catch (err) {
        return Response.json({ reply: "Worker error: " + err.message }, { headers: corsHeaders });
      }
    }

    return Response.json({ reply: "Worker live" }, { headers: corsHeaders });
  },
};
