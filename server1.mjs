import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();

const PORT = process.env.PORT || 3002;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

if (!GEMINI_API_KEY) {
  console.error("ERROR: GEMINI_API_KEY is missing in .env");
  process.exit(1);
}

// Middleware

// Middleware
app.use(
  cors({
    origin: [
      "http://localhost:5173",
      "http://127.0.0.1:3001",
      "http://localhost:3001",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ],
  }),
);

app.use(express.json({ limit: "1mb" }));

// Normalize incoming conversation

// Normalize incoming conversation
function normalizeContents(rawContents) {
  if (Array.isArray(rawContents) && rawContents.length > 0) {
    return rawContents;
  }

  if (typeof rawContents === "string" && rawContents.trim()) {
    return [
      {
        role: "user",
        parts: [{ text: rawContents.trim() }],
      },
    ];
  }

  return null;
}

// Serve the main website
app.get("/", (req, res) => {
  res.sendFile("index.html", {
    root: process.cwd(),
  });
});

// Chat API
app.post("/api/chat", async (req, res) => {
  console.log("CHAT API ROUTE HIT");
  try {
    const contents = normalizeContents(req.body?.contents);

    if (!contents) {
      return res.status(400).json({
        error: "Please provide a valid message or conversation history.",
      });
    }

    if (contents.length > 50) {
      return res.status(400).json({
        error: "Conversation history is too long.",
      });
    }

    // Basic conversation validation
    for (const item of contents) {
      if (
        !item ||
        !["user", "model"].includes(item.role) ||
        !Array.isArray(item.parts) ||
        !item.parts.length ||
        item.parts.some(
          (part) => typeof part?.text !== "string" || !part.text.trim(),
        )
      ) {
        return res.status(400).json({
          error: "Invalid conversation format.",
        });
      }
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
    console.log("Gemini Request URL:", url);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    let response;

    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY,
        },

        body: JSON.stringify({
          contents,
          systemInstruction:
            typeof req.body?.systemInstruction === "string"
              ? { parts: [{ text: req.body.systemInstruction }] }
              : undefined,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2048,
          },
        }),

        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    const rawText = await response.text();

    let data;

    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      return res.status(502).json({
        error: "Invalid response received from Gemini API.",
      });
    }

    if (!response.ok) {
      console.error("Gemini API error:", data?.error?.message);

      return res.status(response.status).json({
        error: data?.error?.message || "Gemini API request failed.",
      });
    }

    const candidates = data?.candidates || [];

    const reply = candidates
      .flatMap((candidate) => candidate?.content?.parts || [])
      .map((part) => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: "Gemini returned an empty response.",
      });
    }

    return res.json({
      success: true,
      reply,
      model: GEMINI_MODEL,
    });
  } catch (error) {
    console.error("Server error:", error);

    if (error.name === "AbortError") {
      return res.status(504).json({
        error: "Gemini API request timed out.",
      });
    }

    return res.status(500).json({
      error: "Internal server error.",
    });
  }
});

// Handle invalid JSON and other errors
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400) {
    return res.status(400).json({
      error: "Invalid JSON request body.",
    });
  }

  console.error(err);

  res.status(500).json({
    error: "Something went wrong.",
  });
});

// Start server
app.listen(PORT, () => {
  console.log("================================");
  console.log(" Gemini AI Backend Started");
  console.log(` Port: ${PORT}`);
  console.log(` Model: ${GEMINI_MODEL}`);
  console.log(` URL: http://localhost:${PORT}`);
  console.log("================================");
});
